import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export function requireAuth(request, response, next) {
  const token = request.headers.authorization?.replace(/^Bearer\s+/i, '');
  if (!token) return response.status(401).json({ message: 'Please sign in to continue.' });

  try {
    request.user = jwt.verify(token, env.JWT_SECRET);
    next();
  } catch {
    response.status(401).json({ message: 'Your session has expired. Please sign in again.' });
  }
}

export function optionalAuth(request, _response, next) {
  const token = request.headers.authorization?.replace(/^Bearer\s+/i, '');
  if (token) {
    try {
      request.user = jwt.verify(token, env.JWT_SECRET);
    } catch {
      // Ignore expired/invalid tokens on public endpoints so tracking and public reads stay accessible.
    }
  }
  next();
}
