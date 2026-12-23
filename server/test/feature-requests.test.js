import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { io } from 'socket.io-client';

// Opt in with FEATURE_REQUEST_TEST_DB=1 against a migrated database.
const useDatabase = process.env.FEATURE_REQUEST_TEST_DB === '1';
if (!useDatabase) {
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = 'postgres://test@localhost/test';
}
process.env.JWT_SECRET = randomUUID();
const { pool } = await import('../src/config/database.js');
const { default: app } = await import('../src/app.js');
const { attachNotificationSocket } = await import('../src/modules/notifications/notification.events.js');

async function setup(t) {
  const server = createServer(app);
  const sockets = attachNotificationSocket(server);
  t.after(() => sockets.close());
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}`;
  // A stale or wrong token role must never decide admin privileges.
  const token = sub => jwt.sign({ sub, role: 'owner' }, process.env.JWT_SECRET, { expiresIn: '1m' });
  const api = async (user, path, method = 'GET', body, expected = 200) => {
    const response = await fetch(url + '/api' + path, {
      method, body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', ...(user && { Authorization: 'Bearer ' + token(user) }) },
    });
    const data = await response.json();
    assert.equal(response.status, expected, path + ' ' + JSON.stringify(data));
    return data;
  };
  return { api, url, token };
}

const inbox = '/admin/feature-requests';
const idea = { featureName: '  Weekly reports  ', description: 'Show sales by day.\nInclude totals.' };

test('feature submission validation and main admin authorization', async t => {
  t.mock.method(pool, 'query', async sql => ({
    rows: [sql.includes('account_password_security') ? { version: 0 } : { email: 'other@example.com', role: 'admin' }],
  }));
  const { api } = await setup(t);
  const user = randomUUID();
  const submit = `/businesses/${randomUUID()}/feature-requests`;
  await api(null, inbox, 'GET', undefined, 401);
  await api(null, submit, 'POST', idea, 401);
  for (const fields of [{ featureName: ' ' }, { description: '' }, { description: 'x'.repeat(4001) }, { requester_id: user }]) {
    await api(user, submit, 'POST', { ...idea, ...fields }, 400);
  }
  await api(null, '/auth/register', 'POST', { fullName: 'Test', email: 'ADMIN@gmail.com', password: 'password' }, 409);
  await api(user, inbox, 'GET', undefined, 403);
  await api(user, `${inbox}/${randomUUID()}/status`, 'PATCH', { status: 'completed' }, 403);
  await api(user, `/admin/businesses/${randomUUID()}/suspend`, 'PATCH', undefined, 403);
});

test('owner submission, separate live badge, read receipt and directory removal', { skip: !useDatabase }, async t => {
  const db = await pool.connect();
  t.after(async () => {
    await db.query('ROLLBACK');
    db.release();
    await pool.end();
  });
  // Only temporary tables are visible to these routes. Copy definitions, never user data.
  await db.query('BEGIN; SET LOCAL search_path = pg_temp');
  for (const table of ['users', 'account_password_security', 'businesses', 'feature_requests', 'products', 'bookmarks', 'business_subscriptions', 'notifications']) {
    await db.query(`CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING ALL)`);
  }
  t.mock.method(pool, 'query', (sql, params) => db.query(sql, params));
  // Keep notification transactions inside the isolated test connection.
  const boundaries = { BEGIN: 'SAVEPOINT decision', COMMIT: 'RELEASE SAVEPOINT decision', ROLLBACK: 'ROLLBACK TO SAVEPOINT decision' };
  t.mock.method(pool, 'connect', async () => ({
    query: (sql, params) => db.query(boundaries[sql] ?? sql, params),
    release() {},
  }));
  const { api, url, token } = await setup(t);
  const [admin, owner, other] = (await db.query(
    `INSERT INTO users(full_name,email,password_hash,role) VALUES
       ('Admin','admin@gmail.com','x','admin'),('Owner','owner@example.com','x','owner'),
       ('Other','other@example.com','x','owner') RETURNING id`)).rows.map(row => row.id);
  const shop = (await db.query(
    "INSERT INTO businesses(owner_id,name,slug,category,status) VALUES ($1,'Test Shop','test','Market','active') RETURNING id",
    [owner])).rows[0].id;
  const submit = `/businesses/${shop}/feature-requests`;
  const suspend = `/admin/businesses/${shop}/suspend`;
  assert.equal((await api(admin, '/auth/me')).user.isMainAdmin, true);
  assert.equal((await api(owner, '/auth/me')).user.isMainAdmin, false);
  await api(other, submit, 'POST', idea, 404);
  await api(owner, inbox + '/unread-count', 'GET', undefined, 403);
  await api(other, suspend, 'PATCH', undefined, 403);
  const socket = io(url, { transports: ['websocket'], auth: { token: token(admin) }, reconnection: false });
  t.after(() => socket.disconnect());
  await once(socket, 'connect');
  let bellChanges = 0;
  socket.on('inbox-changed', () => bellChanges++);
  const event = once(socket, 'feature-requests-changed', { signal: AbortSignal.timeout(5000) });
  const { id } = await api(owner, submit, 'POST', idea, 201);
  await event;
  const { id: secondId } = await api(owner, submit, 'POST', { ...idea, featureName: 'Export' }, 201);
  const count = async () => (await api(admin, inbox + '/unread-count')).count;
  const row = (await api(admin, inbox)).data.find(item => item.id === id);
  assert.equal(row.business_id, shop);
  assert.equal(row.requester_email, 'owner@example.com');
  assert.equal(row.feature_name, 'Weekly reports');
  assert.equal(row.description, idea.description);
  assert.equal(row.available, true);
  assert.equal(row.status, 'pending');
  assert.equal(await count(), 2);
  const read = inbox + '/' + id + '/read';
  await api(owner, read, 'PATCH', undefined, 403);
  await api(admin, read, 'PATCH');
  await api(admin, read, 'PATCH');
  assert.equal(await count(), 1);
  const statusPath = inbox + '/' + id + '/status';
  await api(owner, statusPath, 'PATCH', { status: 'completed' }, 403);
  await api(admin, statusPath, 'PATCH', { status: 'unknown' }, 400);
  await api(admin, statusPath, 'PATCH', { status: 'working', requester_id: other }, 400);
  await api(admin, statusPath, 'PATCH', { status: 'rejected', message: 'x'.repeat(2001) }, 400);
  await api(admin, inbox + '/' + randomUUID() + '/status', 'PATCH', { status: 'completed' }, 404);
  const recipient = io(url, { transports: ['websocket'], auth: { token: token(owner) }, reconnection: false });
  t.after(() => recipient.disconnect());
  await once(recipient, 'connect');
  let alerts = 0;
  recipient.on('inbox-changed', () => alerts++);
  await api(admin, statusPath, 'PATCH', { status: 'working' });
  const message = 'Open Reports & select Weekly.\nUse <Export> for a copy.';
  const decision = { status: 'completed', message };
  assert.equal((await api(admin, statusPath, 'PATCH', decision)).changed, true);
  assert.equal((await api(admin, statusPath, 'PATCH', decision)).changed, false);
  await api(admin, inbox + '/' + secondId + '/status', 'PATCH', { status: 'rejected' });
  assert.equal(await count(), 0);
  const updated = (await api(admin, inbox)).data.find(item => item.id === id);
  assert.equal(updated.status, 'completed');
  assert.equal(updated.admin_message, message);
  const notices = (await db.query('SELECT * FROM notifications')).rows;
  assert.equal(notices.length, 3);
  assert.ok(notices.every(n => n.user_id === owner && n.type === 'feature_request_status' && !n.read_at));
  const completed = notices.find(n => n.data.status === 'completed');
  assert.equal(completed.data.businessName, 'Test Shop');
  assert.match(completed.message, /Weekly reports/);
  assert.match(completed.message, /Reports &amp; select Weekly\.<br\s*\/?>Use &lt;Export&gt;/);
  assert.match(notices.find(n => n.data.status === 'rejected').message, /rejected.*Export/);
  assert.match(notices.find(n => n.data.status === 'working').message, /working on/);
  assert.equal(alerts, 3);
  assert.equal(bellChanges, 0);
  assert.equal((await api(other, '/businesses')).data.length, 1);
  await api(admin, suspend, 'PATCH');
  assert.equal((await api(other, '/businesses')).data.length, 0);
  await api(other, '/businesses/' + shop, 'GET', undefined, 404);
  await api(owner, submit, 'POST', idea, 404);
  assert.equal((await api(admin, inbox)).data[0].available, false);
  await db.query('UPDATE users SET is_active=false WHERE id=$1', [admin]);
  await api(admin, inbox, 'GET', undefined, 403);
});
