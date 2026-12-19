import { Router } from 'express';
import { createHmac, randomInt } from 'node:crypto';
import multer from 'multer';
import sharp from 'sharp';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { query } from '../../config/database.js';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { MAIN_ADMIN_EMAIL } from '../admin/main-admin.js';
import { verificationChanged } from '../notifications/notification.events.js';
import { withNotificationTransaction } from '../notifications/notification.service.js';
import { sendGmailCode } from './gmail.js';

const router = Router();
const gmail = z.string().trim().toLowerCase().email().max(254).endsWith('@gmail.com');
const digest = (id, email, code) => createHmac('sha256', env.JWT_SECRET)
  .update(`verification:${id}:${email}:${code}`).digest('hex');

router.use('/:id', requireAuth, validate(z.object({ params: z.object({ id: z.guid() }) })), async (req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  const { rows: [shop] } = await query(
    `SELECT b.id,b.name,b.status,b.is_verified,b.verification_pending,
       CASE WHEN c.verified_at > NOW()-INTERVAL '1 hour' THEN c.email END AS verified_email,
       CASE WHEN NOT b.is_verified AND NOT b.verification_pending THEN v.rejection_reason END AS rejection_reason
     FROM businesses b JOIN users u ON u.id=b.owner_id AND u.is_active
     LEFT JOIN business_verification_codes c ON c.business_id=b.id AND c.owner_id=u.id
     LEFT JOIN business_verifications v ON v.business_id=b.id
     WHERE b.id=$1 AND b.owner_id=$2 AND b.status <> 'suspended'`, [req.params.id, req.user.sub]);
  if (!shop) return res.status(404).json({ message: 'Shop not found for this account.' });
  if (req.method !== 'GET' && (shop.is_verified || shop.verification_pending)) {
    return res.status(409).json({ message: 'This shop is already verified or awaiting review.' });
  }
  req.shop = shop;
  next();
});

router.get('/:id', (req, res) => res.json({ shop: req.shop }));

// Limit sends across shops as well as the durable 60-second cooldown per shop.
const sends = new Map();
function limited(keys) {
  const now = Date.now();
  for (const [key, value] of sends) if (value.until <= now) sends.delete(key);
  if (keys.some(([key, limit]) => sends.get(key)?.count >= limit)) return true;
  for (const [key] of keys) {
    const entry = sends.get(key) ?? { count: 0, until: now + 3600000 };
    entry.count++;
    sends.set(key, entry);
  }
  return false;
}

router.post('/:id/otp', validate(z.object({ body: z.strictObject({ email: gmail }) })), async (req, res) => {
  const { email } = req.validated.body;
  const { id } = req.shop;
  if (limited([[req.user.sub, 12], [email, 6], [req.ip, 40]])) {
    return res.status(429).json({ message: 'Too many code requests. Try again in an hour.' });
  }
  const code = String(randomInt(100000, 1000000));
  const hash = digest(id, email, code);
  const saved = await query(
    `INSERT INTO business_verification_codes (business_id,owner_id,email,digest)
     VALUES ($1,$2,$3,$4) ON CONFLICT (business_id) DO UPDATE
     SET owner_id=$2,email=$3,digest=$4,attempts=0,sent_at=NOW(),verified_at=NULL
     WHERE business_verification_codes.sent_at <= NOW()-INTERVAL '60 seconds'`,
    [id, req.user.sub, email, hash]);
  if (!saved.rowCount) return res.status(429).json({ message: 'Wait one minute before requesting another code.' });
  try {
    await sendGmailCode(email, code);
  } catch (err) {
    await query('DELETE FROM business_verification_codes WHERE business_id=$1 AND digest=$2', [id, hash]);
    return res.status(err.status || 502).json({ message: err.message });
  }
  res.json({ sent: true });
});

router.post('/:id/confirm', validate(z.object({ body: z.strictObject({
  email: gmail, code: z.string().regex(/^\d{6}$/),
}) })), async (req, res) => {
  const { email, code } = req.validated.body;
  const { rows: [result] } = await query(
    `UPDATE business_verification_codes SET attempts=attempts+1,
       verified_at=CASE WHEN digest=$4 THEN NOW() END,
       digest=CASE WHEN digest=$4 OR attempts>=4 THEN NULL ELSE digest END
     WHERE business_id=$1 AND owner_id=$2 AND email=$3 AND digest IS NOT NULL
       AND verified_at IS NULL AND attempts<5 AND sent_at>NOW()-INTERVAL '10 minutes'
     RETURNING verified_at`, [req.shop.id, req.user.sub, email, digest(req.shop.id, email, code)]);
  if (!result?.verified_at) return res.status(400).json({ message: 'Invalid or expired code. Check the code or request a new one.' });
  res.json({ verified: true });
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { files: 4, fileSize: 8 * 1024 * 1024, fields: 3, fieldSize: 100 },
}).fields([{ name: 'license', maxCount: 1 }, { name: 'shop', maxCount: 3 }]);

function photos(req, res, next) {
  if (!req.shop.verified_email) return res.status(403).json({ message: 'Verify your Gmail address first.' });
  upload(req, res, error => {
    if (error || !req.files?.license?.length || !req.files?.shop?.length) {
      return res.status(400).json({ message: 'Provide a license and one to three shop photos, up to 8 MB each.' });
    }
    next();
  });
}

async function photo(file) {
  const image = sharp(file.buffer, { limitInputPixels: 48000000 });
  const { format } = await image.metadata();
  if (!['jpeg','png','webp'].includes(format)) throw new Error('Unsupported image');
  return image.rotate().resize(2200, 2200, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer();
}

const coordinate = max => z.string().trim().min(1).pipe(z.coerce.number().min(-max).max(max));
router.post('/:id/submit', photos, validate(z.object({ body: z.strictObject({
  latitude: coordinate(90), longitude: coordinate(180), accuracy: z.coerce.number().nonnegative().optional(),
}) })), async (req, res) => {
  const { latitude, longitude, accuracy } = req.validated.body;
  let license;
  const shopPhotos = [];
  try {
    license = await photo(req.files.license[0]);
    for (const file of req.files.shop) shopPhotos.push(await photo(file));
  } catch {
    return res.status(400).json({ message: 'Use readable JPEG, PNG or WebP photos of up to 48 megapixels.' });
  }
  const { id } = req.shop;
  const admin = await withNotificationTransaction(async db => {
    const shop = await db.query(
      `UPDATE businesses SET verification_pending=TRUE,status='pending',updated_at=NOW()
       WHERE id=$1 AND owner_id=$2 AND NOT is_verified AND NOT verification_pending AND status<>'suspended'`,
      [id, req.user.sub]);
    if (!shop.rowCount) throw Object.assign(new Error('Shop is no longer awaiting submission.'), { status: 409 });
    const { rows: [proof] } = await db.query(
      `DELETE FROM business_verification_codes WHERE business_id=$1 AND owner_id=$2 AND email=$3
       AND verified_at>NOW()-INTERVAL '1 hour' RETURNING email, verified_at`, [id, req.user.sub, req.shop.verified_email]);
    if (!proof) throw Object.assign(new Error('Please verify your email again.'), { status: 403 });
    await db.query('DELETE FROM business_verifications WHERE business_id=$1', [id]);
    await db.query(
      `INSERT INTO business_verifications
        (business_id,email,verified_at,license_photo,shop_photos,latitude,longitude,accuracy)
       VALUES ($1,$2,$3,$4,$5::bytea[],$6,$7,$8)`,
      [id, proof.email, proof.verified_at, license, shopPhotos, latitude, longitude, accuracy ?? null]);
    const { rows } = await db.query("SELECT id FROM users WHERE email=$1 AND role='admin' AND is_active", [MAIN_ADMIN_EMAIL]);
    return rows[0]?.id;
  });
  if (admin) verificationChanged(admin);
  verificationChanged(req.user.sub);
  res.status(201).json({ submitted: true });
});

export default router;
