import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://test:test@localhost:5432/test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-key-minimum-16-chars';

const { computeNextRunAt, formatFrequencyLabel } = await import('../src/modules/reminders/schedule.js');
const { buildReminderNotificationContent } = await import('../src/modules/reminders/reminders.worker.js');
const { createRemindersController } = await import('../src/modules/reminders/reminders.controller.js');
const { createReminderSchema, updateReminderSchema } = await import('../src/modules/reminders/reminders.routes.js');
const { default: app } = await import('../src/app.js');

function makeRes() {
  const res = { statusCode: 200, body: null };
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (payload) => {
    res.body = payload;
    return res;
  };
  return res;
}

test('computeNextRunAt handles Asia/Dhaka offset, month-end clamping, leap year, overdue skipping, and endAt', () => {
  // 09:00 Asia/Dhaka (UTC+6) is 03:00 UTC.
  const sameDayFuture = computeNextRunAt({
    frequency: 'daily',
    timeOfDay: '09:00',
    timezone: 'Asia/Dhaka',
    afterDate: new Date('2026-05-01T02:00:00.000Z'),
  });
  assert.equal(sameDayFuture.toISOString(), '2026-05-01T03:00:00.000Z');

  // If 09:00 Asia/Dhaka already passed today, move to tomorrow.
  const nextDay = computeNextRunAt({
    frequency: 'daily',
    timeOfDay: '09:00',
    timezone: 'Asia/Dhaka',
    afterDate: new Date('2026-05-01T04:00:00.000Z'),
  });
  assert.equal(nextDay.toISOString(), '2026-05-02T03:00:00.000Z');

  // Month-end clamping: Jan 31 -> Feb 28 (non-leap year 2026).
  const febClamped = computeNextRunAt({
    frequency: 'monthly',
    timeOfDay: '09:00',
    timezone: 'Asia/Dhaka',
    anchorDate: new Date('2026-01-31T03:00:00.000Z'),
    afterDate: new Date('2026-01-31T03:00:00.000Z'),
  });
  assert.equal(febClamped.toISOString(), '2026-02-28T03:00:00.000Z');

  // Month-end clamping: Jan 31 -> Feb 29 (leap year 2028).
  const leapClamped = computeNextRunAt({
    frequency: 'monthly',
    timeOfDay: '09:00',
    timezone: 'Asia/Dhaka',
    anchorDate: new Date('2028-01-31T03:00:00.000Z'),
    afterDate: new Date('2028-01-31T03:00:00.000Z'),
  });
  assert.equal(leapClamped.toISOString(), '2028-02-29T03:00:00.000Z');

  // Overdue interval skipping: 10 days missed on weekly anchor jumps past afterDate.
  const skipped = computeNextRunAt({
    frequency: 'weekly',
    timeOfDay: '09:00',
    timezone: 'Asia/Dhaka',
    anchorDate: new Date('2026-05-01T03:00:00.000Z'),
    afterDate: new Date('2026-05-11T04:00:00.000Z'),
  });
  assert.equal(skipped.toISOString(), '2026-05-15T03:00:00.000Z');

  // Cutoff returns null when next occurrence exceeds endAt.
  const expired = computeNextRunAt({
    frequency: 'weekly',
    timeOfDay: '09:00',
    timezone: 'Asia/Dhaka',
    anchorDate: new Date('2026-05-01T03:00:00.000Z'),
    afterDate: new Date('2026-05-01T04:00:00.000Z'),
    endAt: new Date('2026-05-05T00:00:00.000Z'),
  });
  assert.equal(expired, null);

  assert.equal(formatFrequencyLabel('biweekly'), 'Every 2 weeks');
  assert.equal(formatFrequencyLabel('custom_days', 10), 'Every 10 days');
  assert.equal(formatFrequencyLabel('custom_days', 1), 'Every day');
});

test('buildReminderNotificationContent escapes HTML and includes live item details', () => {
  const content = buildReminderNotificationContent(
    {
      id: 'rem-1',
      title: 'Buy <script>alert(1)</script>',
      note: 'Check <b>fresh</b> batch',
      kind: 'good',
      frequency: 'custom_days',
      interval_days: 10,
      business_id: 'biz-1',
      business_name: 'Gulshan & Fresh',
      business_status: 'active',
      product_id: 'prod-1',
      product_name: 'Rice "5kg"',
      product_price: 450,
      product_stock: 12,
      product_is_active: true,
      active_deal_count: 2,
    },
    { isTest: true },
  );

  assert.ok(!content.message.includes('<script>'));
  assert.ok(content.message.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(content.message.includes('Gulshan &amp; Fresh'));
  assert.ok(content.message.includes('৳450'));
  assert.ok(content.message.includes('12 in stock'));
  assert.ok(content.message.includes('2 active deals'));
  assert.equal(content.data.businessId, 'biz-1');
  assert.equal(content.data.isTest, true);
});

test('reminders Zod schemas accept seeded demo UUIDs and validate updates', () => {
  assert.equal(
    createReminderSchema.safeParse({
      body: {
        businessId: '20000000-0000-0000-0000-000000000001',
        productId: '30000000-0000-0000-0000-000000000001',
        kind: 'good',
        title: 'Restock oil',
        frequency: 'biweekly',
        timeOfDay: '10:30',
      },
      params: {},
      query: {},
    }).success,
    true,
  );

  assert.equal(
    createReminderSchema.safeParse({
      body: {
        businessId: 'not-a-uuid',
        title: 'Restock oil',
        frequency: 'weekly',
      },
      params: {},
      query: {},
    }).success,
    false,
  );

  assert.equal(
    updateReminderSchema.safeParse({
      params: { reminderId: '40000000-0000-0000-0000-000000000001' },
      body: { snoozeMinutes: 1440, isActive: true },
      query: {},
    }).success,
    true,
  );
});

test('reminders controller enforces custom_days interval, ownership 404, snooze, pause, and test trigger', async () => {
  const stored = {
    id: 'rem-1',
    user_id: 'owner-1',
    title: 'Weekly Rice',
    note: '',
    kind: 'good',
    frequency: 'weekly',
    interval_days: null,
    time_of_day: '09:00',
    timezone: 'Asia/Dhaka',
    next_run_at: new Date(Date.now() + 86_400_000).toISOString(),
    end_at: null,
    is_active: true,
  };
  let triggeredFor = null;
  let lastPatch = null;

  const controller = createRemindersController({
    verifyLinks: async ({ businessId, productId }) => ({ businessId, productId }),
    createRow: async (row) => ({ id: 'rem-new', ...row }),
    getRow: async (id, userId) => (id === 'rem-1' && userId === 'owner-1' ? stored : null),
    updateRow: async (_id, _userId, patch) => {
      lastPatch = patch;
      return { ...stored, ...patch };
    },
    triggerTest: async (reminder) => {
      triggeredFor = reminder.id;
      return { id: 'notif-1', type: 'reminder' };
    },
  });

  // Missing intervalDays for custom_days -> 400
  const missingInterval = makeRes();
  await controller.create(
    {
      user: { sub: 'owner-1' },
      validated: {
        body: {
          title: 'Custom alert',
          kind: 'good',
          frequency: 'custom_days',
          timeOfDay: '09:00',
          timezone: 'Asia/Dhaka',
        },
      },
    },
    missingInterval,
    (err) => { throw err; },
  );
  assert.equal(missingInterval.statusCode, 400);

  // Foreign user cannot update reminder -> 404
  const foreignUpdate = makeRes();
  await controller.update(
    {
      user: { sub: 'other-user' },
      validated: { params: { reminderId: 'rem-1' }, body: { isActive: false } },
    },
    foreignUpdate,
    (err) => { throw err; },
  );
  assert.equal(foreignUpdate.statusCode, 404);

  // Invalid endAt on update -> 400
  const invalidEnd = makeRes();
  await controller.update(
    {
      user: { sub: 'owner-1' },
      validated: { params: { reminderId: 'rem-1' }, body: { endAt: 'not-a-date' } },
    },
    invalidEnd,
    (err) => { throw err; },
  );
  assert.equal(invalidEnd.statusCode, 400);

  // Snooze + pause updates nextRunAt ahead of now and sets isActive false
  const beforeSnooze = Date.now();
  const snoozeRes = makeRes();
  await controller.update(
    {
      user: { sub: 'owner-1' },
      validated: { params: { reminderId: 'rem-1' }, body: { snoozeMinutes: 1440, isActive: false } },
    },
    snoozeRes,
    (err) => { throw err; },
  );
  assert.equal(snoozeRes.statusCode, 200);
  assert.equal(lastPatch.isActive, false);
  assert.ok(lastPatch.nextRunAt.getTime() >= beforeSnooze + 1439 * 60_000);

  // Test trigger sends notification
  const triggerRes = makeRes();
  await controller.trigger(
    {
      user: { sub: 'owner-1' },
      validated: { params: { reminderId: 'rem-1' } },
    },
    triggerRes,
    (err) => { throw err; },
  );
  assert.equal(triggerRes.statusCode, 201);
  assert.equal(triggeredFor, 'rem-1');
});

test('Express reminders endpoints require auth and reject invalid payloads', async t => {
  const { pool } = await import('../src/config/database.js');
  t.mock.method(pool, 'query', async sql => {
    assert.match(sql, /account_password_security/);
    return { rows: [{ version: 0 }] };
  });
  const server = app.listen(0);
  try {
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    const unauth = await fetch(`${baseUrl}/api/reminders`);
    assert.equal(unauth.status, 401);

    const token = jwt.sign({ sub: '10000000-0000-0000-0000-000000000001', role: 'customer' }, process.env.JWT_SECRET);
    const badCreate = await fetch(`${baseUrl}/api/reminders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ title: 'x', frequency: 'yearly' }),
    });
    assert.equal(badCreate.status, 400);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
