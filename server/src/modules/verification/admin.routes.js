import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../config/database.js';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { requireMainAdmin } from '../admin/main-admin.js';
import { verificationChanged } from '../notifications/notification.events.js';
import { withNotificationTransaction } from '../notifications/notification.service.js';

const router = Router();
router.use(requireAuth, requireMainAdmin, (_req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});

router.get('/', async (_req, res) => {
  const { rows } = await query(
    `SELECT b.id,b.name,b.address,b.city,u.email AS owner_email,v.id AS submission_id,v.submitted_at
     FROM business_verifications v JOIN businesses b ON b.id=v.business_id
     JOIN users u ON u.id=b.owner_id
     WHERE b.verification_pending ORDER BY v.submitted_at, v.id`);
  res.json({ data: rows });
});

router.get('/count', async (_req, res) => {
  const { rows } = await query('SELECT COUNT(*)::int AS count FROM businesses WHERE verification_pending');
  res.json(rows[0]);
});

const params = z.object({ id: z.guid() });
router.get('/:id', validate(z.object({ params })), async (req, res) => {
  const { rows: [shop] } = await query(
    `SELECT b.id,b.name,b.address,b.city,b.latitude AS pin_lat,b.longitude AS pin_lng,b.is_verified,
       b.verification_pending,u.email AS owner_email,v.id AS submission_id,v.email,v.verified_at,
       v.submitted_at,v.latitude,v.longitude,v.accuracy,v.rejection_reason,v.license_photo,v.shop_photos
     FROM businesses b JOIN users u ON u.id=b.owner_id
     LEFT JOIN business_verifications v ON v.business_id=b.id
     WHERE b.id=$1 AND b.status<>'suspended'`, [req.params.id]);
  if (!shop) return res.status(404).json({ message: 'Shop not found.' });
  const photoUrl = bytes => 'data:image/jpeg;base64,' + bytes.toString('base64');
  if (shop.submission_id) {
    shop.license_photo = photoUrl(shop.license_photo);
    shop.shop_photos = shop.shop_photos.map(photoUrl);
  }
  res.json({ shop });
});

const decision = z.strictObject({
  action: z.enum(['verify', 'reject', 'revoke']),
  submissionId: z.guid().optional(),
  reason: z.string().trim().max(2000).optional(),
}).refine(value => value.action !== 'reject' || value.reason);

router.patch('/:id', validate(z.object({ params, body: decision })), async (req, res) => {
  const { action, submissionId, reason } = req.validated.body;
  const { id } = req.params;
  const verified = action === 'verify';
  const result = await withNotificationTransaction(async (db, writer) => {
    const { rows: [shop] } = await db.query(
      `SELECT id,name,owner_id,status,is_verified,verification_pending FROM businesses
       WHERE id=$1 AND status <> 'suspended' FOR UPDATE`, [id]);
    if (!shop) throw Object.assign(new Error('Shop not found.'), { status: 404 });
    const stale = () => Object.assign(new Error('The verification status changed. Refresh and review the latest details.'), { status: 409 });
    if (shop.verification_pending) {
      if (!submissionId || action === 'revoke') throw stale();
      const decision = await db.query(
        `UPDATE business_verifications SET reviewed_by=$3, reviewed_at=NOW(), rejection_reason=$4
         WHERE business_id=$1 AND id=$2 AND reviewed_at IS NULL`,
        [id, submissionId, req.user.sub, verified ? null : reason]);
      if (!decision.rowCount) throw stale();
    } else if (shop.status !== 'active' || submissionId || action === 'reject' || shop.is_verified === verified) {
      throw stale();
    }
    const { rows: [updated] } = await db.query(
      `UPDATE businesses SET is_verified=$2, verification_pending=FALSE,
         status=CASE WHEN $2 THEN 'active' ELSE status END, updated_at=NOW()
       WHERE id=$1 RETURNING id,is_verified,verification_pending,status`, [id, verified]);
    await db.query('DELETE FROM business_verification_codes WHERE business_id=$1', [id]);
    if (verified) await db.query('UPDATE business_verifications SET rejection_reason=NULL WHERE business_id=$1', [id]);
    const text = {
      verify: ['Business verified', 'Your shop is verified and listed in Businesses.'],
      reject: ['Verification rejected', 'Please provide the following information and resubmit your application.'],
      revoke: ['Verification revoked', 'Your shop is now unverified. You can submit a new application from your profile.'],
    }[action];
    const note = action === 'reject' ? '<p>' + reason.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;').replace(/\r?\n/g, '<br>') + '</p>' : '';
    await writer.createNotification({
      userId: shop.owner_id, type: 'business_verification', title: text[0], message: text[1] + note,
      data: { businessId: id, businessName: shop.name, action },
    });
    return { updated, owner: shop.owner_id };
  });
  verificationChanged(req.user.sub);
  if (result.owner !== req.user.sub) verificationChanged(result.owner);
  res.json({ business: result.updated });
});

export default router;
