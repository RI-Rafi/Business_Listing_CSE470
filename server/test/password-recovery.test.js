import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('account password recovery and authenticated changes use isolated, single-use credentials', async t => {
  Object.assign(process.env, {
    NODE_ENV: 'test', JWT_SECRET: randomUUID(), DATABASE_URL: 'postgres://localhost:1/test',
    GMAIL_CLIENT_ID: 'mock', GMAIL_CLIENT_SECRET: 'mock', GMAIL_REFRESH_TOKEN: 'mock',
  });
  const { pool } = await import('../src/config/database.js');
  const { default: app } = await import('../src/app.js');
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(), email TEXT UNIQUE NOT NULL,
    full_name TEXT, password_hash TEXT, role TEXT, phone TEXT, avatar_url TEXT,
    is_active BOOLEAN DEFAULT TRUE, updated_at TIMESTAMPTZ DEFAULT NOW()
  )`);
  await db.exec(await readFile(new URL('../../database/migrations/022_password_recovery.sql', import.meta.url), 'utf8'));
  t.mock.method(pool, 'query', async (sql, params) => {
    const result = await db.query(sql, params);
    return { rows: result.rows, rowCount: result.affectedRows || result.rows.length };
  });

  const mail = [];
  const http = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: 'mock' });
    assert.equal(url, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
    mail.push(Buffer.from(JSON.parse(options.body).raw, 'base64url').toString());
    return Response.json({ id: 'mock' });
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const call = async (path, data, token) => {
    const response = await http(`http://127.0.0.1:${server.address().port}/api/auth/${path}`, {
      method: data ? 'POST' : 'GET', body: JSON.stringify(data),
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
    });
    return { status: response.status, body: await response.json() };
  };
  const email = 'owner@example.test';
  const initial = 'original password';
  const account = await call('register', { fullName: 'Test owner', email, password: initial });
  assert.equal(account.status, 201);
  const initialToken = account.body.token;
  const login = (password, address = email) => call('login', { email: address, password });
  const failed = await login('bad', email.toUpperCase());
  assert.equal(failed.status, 401);
  const ticket = failed.body.recoveryTicket;
  assert.ok(ticket);
  assert.equal((await call('me', undefined, ticket)).status, 401);
  assert.equal(mail.length, 0);
  const send = (fields = {}) => call('forgot-password', { ticket, ...fields });
  assert.equal((await send({ email: 'another@example.test' })).status, 400);
  assert.equal((await send({ ticket: ticket + 'x' })).status, 400);
  const unknown = (await login('bad', 'missing@example.test')).body.recoveryTicket;
  const generic = await send({ ticket: unknown });
  assert.equal(generic.status, 202);
  assert.equal(mail.length, 0);
  assert.deepEqual(await send(), generic);
  assert.deepEqual(await send(), generic);
  assert.equal(mail.length, 1);
  assert.match(mail[0], /^To: owner@example\.test\r\nSubject: Your Local Listing password reset code/);
  const latestCode = () => mail.at(-1).match(/code is (\d{6})/)[1];
  const fields = { password: 'new password 1', confirmPassword: 'new password 1' };
  const reset = (overrides = {}) => call('reset-password', { ticket, code: latestCode(), ...fields, ...overrides });
  const resend = async () => {
    await db.exec("UPDATE account_password_security SET sent_at=NOW()-INTERVAL '61 seconds'");
    await send();
  };
  assert.equal((await reset({ ticket: unknown })).status, 400);
  assert.equal((await reset({ confirmPassword: 'unmatched value' })).status, 400);
  for (let i = 0; i < 5; i++) assert.equal((await reset({ code: '000000' })).status, 400);
  assert.equal((await reset()).status, 400);
  await resend();
  await db.exec("UPDATE account_password_security SET sent_at=NOW()-INTERVAL '11 minutes'");
  assert.equal((await reset()).status, 400);
  await resend();
  const race = await Promise.all([reset(), reset()]);
  assert.deepEqual(race.map(r => r.status).sort(), [200, 400]);
  assert.equal((await reset()).status, 400);
  assert.equal((await call('me', undefined, initialToken)).status, 401);
  assert.equal((await login(initial)).status, 401);
  const current = await login(fields.password);
  assert.equal(current.status, 200);

  await resend();
  assert.equal(mail.length, 4);
  const change = (token, overrides) => call('change-password', {
    password: 'profile change', confirmPassword: 'profile change', ...overrides,
  }, token);
  assert.equal((await change()).status, 401);
  assert.equal((await change(initialToken)).status, 401);
  assert.equal((await change(current.body.token, { email })).status, 400);
  assert.equal((await change(current.body.token, { confirmPassword: 'different' })).status, 400);
  const changed = await change(current.body.token);
  assert.equal(changed.status, 200);
  assert.equal(mail.length, 4);
  assert.equal((await reset()).status, 400);
  assert.equal((await call('me', undefined, current.body.token)).status, 401);
  assert.equal((await call('me', undefined, changed.body.token)).status, 200);
  assert.equal((await login('profile change')).status, 200);
  await resend();
  await resend();
  assert.equal(mail.length, 5);

  // A profile-only user does not need a prior failed login or a reset row.
  const second = await call('register', { fullName: 'Profile only', email: 'profile@example.test', password: initial });
  const updated = await change(second.body.token);
  assert.equal(updated.status, 200);
  assert.equal((await call('me', undefined, second.body.token)).status, 401);
  assert.equal((await call('me', undefined, updated.body.token)).body.user.email, 'profile@example.test');
  assert.equal((await call('me', undefined, changed.body.token)).body.user.email, email);
  assert.equal(mail.length, 5);
});
