import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import sharp from 'sharp';

// This uses temporary tables, an isolated signing key and simulated Gmail responses.
test('private shop, Gmail challenge, evidence, admin review and publication', {
  skip: process.env.VERIFICATION_TEST_DB !== '1',
}, async t => {
  process.env.JWT_SECRET = randomUUID();
  process.env.GMAIL_CLIENT_ID = 'test-client';
  process.env.GMAIL_CLIENT_SECRET = 'test-secret';
  process.env.GMAIL_REFRESH_TOKEN = 'test-refresh';
  const { pool } = await import('../src/config/database.js');
  const app = (await import('../src/app.js')).default;
  const db = await pool.connect();
  t.after(async () => {
    try { await db.query('ROLLBACK'); }
    finally {
      db.release(true);
      await pool.end();
    }
  });
  await db.query('BEGIN; SET LOCAL search_path=pg_temp');
  for (const table of ['users','account_password_security','businesses','business_verifications','business_verification_codes',
    'notifications','products','product_photos','bookmarks','business_subscriptions']) {
    await db.query(`CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING ALL)`);
  }
  t.mock.method(pool, 'query', (sql, params) => db.query(sql, params));
  const boundaries = { BEGIN: 'SAVEPOINT verification', COMMIT: 'RELEASE SAVEPOINT verification', ROLLBACK: 'ROLLBACK TO SAVEPOINT verification' };
  t.mock.method(pool, 'connect', async () => ({
    query: (sql, params) => db.query(boundaries[sql] ?? sql, params), release() {},
  }));
  let otp;
  const http = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url === 'https://oauth2.googleapis.com/token') {
      assert.equal(options.body.get('refresh_token'), 'test-refresh');
      return Response.json({ access_token: 'test-access' });
    }
    assert.equal(url, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
    assert.equal(options.headers.Authorization, 'Bearer test-access');
    const raw = Buffer.from(JSON.parse(options.body).raw, 'base64url').toString();
    assert.match(raw, /To: owner@gmail.com/);
    otp = raw.match(/code is (\d{6})/)[1];
    return Response.json({ id: 'test' });
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const api = async (user, path, method = 'GET', body, expected = 200) => {
    const form = body instanceof FormData;
    const response = await http(`http://127.0.0.1:${server.address().port}/api` + path, {
      method, body: form ? body : JSON.stringify(body),
      headers: { ...(!form && { 'Content-Type': 'application/json' }),
        ...(user && { Authorization: 'Bearer ' + jwt.sign({ sub: user }, process.env.JWT_SECRET) }) },
    });
    const data = await response.json();
    assert.equal(response.status, expected, path + ' ' + JSON.stringify(data).slice(0, 250));
    return data;
  };
  const [admin, owner, other] = (await db.query(
    `INSERT INTO users(full_name,email,password_hash,role) VALUES
      ('Admin','admin@gmail.com','x','admin'), ('Owner','owner@example.com','x','owner'),
      ('Other','other@example.com','x','owner') RETURNING id`)).rows.map(row => row.id);
  const original = 'data:image/png;base64,' + (await sharp({
    create: { width: 1600, height: 400, channels: 3, background: 'blue' },
  }).png().toBuffer()).toString('base64');
  const fields = {
    name: 'My Shop', category: 'Haircut', address: 'Road 1', city: 'Khulna',
    location: { lat: 22.8, lng: 89.5 }, is_verified: true, status: 'active',
  };
  const { business } = await api(owner, '/businesses', 'POST', { ...fields, photo: original }, 201);
  assert.equal(business.status, 'pending');
  assert.equal(business.is_verified, false);
  const shop = '/businesses/' + business.id;
  const image = path => http(`http://127.0.0.1:${server.address().port}/api` + path);
  assert.match(business.logo_url, /^data:image\/webp;base64,/);
  assert.equal((await image(shop + '/images/logo')).status, 404);
  await api(owner, shop, 'PUT', { ...fields, thumbnail: business.logo_url });
  assert.equal((await db.query('SELECT logo_url FROM businesses')).rows[0].logo_url, original);
  const verify = '/verification/' + business.id;
  const queue = '/admin/verifications';
  const review = queue + '/' + business.id;
  const email = 'owner@gmail.com';
  await api(null, shop, 'GET', undefined, 404);
  await api(other, shop, 'GET', undefined, 404);
  await api(admin, shop);
  await api(owner, shop);
  await api(admin, review, 'PATCH', { action: 'verify' }, 409);
  // Resolve the migrated product_thumbnail function while using temporary products and photos.
  await db.query('SET LOCAL search_path=pg_temp,public');
  const { rows: [product] } = await db.query(
    "INSERT INTO products(business_id,name,slug,price) VALUES ($1,'Preview','preview',123) RETURNING id", [business.id]);
  await db.query("INSERT INTO product_photos(product_id,position,content_type,image_data) VALUES ($1,1,'image/png',$2)",
    [product.id, Buffer.from('test-image')]);
  assert.equal((await api(owner, shop + '/products')).data[0].private_preview, true);
  assert.equal((await api(admin, shop + '/products')).data.length, 1);
  assert.equal((await api(other, shop + '/products')).data.length, 0);
  const photoPath = shop + '/products/' + product.id + '/photos';
  assert.equal((await api(owner, photoPath)).photos.length, 1);
  assert.equal((await api(other, photoPath)).photos.length, 0);
  await db.query('SET LOCAL search_path=pg_temp');
  await api(other, verify + '/otp', 'POST', { email }, 404);
  await api(owner, verify + '/otp', 'POST', { email: 'owner@example.com' }, 400);
  await api(owner, verify + '/submit', 'POST', {}, 403);
  const photo = new Blob([await sharp({ create: { width: 4, height: 4, channels: 3, background: 'red' } }).png().toBuffer()], { type: 'image/png' });
  const evidence = new FormData();
  evidence.append('license', photo, 'license.png');
  evidence.append('shop', photo, 'shop.png');
  evidence.append('latitude', '22.801');
  evidence.append('longitude', '89.555');
  evidence.append('accuracy', '14');
  async function submit() {
    const sent = await api(owner, verify + '/otp', 'POST', { email });
    assert.deepEqual(sent, { sent: true });
    await api(owner, verify + '/otp', 'POST', { email }, 429);
    await api(owner, verify + '/confirm', 'POST', { email, code: '000000' }, 400);
    await api(owner, verify + '/confirm', 'POST', { email, code: otp });
    await api(owner, verify + '/confirm', 'POST', { email, code: otp }, 400);
    assert.equal((await api(owner, verify)).shop.verified_email, email);
    await api(owner, verify + '/submit', 'POST', new FormData(), 400);
    await api(owner, verify + '/submit', 'POST', evidence, 201);
    await api(owner, verify + '/submit', 'POST', evidence, 409);
    assert.equal((await api(owner, '/businesses/mine')).data[0].verification_pending, true);
    assert.equal((await api(other, '/businesses')).data.length, 0);
    assert.equal((await api(admin, queue + '/count')).count, 1);
    assert.equal((await api(admin, queue)).data[0].id, business.id);
    const { shop: details } = await api(admin, review);
    assert.equal(details.email, email);
    assert.equal(details.longitude, 89.555);
    assert.match(details.license_photo, /^data:image\/jpeg;base64,\/9j/);
    assert.match(details.shop_photos[0], /^data:image\/jpeg;base64,\/9j/);
    return details.submission_id;
  }
  const first = await submit();
  await api(owner, review, 'GET', undefined, 403);
  await api(other, queue, 'GET', undefined, 403);
  await api(owner, review, 'PATCH', { action: 'verify' }, 403);
  await api(admin, review, 'PATCH', { action: 'reject', submissionId: first }, 400);
  await api(admin, review, 'PATCH', { action: 'reject', submissionId: first, reason: 'Show the entire license.' });
  assert.equal((await api(owner, verify)).shop.rejection_reason, 'Show the entire license.');
  assert.equal((await api(other, '/businesses')).data.length, 0);
  await api(owner, verify + '/otp', 'POST', { email });
  await db.query("UPDATE business_verification_codes SET sent_at=NOW()-INTERVAL '11 minutes'");
  await api(owner, verify + '/confirm', 'POST', { email, code: otp }, 400);
  await api(owner, verify + '/otp', 'POST', { email });
  for (let i = 0; i < 5; i++) await api(owner, verify + '/confirm', 'POST', { email, code: '000000' }, 400);
  await api(owner, verify + '/confirm', 'POST', { email, code: otp }, 400);
  await db.query("UPDATE business_verification_codes SET sent_at=NOW()-INTERVAL '2 minutes'");
  const second = await submit();
  await api(admin, review, 'PATCH', { action: 'verify', submissionId: first }, 409);
  await api(admin, review, 'PATCH', { action: 'verify', submissionId: second });
  assert.equal((await api(null, shop)).business.is_verified, true);
  const card = (await api(null, '/businesses')).data[0];
  for (const url of [card.logo_url, card.cover_image_url]) {
    assert.ok(url.startsWith(shop + '/images/'));
    const response = await image(url);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'image/webp');
    assert.match(response.headers.get('cache-control'), /public, max-age=/);
    const meta = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
    assert.deepEqual([meta.width, meta.height], [800, 200]);
  }
  assert.equal((await api(admin, queue)).data.length, 0);
  await api(admin, review, 'PATCH', { action: 'revoke' });
  assert.equal((await api(other, '/businesses')).data[0].is_verified, false);
  await api(admin, review, 'PATCH', { action: 'verify' });
  assert.equal((await api(other, '/businesses')).data[0].is_verified, true);
  const messages = (await db.query('SELECT * FROM notifications')).rows;
  assert.equal(messages.length, 4);
  assert.ok(messages.every(n => n.user_id === owner && n.type === 'business_verification'));
  assert.ok(messages.some(n => n.message.includes('Show the entire license.')));
});
