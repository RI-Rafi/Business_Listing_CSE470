import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { query } from '../../config/database.js';
import { env } from '../../config/env.js';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';

const router = Router();
const credentialsSchema = z.object({
  body: z.object({ email: z.string().trim().email().max(255), password: z.string().min(8).max(128) }),
});
const registerSchema = z.object({
  body: z.object({
    fullName: z.string().trim().min(2).max(120),
    email: z.string().trim().email().max(255),
    password: z.string().min(8).max(128),
  }),
});

function issueSession(user) {
  const token = jwt.sign({ sub: user.id, role: user.role }, env.JWT_SECRET, { expiresIn: '7d' });
  return { token, user: { id: user.id, fullName: user.full_name, email: user.email, role: user.role } };
}

router.post('/register', validate(registerSchema), async (request, response, next) => {
  try {
    const { fullName, email, password } = request.validated.body;
    const passwordHash = await bcrypt.hash(password, 12);
    const result = await query(
      `INSERT INTO users (full_name, email, password_hash, role)
       VALUES ($1, LOWER($2), $3, 'owner')
       RETURNING id, full_name, email, role`,
      [fullName, email, passwordHash],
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
      'SELECT id, full_name, email, password_hash, role, is_active FROM users WHERE email = LOWER($1)',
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
      'SELECT id, full_name, email, role FROM users WHERE id = $1 AND is_active = TRUE',
      [request.user.sub],
    );
    if (!result.rowCount) return response.status(401).json({ message: 'Your account is no longer active.' });
    response.json({ user: { id: result.rows[0].id, fullName: result.rows[0].full_name, email: result.rows[0].email, role: result.rows[0].role } });
  } catch (error) {
    next(error);
  }
});

export default router;
