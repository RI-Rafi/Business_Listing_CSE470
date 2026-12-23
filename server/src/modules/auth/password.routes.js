import { createHmac, randomInt } from 'node:crypto';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { query } from '../../config/database.js';
import { env } from '../../config/env.js';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { disconnectSessions } from '../notifications/notification.events.js';
import { sendPasswordResetCode } from '../verification/gmail.js';
import { signSession } from './session.js';

const router = Router();
const recoveryKey = createHmac('sha256', env.JWT_SECRET).update('password-recovery-ticket').digest();
const digest = (email, code) => createHmac('sha256', env.JWT_SECRET)
  .update(`password-reset:${email}:${code}`).digest('hex');

// A failed login grants only the ability to start recovery for that address.
// Use a separate signing key so these tickets can never act as login tokens.
export function recoveryTicket(email) {
  return jwt.sign({ email: email.toLowerCase() }, recoveryKey, { expiresIn: '20m' });
}

const limits = new Map();
function recoveryAccess(req, res, next) {
  try {
    req.recoveryEmail = jwt.verify(req.validated.body.ticket, recoveryKey, { algorithms: ['HS256'] }).email;
  } catch {
    return res.status(400).json({ message: 'Recovery expired. Go back and try signing in again.' });
  }
  const now = Date.now();
  for (const [ip, value] of limits) if (value.until <= now) limits.delete(ip);
  const entry = limits.get(req.ip) ?? { until: now + 3600000, sends: 0, attempts: 0 };
  limits.set(req.ip, entry);
  const blocked = req.path === '/forgot-password' ? ++entry.sends > 30 : ++entry.attempts > 60;
  if (blocked) return res.status(429).json({ message: 'Too many recovery requests. Please try again later.' });
  next();
}

const ticket = z.string().min(1).max(1024);
const passwords = {
  password: z.string().min(8).max(128).refine(value => Buffer.byteLength(value) <= 72),
  confirmPassword: z.string().min(8).max(128),
};
const matching = fields => fields.password === fields.confirmPassword;
const body = fields => validate(z.object({ body: fields }));
const invalidCode = { message: 'Code invalid or expired. Check the latest email or request a new code.' };

async function deliver(account, code, hash) {
  try {
    await sendPasswordResetCode(account.email, code);
  } catch {
    // A slow failure must never invalidate a newer code.
    console.error('Password reset email failed. Check the Gmail sender configuration.');
    await query(
      'UPDATE account_password_security SET code_digest=NULL WHERE user_id=$1 AND code_digest=$2',
      [account.user_id, hash],
    );
  }
}

router.post('/forgot-password', body(z.strictObject({ ticket })), recoveryAccess, async (req, res) => {
  if (!env.GMAIL_CLIENT_ID || !env.GMAIL_CLIENT_SECRET || !env.GMAIL_REFRESH_TOKEN) {
    return res.status(503).json({ message: 'Email recovery is unavailable. Contact the administrator.' });
  }
  const code = String(randomInt(100000, 1000000));
  const hash = digest(req.recoveryEmail, code);
  // Atomically enforce one send per minute and five per hour per account.
  const { rows: [account] } = await query(
    `WITH target AS (SELECT id,email FROM users WHERE email=$1 AND is_active),
     issued AS (
       INSERT INTO account_password_security AS s (user_id,code_digest,sent_at,send_window,send_count)
       SELECT id,$2,NOW(),NOW(),1 FROM target
       ON CONFLICT (user_id) DO UPDATE SET code_digest=$2, attempts=0, sent_at=NOW(),
         send_count=CASE WHEN s.send_window > NOW()-INTERVAL '1 hour' THEN s.send_count+1 ELSE 1 END,
         send_window=CASE WHEN s.send_window > NOW()-INTERVAL '1 hour' THEN s.send_window ELSE NOW() END
       WHERE (s.sent_at IS NULL OR s.sent_at <= NOW()-INTERVAL '60 seconds')
         AND (s.send_count < 5 OR s.send_window <= NOW()-INTERVAL '1 hour')
       RETURNING user_id
     )
     SELECT issued.user_id, target.email FROM issued JOIN target ON target.id=issued.user_id`,
    [req.recoveryEmail, hash],
  );
  // Never wait for Gmail on the public response or disclose account existence.
  res.status(202).json({ message: 'If the account is active, check the sign-in email for a code.' });
  if (account) void deliver(account, code, hash).catch(() => console.error('Could not clear undelivered reset code.'));
});

router.post('/reset-password', body(z.strictObject({
  ticket, code: z.string().regex(/^\d{6}$/), ...passwords,
}).refine(matching)), recoveryAccess, async (req, res) => {
  const { code, password } = req.validated.body;
  const hash = digest(req.recoveryEmail, code);
  // Count even concurrent wrong attempts before doing expensive bcrypt work.
  const { rows: [attempt] } = await query(
    `UPDATE account_password_security s SET attempts=s.attempts+1
       FROM users u WHERE u.id=s.user_id AND u.email=$1 AND u.is_active
        AND s.code_digest IS NOT NULL AND s.attempts<5 AND s.sent_at>NOW()-INTERVAL '10 minutes'
      RETURNING s.user_id,s.session_version,s.code_digest=$2 AS valid`,
    [req.recoveryEmail, hash],
  );
  if (!attempt?.valid) return res.status(400).json(invalidCode);

  const passwordHash = await bcrypt.hash(password, 12);
  // Consume and replace in one statement. Only one concurrent submission wins.
  const result = await query(
    `WITH consumed AS (
       UPDATE account_password_security SET code_digest=NULL, session_version=session_version+1
       WHERE user_id=$1 AND session_version=$2 AND code_digest=$3 AND sent_at>NOW()-INTERVAL '10 minutes'
       RETURNING user_id
     )
     UPDATE users u SET password_hash=$4, updated_at=NOW() FROM consumed
       WHERE u.id=consumed.user_id AND u.email=$5 AND u.is_active RETURNING u.id`,
    [attempt.user_id, attempt.session_version, hash, passwordHash, req.recoveryEmail],
  );
  if (!result.rowCount) return res.status(400).json(invalidCode);
  disconnectSessions(attempt.user_id);
  res.json({ message: 'Password reset. Sign in again.' });
});

router.post('/change-password', requireAuth, body(z.strictObject(passwords).refine(matching)), async (req, res) => {
  const passwordHash = await bcrypt.hash(req.validated.body.password, 12);
  // No caller-supplied user ID or email. Compare versions again at write time.
  const { rows: [user] } = await query(
    `WITH changed AS (
       INSERT INTO account_password_security AS s (user_id,session_version) VALUES ($1,1)
       ON CONFLICT (user_id) DO UPDATE SET session_version=s.session_version+1, code_digest=NULL
         WHERE s.session_version=$2
       RETURNING user_id,session_version
     )
     UPDATE users u SET password_hash=$3, updated_at=NOW() FROM changed
       WHERE u.id=changed.user_id AND u.is_active RETURNING u.id,u.role,changed.session_version`,
    [req.user.sub, req.user.version ?? 0, passwordHash],
  );
  if (!user) return res.status(401).json({ message: 'Your session has expired. Sign in again.' });
  disconnectSessions(user.id);
  res.json({ token: signSession(user) });
});

export default router;
