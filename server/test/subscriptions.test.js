import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import jwt from 'jsonwebtoken';
import pg from 'pg';

// Set SUBSCRIPTION_TEST_DATABASE_URL to run this against a local PostgreSQL test database.
test('subscriptions, advance notices and one-time bookings', { skip: !process.env.SUBSCRIPTION_TEST_DATABASE_URL }, async t => {
  const schema = 'subscriptions_' + randomUUID().replaceAll('-', '');
  const url = new URL(process.env.SUBSCRIPTION_TEST_DATABASE_URL);
  const admin = new pg.Client({ connectionString: url.href });
  await admin.connect();
  await admin.query(`CREATE SCHEMA "${schema}"`);
  url.searchParams.set('options', '-c search_path=' + schema + ',public');
  process.env.DATABASE_URL = url.href;
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'subscription-integration-test-secret';
  const { pool } = await import('../src/config/database.js');
  t.after(async () => {
    await pool.end();
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.end();
  });
  const directory = new URL('../../database/migrations/', import.meta.url);
  for (const file of (await readdir(directory)).filter(f => f.endsWith('.sql')).sort()) {
    await pool.query(await readFile(new URL(file, directory), 'utf8'));
  }
  const app = (await import('../src/app.js')).default;
  const { processNextBooking } = await import('../src/modules/subscriptions/booking-worker.js');
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));

  const [owner, customer, staff] = (await pool.query(
    `INSERT INTO users (full_name,email,password_hash) VALUES ('Owner','owner@test','x'),('Customer','customer@test','x'),
     ('Staff','staff@test','x') RETURNING id`)).rows.map(r => r.id);
  const business = (await pool.query(
    "INSERT INTO businesses(owner_id,name,slug,category,status) VALUES ($1,'Shop','shop','Market','active') RETURNING id", [owner])).rows[0].id;
  const product = (await pool.query(
    "INSERT INTO products(business_id,name,slug,price,stock_quantity) VALUES ($1,'Milk','milk',50,8) RETURNING id", [business])).rows[0].id;
  const service = (await pool.query(
    "INSERT INTO business_service_people(business_id,user_id,service_name,status,accepted_at) VALUES ($1,$2,'Delivery','available',NOW()) RETURNING id",
    [business, staff])).rows[0].id;
  async function api(user, path, method = 'GET', body, status = 200) {
    const token = jwt.sign({ sub: user }, process.env.JWT_SECRET);
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const result = await response.json();
    assert.equal(response.status, status, JSON.stringify(result));
    return result;
  }
  const path = '/subscriptions/' + business;
  const startsAt = new Date(Date.now() + 3600000).toISOString();
  const booking = { at: startsAt, confirmed: true, items: [
    { kind: 'product', id: product, quantity: 2 }, { kind: 'service', id: service, quantity: 1 },
  ] };
  const notice = { businessId: business, type: 'arrival', title: 'Milk delivery', message: 'Fresh milk tomorrow', startsAt };
  const send = () => api(owner, '/notifications/subscribers', 'POST', notice, 201);
  await api(staff, '/businesses/' + business + '/bookmark', 'POST');
  assert.equal((await send()).sent, 0);
  await api(customer, path, 'PUT', { notificationsEnabled: true, booking: { ...booking, confirmed: false } }, 400);
  await api(customer, path, 'PUT', { notificationsEnabled: true, booking: { ...booking, items: [{ ...booking.items[0], id: randomUUID() }] } }, 400);
  assert.equal((await api(customer, path)).subscribed, false);
  await Promise.all([1, 2].map(() => api(customer, path, 'PUT', { notificationsEnabled: true, booking })));
  assert.equal((await api(owner, '/subscriptions/owner-counts')).counts[business], 1);
  assert.equal((await api(staff, '/subscriptions/owner-counts')).counts[business], undefined);
  assert.equal((await api(customer, '/businesses')).data[0].is_subscribed, true);
  assert.equal((await api(customer, path)).items.length, 2);
  await api(customer, '/notifications/subscribers', 'POST', notice, 404);
  assert.equal((await send()).sent, 1);
  assert.equal((await api(customer, '/notifications')).data[0].data.startsAt, startsAt);
  await api(customer, path, 'PUT', { notificationsEnabled: false });
  assert.equal((await send()).sent, 0);
  assert.equal(await processNextBooking(), false);
  await pool.query("UPDATE business_service_people SET status='break', status_until=NOW() WHERE id=$1", [service]);
  await pool.query('UPDATE business_subscriptions SET booking_at=NOW()');
  const results = await Promise.all([processNextBooking(), processNextBooking()]);
  assert.deepEqual(results.sort(), [false, true]);
  assert.equal((await pool.query('SELECT quantity FROM item_requests')).rows[0].quantity, 2);
  assert.equal((await pool.query('SELECT customer_id FROM business_service_people WHERE id=$1', [service])).rows[0].customer_id, customer);
  assert.deepEqual((await api(customer, path)).items, []);
  assert.equal((await api(customer, '/notifications')).data[0].type, 'subscription_booking');
  await api(customer, path, 'PUT', { notificationsEnabled: true, booking });
  await api(customer, path, 'DELETE');
  assert.equal(await processNextBooking(), false);
  assert.equal((await api(owner, '/subscriptions/owner-counts')).counts[business], 0);
  assert.equal((await send()).sent, 0);
});
