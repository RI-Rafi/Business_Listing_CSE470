import jwt from 'jsonwebtoken';
import { Server } from 'socket.io';
import { env } from '../../config/env.js';

let sockets;

export function attachNotificationSocket(server) {
  sockets = new Server(server, { transports: ['websocket'], cors: { origin: env.CLIENT_URL } });
  sockets.use((socket, next) => {
    try {
      socket.data.session = jwt.verify(socket.handshake.auth.token, env.JWT_SECRET);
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

export function featureRequestsChanged(userId) {
  sockets?.to(`inbox:${userId}`).emit('feature-requests-changed');
}

export function verificationChanged(userId) {
  sockets?.to(`inbox:${userId}`).emit('verification-changed');
}
