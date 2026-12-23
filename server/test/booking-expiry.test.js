import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';

// Opt in against a migrated PostgreSQL database. Only transaction-local
// temporary copies of the tables are used for the test reservations.
test('unaccepted bookings expire globally and seats can be rebooked immediately', {
  skip: process.env.BOOKING_EXPIRY_TEST_DB !== '1',
}, async t => {
  const { pool } = await import('../src/config/database.js');
  const { expirePendingBookings, startBookingExpiryWorker } = await import('../src/modules/service-people/booking-expiry.js');
  const { reserveServicePerson, getServicePeople, listMyServicePeople } = await import('../src/modules/service-people/service-people.controller.js');
  const db = await pool.connect();
  let stop;
  t.after(async () => {
    stop?.();
    await db.query('ROLLBACK');
    db.release();
    await pool.end();
  });
  await db.query('BEGIN; SET LOCAL search_path = pg_temp');
  for (const table of ['businesses', 'business_service_people', 'notifications', 'users', 'user_activities']) {
    await db.query(`CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING ALL)`);
  }
  const customer = randomUUID();
  const shop = (await db.query(
    "INSERT INTO businesses(owner_id,name,slug,category,status) VALUES ($1,'Shop','shop','Haircut','active') RETURNING id",
    [randomUUID()])).rows[0].id;
  async function seat(deadline, accepted = false) {
    const result = await db.query(
      `INSERT INTO business_service_people(business_id,user_id,service_name,accepted_at,status,customer_id,
         booking_accepted_at,booking_expires_at)
       VALUES ($1,$2,'Haircut',NOW(),'booked',$3,CASE WHEN $4 THEN NOW() END,
         clock_timestamp() + $5::interval) RETURNING id,user_id`,
      [shop, randomUUID(), customer, accepted, deadline]);
    return result.rows[0];
  }
  const state = async person => (await db.query('SELECT * FROM business_service_people WHERE id=$1', [person.id])).rows[0];
  const legacy = await seat(null);
  const overdue = await seat('-1 minute');
  const confirmed = await seat(null, true);
  const waiting = await seat('1 minute');
  const changed = [];
  await expirePendingBookings(db, 'TRUE', [], id => changed.push(id));
  assert.deepEqual(changed.sort(), [legacy.user_id, overdue.user_id].sort());
  for (const person of [legacy, overdue]) {
    const row = await state(person);
    assert.equal(row.status, 'available');
    assert.equal(row.customer_id, null);
    assert.equal(row.booking_expires_at, null);
  }
  assert.equal((await state(confirmed)).status, 'booked');
  assert.equal((await state(waiting)).status, 'booked');

  const writer = {
    changed: id => changed.push(id),
    createNotification: ({ userId, type, title, message, data }) => db.query(
      'INSERT INTO notifications(user_id,type,title,message,data) VALUES ($1,$2,$3,$4,$5)',
      [userId, type, title, message, data]),
  };
  const stale = await seat('-1 second');
  await reserveServicePerson(db, writer, customer, stale.id);
  const fresh = await state(stale);
  assert.equal(fresh.status, 'booked');
  assert.ok(fresh.booking_expires_at);
  await assert.rejects(reserveServicePerson(db, writer, randomUUID(), stale.id), { status: 409 });
  await db.query("UPDATE business_service_people SET booking_expires_at=clock_timestamp()+interval '250 milliseconds' WHERE id=$1", [stale.id]);
  stop = startBookingExpiryWorker(db);
  // Read raw rows only. No service page or API request triggers the cleanup.
  for (let tries = 0; tries < 25 && (await state(stale)).status === 'booked'; tries++) {
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.equal((await state(stale)).status, 'available');
  assert.equal((await state(confirmed)).status, 'booked');
  assert.equal((await db.query('SELECT is_deleted FROM notifications')).rows[0].is_deleted, true);
  await reserveServicePerson(db, writer, customer, stale.id, shop);
  assert.equal((await state(stale)).status, 'booked');
  assert.equal((await db.query('SELECT * FROM notifications WHERE NOT is_deleted')).rowCount, 1);
  stop();
  const calls = t.mock.method(pool, 'query', (sql, params) => db.query(sql, params));
  const read = async (handler, req) => {
    let result;
    await handler(req, {
      set(name, value) {
        assert.equal(name, 'Cache-Control');
        assert.match(value, /private.*no-store/);
        return this;
      },
      json: value => { result = value; },
    }, error => { throw error; });
    return result;
  };
  const publicShop = { params: { businessId: shop } };
  const result = await read(getServicePeople, publicShop);
  assert.equal(calls.mock.callCount(), 1);
  assert.equal(result.data.find(p => p.id === stale.id).status, 'booked');
  assert.ok(result.data.every(p => !p.email && !p.hourly_wage && !('due' in p)));
  await db.query("UPDATE business_service_people SET booking_expires_at=NOW()-INTERVAL '1 second' WHERE id=$1", [stale.id]);
  const mine = await read(listMyServicePeople, { user: { sub: stale.user_id } });
  assert.equal(mine.data[0].status, 'available');
  assert.equal((await read(getServicePeople, publicShop)).data.find(p => p.id === stale.id).status, 'available');
});
