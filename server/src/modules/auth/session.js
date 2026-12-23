import jwt from 'jsonwebtoken';
import { query } from '../../config/database.js';
import { env } from '../../config/env.js';

export function signSession(user) {
  return jwt.sign({
    sub: user.id, role: user.role, version: user.session_version ?? 0,
  }, env.JWT_SECRET, { expiresIn: '7d' });
}

export async function readSession(token) {
  if (!token) return null;
  let claims;
  try {
    claims = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    return null;
  }
  if (typeof claims.sub !== 'string') return null;
  // Tokens from before password recovery have version zero. Check shared
  // state on every use so a password change survives restarts and other tabs.
  const { rows: [account] } = await query(
    `SELECT COALESCE(s.session_version, 0) AS version
       FROM users u LEFT JOIN account_password_security s ON s.user_id=u.id
      WHERE u.id=$1 AND u.is_active`, [claims.sub],
  );
  return account && account.version === (claims.version ?? 0) ? claims : null;
}
