import { query } from '../../config/database.js';

export const MAIN_ADMIN_EMAIL = 'admin@gmail.com';

export function isMainAdmin(user) {
  return user?.role === 'admin' && user.email === MAIN_ADMIN_EMAIL;
}

export async function requireMainAdmin(req, res, next) {
  // Recheck the account even when the session predates a role change.
  const { rows } = await query('SELECT email, role FROM users WHERE id = $1 AND is_active', [req.user.sub]);
  if (!isMainAdmin(rows[0])) return res.status(403).json({ message: 'Administrator access required.' });
  next();
}
