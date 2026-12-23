import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import jwt from 'jsonwebtoken';
import { calculateTotals } from '../src/modules/payments/constants.js';

process.env.JWT_SECRET = randomUUID();
process.env.SSLCOMMERZ_STORE_ID = 'test-store';
process.env.SSLCOMMERZ_STORE_PASSWORD = 'test-password';
process.env.SSLCOMMERZ_IS_SANDBOX = 'true';
process.env.SERVER_PUBLIC_URL = 'https://api.example.com';
if (process.env.PAYMENT_TEST_DB !== '1') process.env.DATABASE_URL = 'postgres://localhost/test';
const { matchesPayment } = await import('../src/modules/payments/sslcommerz.js');

test('charge is rounded on the whole order in poisha and delivery is added once', () => {
  const lines = [{ unit_price: '10.25', quantity: 1 }, { unit_price: '10.25', quantity: 2 }];
  assert.deepEqual(calculateTotals(lines), {
    subtotal: '30.75', service_charge: '0.62', delivery_fee: '60.00', total: '91.37',
  });
  assert.throws(() => calculateTotals([{ unit_price: '9999999999.99', quantity: 1 }]));
});

test('only matching SSLCommerz validations can approve an order', () => {
  const payment = { total: '31.30', currency: 'BDT', gateway_tran_id: 'shop123' };
  const valid = { status: 'VALID', amount: '31.3', currency: 'BDT', tran_id: 'shop123', val_id: 'abc' };
  const matches = patch => matchesPayment({ ...valid, ...patch }, payment, 'abc');
  assert.ok(matches({}));
  assert.ok(matches({ status: 'VALIDATED' }));
  for (const patch of [{ status: 'FAILED' }, { risk_level: '1' }, { currency: 'USD' },
    { currency_type: 'USD' }, { amount: '31.31' }, { amount: '31.301' }, { val_id: 'other' }, { tran_id: 'other' }]) {
    assert.equal(matches(patch), false);
  }
});

// Run with PAYMENT_TEST_DB=1. Use the actual migration, but only in a temporary schema.
test('checkout, validation, callbacks, stock, notifications and private invoices', {
  skip: process.env.PAYMENT_TEST_DB !== '1',
}, async t => {
  const { pool } = await import('../src/config/database.js');
  const app = (await import('../src/app.js')).default;
  const db = await pool.connect();
  t.after(async () => {
    try { await db.query('ROLLBACK'); }
    finally { db.release(true); await pool.end(); }
  });
  await db.query('BEGIN; SET LOCAL search_path = pg_temp');
  // Session validation reads this table even for users who never reset a password.
  await db.query('CREATE TEMP TABLE account_password_security (user_id uuid PRIMARY KEY, session_version integer DEFAULT 0)');
  for (const name of ['users', 'businesses', 'products', 'orders', 'order_items', 'notifications', 'product_history']) {
    await db.query(`CREATE TEMP TABLE ${name} (LIKE public.${name} INCLUDING ALL)`);
  }
  const sql = await readFile(new URL('../../database/migrations/018_transactions.sql', import.meta.url), 'utf8');
  await db.query(sql.replace('BEGIN;', '').replace('COMMIT;', '').replace('CREATE TABLE', 'CREATE TEMP TABLE'));
  const upgrade = await readFile(new URL('../../database/migrations/019_cart_delivery.sql', import.meta.url), 'utf8');
  await db.query(upgrade.replace('BEGIN;', '').replace('COMMIT;', ''));
  t.mock.method(pool, 'query', (sql, values) => db.query(sql, values));
  const boundaries = { BEGIN: 'SAVEPOINT checkout', COMMIT: 'RELEASE SAVEPOINT checkout', ROLLBACK: 'ROLLBACK TO SAVEPOINT checkout' };
  t.mock.method(pool, 'connect', async () => ({
    query: (sql, values) => db.query(boundaries[sql] ?? sql, values), release() {},
  }));

  const [buyer, owner, admin] = (await db.query(
    `INSERT INTO users (full_name, email, password_hash, role) VALUES
       ('Buyer','buyer@example.com','x','owner'), ('Owner','shop@example.com','x','owner'),
       ('Admin','admin@example.com','x','admin') RETURNING id`)).rows.map(row => row.id);
  const shop = await db.query(
    "INSERT INTO businesses (owner_id, name, slug, category, status) VALUES ($1,'Store','shop','Grocery','active') RETURNING id", [owner]);
  const { rows: [product] } = await db.query(
    "INSERT INTO products (business_id, name, slug, price, stock_quantity) VALUES ($1,'Tea','tea',10.25,10) RETURNING id", [shop.rows[0].id]);
  const stock = async () => (await db.query('SELECT stock_quantity FROM products WHERE id=$1', [product.id])).rows[0].stock_quantity;

  const http = globalThis.fetch;
  let init, validation, failInit = false;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const endpoint = new URL(url);
    assert.equal(endpoint.origin, 'https://sandbox.sslcommerz.com');
    if (endpoint.pathname === '/gwprocess/v4/api.php') {
      init = Object.fromEntries(options.body);
      assert.equal(options.method, 'POST');
      return Response.json(failInit ? { status: 'FAILED' } : { status: 'SUCCESS', GatewayPageURL: endpoint.origin + '/pay' });
    }
    assert.equal(endpoint.pathname, '/validator/api/validationserverAPI.php');
    assert.equal(endpoint.searchParams.get('val_id'), validation.val_id);
    assert.equal(endpoint.searchParams.get('store_id'), 'test-store');
    return Response.json(validation);
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  async function api(user, path, body, expected = 200, method = body ? 'POST' : 'GET') {
    const form = body instanceof URLSearchParams;
    const response = await http(`http://127.0.0.1:${server.address().port}/api/${path}`, {
      method, redirect: 'manual',
      headers: { ...(!form && { 'Content-Type': 'application/json' }),
        ...(user && { Authorization: 'Bearer ' + jwt.sign({ sub: user }, process.env.JWT_SECRET) }) },
      body: form || !body ? body : JSON.stringify(body),
    });
    assert.equal(response.status, expected, path);
    if (expected === 303) return new URL(response.headers.get('location')).pathname;
    return response.json().catch(() => null);
  }
  const data = { productId: product.id, quantity: 3, phone: '01700000000', address: 'Road 10',
    city: 'Dhaka', postcode: '1212', method: 'cod', total: '0.01', customerId: owner };
  const checkout = (extra = {}, expected = 201) => api(buyer, 'payments/checkout', { ...data, ...extra }, expected);
  const invoice = (id, user = buyer, expected = 200) => api(user, `payments/${id}/invoice`, null, expected);
  const callback = (path, fields, status = 303) => api(null, 'payments/' + path, new URLSearchParams(fields), status);

  await api(null, 'payments/mine', null, 401);
  await api(owner, 'payments/checkout', data, 403);
  await checkout({ quantity: 11 }, 409);
  await checkout({ quantity: 0 }, 400);
  await checkout({ expectedTotal: '0.01' }, 409);
  const preview = await api(buyer, `payments/quote?productId=${product.id}&quantity=3`);
  assert.equal(preview.total, '91.37');
  const cod = await checkout();
  const bill = await invoice(cod.id);
  assert.equal(bill.status, 'pending');
  assert.equal(bill.order_status, 'confirmed');
  assert.equal(bill.total, preview.total);
  assert.equal(await stock(), 7);
  await invoice(cod.id, owner, 404);
  await invoice(cod.id, admin, 404);
  await api(buyer, 'admin/transactions', null, 403);
  assert.equal((await api(owner, 'payments/mine')).data.length, 0);

  const online = await checkout({ method: 'sslcommerz' });
  assert.equal(online.gatewayUrl, 'https://sandbox.sslcommerz.com/pay');
  assert.equal(init.total_amount, '91.37');
  assert.equal(init.cus_email, 'buyer@example.com');
  assert.equal(init.success_url, 'https://api.example.com/api/payments/success');
  assert.equal(init.ipn_url, 'https://api.example.com/api/payments/ipn');
  assert.equal(init.currency, 'BDT');
  assert.equal(init.num_of_item, '3');
  assert.equal(init.ship_city, 'Dhaka');
  assert.equal(init.shipping_method, 'Courier');
  const fields = { tran_id: init.tran_id, val_id: 'check1', amount: '91.37', currency: 'BDT', status: 'VALID' };
  validation = { ...fields, amount: '0.01' };
  assert.equal(await callback('success', fields), '/payment/failed');
  assert.equal((await invoice(online.id)).status, 'pending');
  assert.equal(await stock(), 7);
  validation = fields;
  await callback('ipn', fields, 200);
  assert.equal(await callback('success', fields), '/payment/success');
  assert.equal(await callback('cancel', fields), '/payment/success');
  assert.equal((await invoice(online.id)).status, 'paid');
  assert.equal(await stock(), 4);
  assert.equal((await db.query('SELECT * FROM notifications')).rowCount, 4);
  assert.equal((await db.query('SELECT * FROM product_history')).rowCount, 2);

  for (const [path, state] of [['fail', 'failed'], ['cancel', 'cancelled']]) {
    const attempt = await checkout({ method: 'sslcommerz' });
    assert.equal(await callback(path, { tran_id: init.tran_id }), '/payment/' + state);
    assert.equal((await invoice(attempt.id)).status, state);
  }
  failInit = true;
  await checkout({ method: 'sslcommerz' }, 502);
  assert.equal(await stock(), 4);
  assert.equal((await api(buyer, 'payments/mine')).data.length, 5);
  assert.equal((await api(admin, 'admin/transactions')).data.length, 5);

  // The last units are sold to someone else during the gateway redirect.
  failInit = false;
  const waiting = await checkout({ method: 'sslcommerz' });
  await db.query('UPDATE products SET stock_quantity = 0');
  validation = { ...fields, tran_id: init.tran_id, val_id: 'check2', status: 'VALIDATED' };
  assert.equal(await callback('success', validation), '/payment/success');
  await callback('ipn', validation, 200);
  const held = await invoice(waiting.id);
  assert.equal(held.status, 'paid');
  assert.equal(held.order_status, 'pending');
  assert.equal(await stock(), 0);
  assert.equal((await db.query("SELECT * FROM notifications WHERE message LIKE '%Insufficient stock%'")).rowCount, 2);
  assert.equal((await db.query('SELECT * FROM product_history')).rowCount, 2);

  const complete = (user, id, expected = 200) => api(user, 'payments/' + id + '/delivered', null, expected, 'PATCH');
  const sales = async user => (await api(user, 'payments/business')).data;
  assert.equal((await sales(buyer)).length, 0);
  assert.equal((await sales(owner)).length, 3);
  await complete(buyer, cod.id, 404);
  await complete(admin, cod.id, 404);
  await complete(owner, waiting.id, 409);
  await complete(owner, cod.id);
  await complete(owner, cod.id, 409);
  const received = await invoice(cod.id);
  assert.equal(received.status, 'paid');
  assert.equal(received.order_status, 'delivered');
  assert.equal(received.delivery_fee, '60.00');
  assert.equal(await stock(), 0);

  const { rows: [second] } = await db.query(
    "INSERT INTO products (business_id,name,slug,price,stock_quantity) VALUES ($1,'Milk','milk',20,6) RETURNING id",
    [shop.rows[0].id]);
  const otherShop = await db.query(
    "INSERT INTO businesses(owner_id,name,slug,category,status) VALUES ($1,'Shop B','shop-b','Books','active') RETURNING id", [owner]);
  const { rows: [book] } = await db.query(
    "INSERT INTO products (business_id,name,slug,price,stock_quantity) VALUES ($1,'Book','book',30,4) RETURNING id",
    [otherShop.rows[0].id]);
  await db.query('UPDATE products SET stock_quantity=5 WHERE id=$1', [product.id]);
  const items = [{ productId: product.id, quantity: 2 }, { productId: second.id, quantity: 1 }];
  await api(buyer, 'payments/quote', { items, fulfillment: 'pickup' }, 400);
  await checkout({ items, fulfillment: 'pickup' }, 400);
  await api(buyer, 'payments/checkout', { items, method: 'cod', phone: data.phone }, 400);
  await checkout({ items: [items[0], items[0]] }, 400);
  await checkout({ items: [items[0], { productId: book.id, quantity: 1 }] }, 400);
  await checkout({ items: [items[0], { productId: second.id, quantity: 7 }] }, 409);
  const delivery = await api(buyer, 'payments/quote', { items }, 200);
  assert.equal(delivery.total, '101.31');
  const order = await checkout({ items, delivery_fee: 0 });
  const receipt = await invoice(order.id);
  assert.equal(receipt.total, delivery.total);
  assert.equal(receipt.fulfillment, 'delivery');
  assert.equal(receipt.delivery_fee, '60.00');
  assert.equal(receipt.items.length, 2);
  assert.equal(await stock(), 3);
  assert.equal((await db.query('SELECT stock_quantity FROM products WHERE id=$1', [second.id])).rows[0].stock_quantity, 5);
  await complete(admin, order.id, 404);
  await complete(owner, order.id);
  assert.equal((await sales(admin)).length, 0);
  assert.equal((await sales(owner)).find(row => row.id === order.id).items.length, 2);

  // The profile lists every owned business, even one that has no orders yet.
  const shopPath = 'payments/business?businessId=' + otherShop.rows[0].id;
  const empty = await api(owner, shopPath);
  assert.deepEqual(empty.businesses, [{ id: otherShop.rows[0].id, name: 'Shop B' }]);
  assert.deepEqual(empty.data, []);
  await api(buyer, shopPath, null, 404);
  await api(admin, shopPath, null, 404);
  await api(owner, 'payments/business?businessId=invalid', null, 400);
  const bookOrder = await checkout({ productId: book.id, quantity: 1 });
  const profile = await api(owner, 'payments/business');
  assert.equal(profile.businesses.length, 2);
  assert.ok(profile.data.some(row => row.id === order.id));
  assert.ok(profile.data.some(row => row.id === bookOrder.id));
  assert.deepEqual((await api(owner, shopPath)).data.map(row => row.id), [bookOrder.id]);

  const demo = outcome => ({ method: 'demo', items, demo: { channel: 'bKash', outcome } });
  await checkout(demo('simulated'), 409); // Unavailable when a gateway is configured.
  const { env } = await import('../src/config/env.js');
  env.SSLCOMMERZ_STORE_ID = '';
  env.NODE_ENV = 'production';
  await checkout(demo('simulated'), 409);
  env.NODE_ENV = 'development';
  assert.equal((await api(buyer, 'payments/quote', { items })).onlineMode, 'demo');
  await checkout(demo('paid'), 400);
  for (const result of ['failed','cancelled']) {
    const attempt = await checkout(demo(result));
    assert.equal((await invoice(attempt.id)).order_status, 'cancelled');
    await complete(owner, attempt.id, 409);
    assert.equal(await stock(), 3);
  }
  const simulated = await checkout(demo('simulated'));
  assert.equal((await invoice(simulated.id)).status, 'simulated');
  await complete(owner, simulated.id);
  assert.equal((await invoice(simulated.id)).status, 'simulated');
  assert.equal((await invoice(simulated.id)).order_status, 'delivered');
  assert.equal(await stock(), 1);
});
