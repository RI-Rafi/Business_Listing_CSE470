import test from 'node:test';
import assert from 'node:assert/strict';
import { computeTrendingMetrics, rankTrendingBusinesses } from '../src/modules/analytics/trending.scoring.js';

// Set safe test environment variables before dynamically importing modules that validate env.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://test:test@localhost:5432/test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-key-minimum-16-chars';

const { createAnalyticsController } = await import('../src/modules/analytics/analytics.controller.js');
const { trackEventsSchema, trendingQuerySchema } = await import('../src/modules/analytics/analytics.routes.js');
const { default: app } = await import('../src/app.js');

test('computeTrendingMetrics returns zero engagement for an unvisited business', () => {
  const result = computeTrendingMetrics({
    id: '1',
    name: 'Quiet Shop',
    is_verified: false,
    product_count: 0,
  });

  assert.equal(result.engagementScore, 0);
  assert.equal(result.trendingScore, 0);
  assert.equal(result.metrics.clickRate, 0);
  assert.equal(result.metrics.groceryOrders, 0);
});

test('computeTrendingMetrics combines visits, CTR, website views, interactions, and grocery orders', () => {
  const result = computeTrendingMetrics({
    impressions: 50,
    business_clicks: 30,
    shop_visits: 35,
    website_views: 20,
    interactions: 12,
    bookmarks_count: 3,
    reviews_count: 1,
    bookings_count: 0,
    grocery_requests_count: 8,
    fulfilled_requests_count: 4,
    grocery_units: 14,
    orders_count: 2,
    delivered_orders_count: 1,
    grocery_order_events: 0,
    recent_events_24h: 9,
    product_count: 6,
    is_verified: true,
  });

  assert.equal(result.metrics.clickRate, 60);
  assert.equal(result.metrics.shopVisits, 35);
  assert.equal(result.metrics.websiteViews, 20);
  assert.equal(result.metrics.interactions, 16);
  assert.equal(result.metrics.groceryOrders, 10);
  assert.equal(result.metrics.fulfilledGroceryOrders, 5);
  assert.ok(result.scoreBreakdown.visits > 0);
  assert.ok(result.scoreBreakdown.clickRate > 0);
  assert.ok(result.scoreBreakdown.websiteViews > 0);
  assert.ok(result.scoreBreakdown.interactions > 0);
  assert.ok(result.scoreBreakdown.groceryOrdering > 0);
  assert.ok(result.scoreBreakdown.momentumAndQuality > 0);
  assert.ok(result.trendingScore > 150);
});

test('smoothed CTR avoids 1/1 outranking sustained high click volume', () => {
  const oneHit = computeTrendingMetrics({
    impressions: 1,
    business_clicks: 1,
    shop_visits: 1,
  });
  const sustained = computeTrendingMetrics({
    impressions: 50,
    business_clicks: 40,
    shop_visits: 1,
  });

  assert.equal(oneHit.metrics.clickRate, 100);
  assert.equal(sustained.metrics.clickRate, 80);
  assert.ok(sustained.scoreBreakdown.clickRate > oneHit.scoreBreakdown.clickRate);
});

test('rankTrendingBusinesses filters unvisited shops when active traffic exists and respects sort', () => {
  const rows = [
    {
      id: 'b1',
      name: 'Dhaka Daily Market',
      category: 'Grocery',
      city: 'Dhaka',
      area: 'Dhanmondi',
      impressions: 40,
      business_clicks: 25,
      shop_visits: 30,
      website_views: 15,
      interactions: 10,
      grocery_requests_count: 9,
      fulfilled_requests_count: 5,
      grocery_units: 18,
      recent_events_24h: 8,
      product_count: 8,
      is_verified: true,
      created_at: '2026-01-01T00:00:00Z',
    },
    {
      id: 'b2',
      name: 'Uttara Style Salon',
      category: 'Haircut',
      city: 'Dhaka',
      area: 'Uttara',
      impressions: 45,
      business_clicks: 36,
      shop_visits: 42,
      website_views: 25,
      interactions: 18,
      grocery_requests_count: 0,
      recent_events_24h: 12,
      product_count: 3,
      is_verified: true,
      created_at: '2026-01-02T00:00:00Z',
    },
    {
      id: 'b3',
      name: 'Unvisited Verified Store',
      category: 'Stationery',
      city: 'Dhaka',
      area: 'Mirpur',
      is_verified: true,
      product_count: 4,
      created_at: '2026-01-03T00:00:00Z',
    },
  ];

  const byScore = rankTrendingBusinesses(rows, { sort: 'score', includeUnvisited: false });
  assert.equal(byScore.items.length, 2);
  assert.equal(byScore.summary.hasActiveActivity, true);
  assert.equal(byScore.summary.totalGroceryOrders, 9);

  const byGrocery = rankTrendingBusinesses(rows, { sort: 'groceryOrders', includeUnvisited: true });
  assert.equal(byGrocery.items.length, 3);
  assert.equal(byGrocery.items[0].id, 'b1');
  assert.equal(byGrocery.items[0].rank, 1);

  const byVisits = rankTrendingBusinesses(rows, { sort: 'visits', includeUnvisited: false });
  assert.equal(byVisits.items[0].id, 'b2');
  assert.ok(byVisits.items[0].badges.includes('Most Visited'));
});

test('rankTrendingBusinesses falls back gracefully when no shops have engagement yet', () => {
  const rows = [
    { id: 'b1', name: 'Alpha', category: 'Grocery', is_verified: false, product_count: 1, created_at: '2026-01-01T00:00:00Z' },
    { id: 'b2', name: 'Beta', category: 'Hotel', is_verified: true, product_count: 5, created_at: '2026-01-02T00:00:00Z' },
  ];

  const result = rankTrendingBusinesses(rows, { includeUnvisited: false });
  assert.equal(result.summary.hasActiveActivity, false);
  assert.equal(result.items.length, 2);
  assert.equal(result.items[0].id, 'b2');
});

test('Zod schemas validate analytics events and trending query options', () => {
  const single = trackEventsSchema.safeParse({
    body: {
      businessId: '20000000-0000-0000-0000-000000000001',
      eventType: 'business_click',
      source: 'businesses_page',
    },
    params: {},
    query: {},
  });
  assert.equal(single.success, true);

  const batch = trackEventsSchema.safeParse({
    body: {
      events: [
        { businessId: '20000000-0000-0000-0000-000000000001', eventType: 'impression' },
        { businessId: '20000000-0000-0000-0000-000000000002', eventType: 'shop_visit' },
      ],
    },
    params: {},
    query: {},
  });
  assert.equal(batch.success, true);

  const invalid = trackEventsSchema.safeParse({
    body: { businessId: 'not-a-uuid', eventType: 'invalid_event' },
    params: {},
    query: {},
  });
  assert.equal(invalid.success, false);

  const queryParsed = trendingQuerySchema.safeParse({
    body: {},
    params: {},
    query: { window: '7d', sort: 'groceryOrders', limit: '10', includeUnvisited: 'true' },
  });
  assert.equal(queryParsed.success, true);
  assert.equal(queryParsed.data.query.limit, 10);
  assert.equal(queryParsed.data.query.includeUnvisited, true);
});

test('analytics controller records batches and serves ranked trending response', async () => {
  let recordedArgs = null;
  const controller = createAnalyticsController({
    recordEvents: async (events, context) => {
      recordedArgs = { events, context };
      return events.length;
    },
    fetchCandidates: async () => ({
      rows: [
        {
          id: '20000000-0000-0000-0000-000000000001',
          name: 'Dhaka Daily Market',
          category: 'Grocery',
          city: 'Dhaka',
          impressions: 20,
          business_clicks: 14,
          shop_visits: 18,
          website_views: 10,
          interactions: 6,
          grocery_requests_count: 5,
          recent_events_24h: 4,
          product_count: 3,
          is_verified: true,
        },
      ],
      filters: { categories: ['Grocery'], areas: ['Dhanmondi'] },
    }),
  });

  let statusCode = null;
  let jsonBody = null;
  const mockRes = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(body) {
      jsonBody = body;
      return this;
    },
  };

  await controller.trackEvents(
    {
      validated: {
        body: {
          events: [{ businessId: '20000000-0000-0000-0000-000000000001', eventType: 'shop_visit', source: 'businesses_page' }],
        },
      },
      user: { sub: 'user-123' },
    },
    mockRes,
    (err) => { throw err; },
  );

  assert.equal(statusCode, 201);
  assert.deepEqual(jsonBody, { recorded: 1 });
  assert.equal(recordedArgs.context.userId, 'user-123');

  jsonBody = null;
  await controller.getTrending(
    {
      validated: {
        query: {
          window: '30d',
          category: '',
          area: '',
          search: '',
          sort: 'score',
          limit: 20,
          includeUnvisited: false,
        },
      },
    },
    mockRes,
    (err) => { throw err; },
  );

  assert.equal(jsonBody.window, '30d');
  assert.equal(jsonBody.data.length, 1);
  assert.equal(jsonBody.data[0].rank, 1);
  assert.equal(jsonBody.data[0].metrics.groceryOrders, 5);
  assert.deepEqual(jsonBody.filters, { categories: ['Grocery'], areas: ['Dhanmondi'] });
});

test('Express app mounts analytics and business routes cleanly and validates bad event payloads', async () => {
  const server = app.listen(0);
  try {
    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const badEventRes = await fetch(`${baseUrl}/api/analytics/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ businessId: 'invalid', eventType: 'shop_visit' }),
    });
    assert.equal(badEventRes.status, 400);

    const badQueryRes = await fetch(`${baseUrl}/api/analytics/trending?window=999d`);
    assert.equal(badQueryRes.status, 400);

    const cors5174 = await fetch(`${baseUrl}/api/analytics/trending?window=999d`, {
      headers: { Origin: 'http://localhost:5174' },
    });
    assert.equal(cors5174.headers.get('access-control-allow-origin'), 'http://localhost:5174');

    const corsUntrusted = await fetch(`${baseUrl}/api/analytics/trending?window=999d`, {
      headers: { Origin: 'https://evil.example.com' },
    });
    assert.equal(corsUntrusted.headers.get('access-control-allow-origin'), null);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
