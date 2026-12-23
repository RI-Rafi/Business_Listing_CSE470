import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://test:test@localhost:5432/test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-key-minimum-16-chars';

const {
  classifyProductChange,
  buildProductChangeSummary,
  recordProductHistory,
} = await import('../src/modules/analytics/history.service.js');
const { createAnalyticsController } = await import('../src/modules/analytics/analytics.controller.js');
const {
  ownerDashboardQuerySchema,
  productHistoryParamsSchema,
} = await import('../src/modules/analytics/analytics.routes.js');
const { default: app } = await import('../src/app.js');

function makeRes() {
  const res = { statusCode: 200, body: null };
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (payload) => { res.body = payload; return res; };
  return res;
}

test('classifyProductChange detects created, price, stock, combined, and no-op edits', () => {
  assert.equal(classifyProductChange({ isCreate: true, newPrice: 100, newStock: 5 }), 'created');
  assert.equal(classifyProductChange({ oldPrice: 100, newPrice: 120, oldStock: 5, newStock: 5 }), 'price_change');
  assert.equal(classifyProductChange({ oldPrice: 100, newPrice: 100, oldStock: 5, newStock: 12 }), 'stock_change');
  assert.equal(classifyProductChange({ oldPrice: 100, newPrice: 90, oldStock: 10, newStock: 7 }), 'price_and_stock');
  assert.equal(classifyProductChange({ oldPrice: 100, newPrice: 100, oldStock: 5, newStock: 5 }), null);

  assert.match(
    buildProductChangeSummary('Rice 5kg', 'price_and_stock', { oldPrice: 450, newPrice: 470, oldStock: 20, newStock: 15 }),
    /price ৳450 → ৳470, stock 20 → 15/,
  );
});

test('recordProductHistory skips unchanged edits and records negative stock_delta accurately', async () => {
  const inserted = [];
  const fakeDb = {
    query: async (_sql, params) => {
      inserted.push(params);
      return { rows: [{ id: 'hist-1', change_type: params[4], stock_delta: params[10], created_at: new Date() }] };
    },
  };

  const noop = await recordProductHistory(fakeDb, {
    businessId: 'biz-1',
    productId: 'prod-1',
    productName: 'Oil 1L',
    oldPrice: 210,
    newPrice: 210,
    oldStock: 10,
    newStock: 10,
  });
  assert.equal(noop, null);
  assert.equal(inserted.length, 0);

  const saved = await recordProductHistory(fakeDb, {
    businessId: 'biz-1',
    productId: 'prod-1',
    productName: 'Oil 1L',
    oldPrice: 210,
    newPrice: 210,
    oldStock: 10,
    newStock: 7,
    changeSource: 'item_request_fulfilled',
  });
  assert.equal(saved.change_type, 'stock_change');
  assert.equal(saved.stock_delta, -3);
  assert.equal(inserted[0][5], 'item_request_fulfilled');
});

test('owner dashboard Zod schemas and controller enforce ownership and valid query params', async () => {
  assert.equal(
    ownerDashboardQuerySchema.safeParse({
      query: { window: '30d', businessId: '20000000-0000-0000-0000-000000000001', lowStockThreshold: '10' },
      body: {},
      params: {},
    }).success,
    true,
  );
  assert.equal(
    ownerDashboardQuerySchema.safeParse({
      query: { window: '365d' },
      body: {},
      params: {},
    }).success,
    false,
  );
  assert.equal(
    productHistoryParamsSchema.safeParse({
      params: { productId: 'bad-id' },
      body: {},
      query: {},
    }).success,
    false,
  );

  const controller = createAnalyticsController({
    getDashboard: async ({ ownerId, businessId }) => (
      ownerId === 'owner-1' && (!businessId || businessId === 'biz-1')
        ? { summary: { totalOrders: 4 }, businesses: [{ id: 'biz-1' }] }
        : { notFound: true }
    ),
    getProductHistoryRows: async (ownerId, productId) => (
      ownerId === 'owner-1' && productId === 'prod-1' ? { product: { id: 'prod-1' }, history: [] } : null
    ),
  });

  const okRes = makeRes();
  await controller.getOwnerDashboard(
    { user: { sub: 'owner-1' }, validated: { query: { window: '30d', businessId: 'biz-1', lowStockThreshold: 5 } } },
    okRes,
    (e) => { throw e; },
  );
  assert.equal(okRes.statusCode, 200);
  assert.equal(okRes.body.summary.totalOrders, 4);

  const forbiddenRes = makeRes();
  await controller.getOwnerDashboard(
    { user: { sub: 'other-owner' }, validated: { query: { window: '30d', businessId: 'biz-1', lowStockThreshold: 5 } } },
    forbiddenRes,
    (e) => { throw e; },
  );
  assert.equal(forbiddenRes.statusCode, 404);

  const missingHist = makeRes();
  await controller.getProductHistory(
    { user: { sub: 'other-owner' }, validated: { params: { productId: 'prod-1' } } },
    missingHist,
    (e) => { throw e; },
  );
  assert.equal(missingHist.statusCode, 404);
});

test('Express owner dashboard routes require auth and reject invalid query params', async t => {
  const { pool } = await import('../src/config/database.js');
  t.mock.method(pool, 'query', async sql => {
    assert.match(sql, /account_password_security/);
    return { rows: [{ version: 0 }] };
  });
  const server = app.listen(0);
  try {
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    const unauth = await fetch(`${baseUrl}/api/analytics/owner/dashboard`);
    assert.equal(unauth.status, 401);

    const unauthHist = await fetch(`${baseUrl}/api/analytics/owner/products/20000000-0000-0000-0000-000000000001/history`);
    assert.equal(unauthHist.status, 401);

    const token = jwt.sign({ sub: '10000000-0000-0000-0000-000000000001', role: 'owner' }, process.env.JWT_SECRET);
    const badQuery = await fetch(`${baseUrl}/api/analytics/owner/dashboard?window=10y`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(badQuery.status, 400);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
