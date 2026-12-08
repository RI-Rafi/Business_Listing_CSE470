import test from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgres://test@localhost/test';
const { handleNotificationResponse } = await import('../src/modules/notifications/notification.service.js');
await import('../src/modules/businesses/business.controller.js');

for (const { decision, status, title } of [
  { decision: 'accept', status: 'provided', title: 'Item request provided' },
  { decision: 'decline', status: 'rejected', title: 'Item request declined' },
]) {
  test(`item request ${decision} updates the request and notifies the client`, async () => {
    const statements = [];
    const notifications = [];
    const client = {
      async query(sql, params) {
        statements.push({ sql, params });
        if (sql.includes('SELECT ir.quantity')) {
          return {
            rows: [{
              quantity: 2,
              product_id: 'product-id',
              customer_id: 'customer-id',
              name: 'Apples',
              business_name: 'Fruit shop',
              business_id: 'business-id',
              category: 'market',
            }],
          };
        }
        return { rowCount: 1 };
      },
    };

    await handleNotificationResponse(
      {
        type: 'item_request',
        user_id: 'owner-id',
        data: { requestId: 'request-id', businessId: 'business-id' },
      },
      decision,
      client,
      { createNotification: async (notification) => notifications.push(notification) },
    );

    assert.ok(statements.some(({ sql, params }) => sql.includes('UPDATE item_requests') && params[0] === status));
    assert.equal(statements.some(({ sql }) => sql.includes('UPDATE products SET stock_quantity')), decision === 'accept');
    assert.equal(notifications.length, 1);
    assert.equal(notifications[0].userId, 'customer-id');
    assert.equal(notifications[0].title, title);
  });
}
