import { readSession } from '../modules/auth/session.js';

export async function requireAuth(request, response, next) {
  const token = request.headers.authorization?.replace(/^Bearer\s+/i, '');
  if (!token) return response.status(401).json({ message: 'Please sign in to continue.' });

  request.user = await readSession(token);
  if (!request.user) return response.status(401).json({ message: 'Your session has expired. Please sign in again.' });
  next();
}

export async function optionalAuth(request, _response, next) {
  const token = request.headers.authorization?.replace(/^Bearer\s+/i, '');
  if (token) request.user = await readSession(token) ?? undefined;
  next();
}
