import { readSession } from '../auth/session.js';
import { Server } from 'socket.io';
import { env } from '../../config/env.js';

let sockets;

export function attachNotificationSocket(server) {
  sockets = new Server(server, { transports: ['websocket'], cors: { origin: env.CLIENT_URL } });
  sockets.use(async (socket, next) => {
    try {
      socket.data.session = await readSession(socket.handshake.auth.token);
      if (!socket.data.session) return next(new Error('Please sign in to receive notifications.'));
      next();
    } catch {
      next(new Error('Please sign in to receive notifications.'));
    }
  });
  sockets.on('connection', (socket) => {
    const { sub, exp } = socket.data.session;
    socket.join(`inbox:${sub}`);
    const expiry = setTimeout(() => socket.disconnect(true), exp * 1000 - Date.now());
    socket.on('disconnect', () => clearTimeout(expiry));
  });
  return sockets;
}

export function inboxChanged(userId) {
  sockets?.to(`inbox:${userId}`).emit('inbox-changed');
}

export function disconnectSessions(userId) {
  sockets?.in(`inbox:${userId}`).disconnectSockets(true);
}

export function featureRequestsChanged(userId) {
  sockets?.to(`inbox:${userId}`).emit('feature-requests-changed');
}

export function verificationChanged(userId) {
  sockets?.to(`inbox:${userId}`).emit('verification-changed');
}
