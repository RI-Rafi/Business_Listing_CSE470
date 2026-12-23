import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import jwt from 'jsonwebtoken';
import { io } from 'socket.io-client';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgres://test@localhost/test';
process.env.JWT_SECRET = 'local-notification-test-secret';
const { pool } = await import('../src/config/database.js');
const { attachNotificationSocket } = await import('../src/modules/notifications/notification.events.js');
const { withNotificationTransaction } = await import('../src/modules/notifications/notification.service.js');

test('only committed changes wake the recipient, once per transaction', { timeout: 5000 }, async (t) => {
  t.mock.method(pool, 'query', async sql => {
    assert.match(sql, /account_password_security/);
    return { rows: [{ version: 0 }] };
  });
  const server = createServer();
  const sockets = attachNotificationSocket(server);
  t.after(() => sockets.close());
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const connected = async (userId) => {
    const token = jwt.sign({ sub: userId }, process.env.JWT_SECRET, { expiresIn: '1m' });
    const socket = io(`http://127.0.0.1:${server.address().port}`, {
      auth: { token }, transports: ['websocket'], reconnection: false,
    });
    t.after(() => socket.disconnect());
    await once(socket, 'connect');
    return socket;
  };
  const recipient = await connected('recipient');
  const other = await connected('other');
  let received = 0;
  let unrelated = 0;
  recipient.on('inbox-changed', () => received++);
  other.on('inbox-changed', () => unrelated++);
  t.mock.method(pool, 'connect', async () => ({ query: async () => ({}), release() {} }));

  await assert.rejects(withNotificationTransaction(async (_client, writer) => {
    writer.changed('other');
    throw new Error('cancelled');
  }), /cancelled/);
  await withNotificationTransaction(async (_client, writer) => {
    writer.changed('recipient');
    writer.changed('recipient');
  });

  // Socket.IO delivers events in order, so both clients have processed all earlier events here.
  const delivered = Promise.all([once(recipient, 'test-finished'), once(other, 'test-finished')]);
  sockets.emit('test-finished');
  await delivered;
  assert.equal(received, 1);
  assert.equal(unrelated, 0);
});
