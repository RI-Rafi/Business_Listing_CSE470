import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { query } from '../../config/database.js';
import { env } from '../../config/env.js';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { isMainAdmin, MAIN_ADMIN_EMAIL } from '../admin/main-admin.js';

const router = Router();
const credentialsSchema = z.object({
  body: z.object({ email: z.string().trim().email().max(255), password: z.string().min(8).max(128) }),
});
const registerSchema = z.object({
  body: z.object({
    fullName: z.string().trim().min(2).max(120),
    email: z.string().trim().email().max(255),
    password: z.string().min(8).max(128),
    phone: z.string().trim().max(30).optional().default(''),
    avatarUrl: z.string().max(5_000_000).optional().default(''),
  }),
});

function publicUser(user) {
  return {
    id: user.id, fullName: user.full_name, email: user.email, role: user.role,
    isMainAdmin: isMainAdmin(user), phone: user.phone || '', avatarUrl: user.avatar_url || '',
  };
}

function issueSession(user) {
  const token = jwt.sign({ sub: user.id, role: user.role }, env.JWT_SECRET, { expiresIn: '7d' });
  return { token, user: publicUser(user) };
}

router.post('/register', validate(registerSchema), async (request, response, next) => {
  try {
    const { fullName, email, password, phone, avatarUrl } = request.validated.body;
    if (email.toLowerCase() === MAIN_ADMIN_EMAIL) {
      return response.status(409).json({ message: 'This email address is reserved.' });
    }
    const passwordHash = await bcrypt.hash(password, 12);
    const result = await query(
      `INSERT INTO users (full_name, email, password_hash, role, phone, avatar_url)
       VALUES ($1, LOWER($2), $3, 'owner', $4, $5)
       RETURNING id, full_name, email, role, phone, avatar_url`,
      [fullName, email, passwordHash, phone, avatarUrl || null],
    );
    response.status(201).json(issueSession(result.rows[0]));
  } catch (error) {
    if (error.code === '23505') return response.status(409).json({ message: 'An account with this email already exists.' });
    next(error);
  }
});

router.post('/login', validate(credentialsSchema), async (request, response, next) => {
  try {
    const { email, password } = request.validated.body;
    const result = await query(
      'SELECT id, full_name, email, password_hash, role, is_active, phone, avatar_url FROM users WHERE email = LOWER($1)',
      [email],
    );
    const user = result.rows[0];
    if (!user || !user.is_active || !(await bcrypt.compare(password, user.password_hash))) {
      return response.status(401).json({ message: 'Email or password is incorrect.' });
    }
    response.json(issueSession(user));
  } catch (error) {
    next(error);
  }
});

router.get('/me', requireAuth, async (request, response, next) => {
  try {
    const result = await query(
      'SELECT id, full_name, email, role, phone, avatar_url FROM users WHERE id = $1 AND is_active = TRUE',
      [request.user.sub],
    );
    if (!result.rowCount) return response.status(401).json({ message: 'Your account is no longer active.' });
    response.json({ user: publicUser(result.rows[0]) });
  } catch (error) {
    next(error);
  }
});

router.put('/me', requireAuth, async (request, response, next) => {
  try {
    const schema = z.object({ fullName: z.string().trim().min(2).max(120), phone: z.string().trim().max(30).optional().default(''), avatarUrl: z.string().max(5_000_000).optional().default('') });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return response.status(400).json({ message: 'Check your profile details.' });
    const { fullName, phone, avatarUrl } = parsed.data;
    const result = await query('UPDATE users SET full_name=$1, phone=$2, avatar_url=$3, updated_at=NOW() WHERE id=$4 RETURNING id, full_name, email, role, phone, avatar_url', [fullName, phone, avatarUrl || null, request.user.sub]);
    const row = result.rows[0];
    response.json({ user: publicUser(row) });
  } catch (error) { next(error); }
});

export default router;
