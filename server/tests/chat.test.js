import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://test:test@localhost:5432/test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-key-minimum-16-chars';

const { createChatController } = await import('../src/modules/chat/chat.controller.js');
const {
  listConversationsSchema,
  openConversationSchema,
  sendMessageSchema,
} = await import('../src/modules/chat/chat.routes.js');
const { default: app } = await import('../src/app.js');

test('chat Zod schemas validate conversation opening, listing filters, and message bodies', () => {
  assert.equal(
    openConversationSchema.safeParse({
      body: {
        businessId: '20000000-0000-0000-0000-000000000001',
        productId: '30000000-0000-0000-0000-000000000001',
      },
      params: {},
      query: {},
    }).success,
    true,
  );

  assert.equal(
    openConversationSchema.safeParse({
      body: { businessId: 'bad-id' },
      params: {},
      query: {},
    }).success,
    false,
  );

  const listEmpty = listConversationsSchema.safeParse({
    body: {},
    params: {},
    query: { businessId: '', productId: '' },
  });
  assert.equal(listEmpty.success, true);

  assert.equal(
    sendMessageSchema.safeParse({
      params: { conversationId: '40000000-0000-0000-0000-000000000001' },
      body: { body: '   ' },
      query: {},
    }).success,
    false,
  );

  assert.equal(
    sendMessageSchema.safeParse({
      params: { conversationId: '40000000-0000-0000-0000-000000000001' },
      body: { body: 'Is this fresh today?' },
      query: {},
    }).success,
    true,
  );
});

test('chat controller opens item conversations, enforces membership, and sends messages', async () => {
  const controller = createChatController({
    openOrCreate: async ({ businessId, productId, customerId }) => ({
      conversation: {
        id: 'conv-1',
        business_id: businessId,
        product_id: productId,
        customer_id: customerId,
        owner_name: 'Demo Owner',
        customer_name: 'Iftakhar Rahat',
        product_name: 'Fresh Vegetable Box',
      },
      messages: [],
    }),
    listForUser: async (userId) => [
      { id: 'conv-1', customer_id: userId, last_message: 'Hello', unread_count: 0 },
    ],
    getConversation: async (conversationId, userId) =>
      conversationId === 'conv-1' && userId === 'user-1' ? { id: 'conv-1' } : null,
    getMessagesAndMark: async () => [
      { id: 'msg-1', sender_id: 'user-1', sender_name: 'Iftakhar Rahat', body: 'Hello' },
    ],
    createMessage: async ({ conversationId, senderId, body }) => ({
      message: {
        id: 'msg-2',
        conversation_id: conversationId,
        sender_id: senderId,
        sender_name: 'Iftakhar Rahat',
        body,
      },
    }),
    summaryForUser: async () => ({ count: 3, hasConversations: true }),
  });

  const makeRes = () => {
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
  };

  const openRes = makeRes();
  await controller.openConversation(
    {
      user: { sub: 'user-1' },
      validated: { body: { businessId: 'b1', productId: 'p1' } },
    },
    openRes,
    (e) => { throw e; },
  );
  assert.equal(openRes.statusCode, 200);
  assert.equal(openRes.body.conversation.customer_name, 'Iftakhar Rahat');

  const forbiddenRes = makeRes();
  await controller.getMessages(
    {
      user: { sub: 'intruder' },
      validated: { params: { conversationId: 'conv-1' } },
    },
    forbiddenRes,
    (e) => { throw e; },
  );
  assert.equal(forbiddenRes.statusCode, 404);

  const sendRes = makeRes();
  await controller.sendMessage(
    {
      user: { sub: 'user-1' },
      validated: {
        params: { conversationId: 'conv-1' },
        body: { body: 'Available now?' },
      },
    },
    sendRes,
    (e) => { throw e; },
  );
  assert.equal(sendRes.statusCode, 201);
  assert.equal(sendRes.body.message.body, 'Available now?');

  const unreadRes = makeRes();
  await controller.getUnreadCount({ user: { sub: 'user-1' } }, unreadRes, (e) => { throw e; });
  assert.deepEqual(unreadRes.body, { count: 3, hasConversations: true });
});

test('Express chat endpoints require auth and validate message input', async t => {
  const { pool } = await import('../src/config/database.js');
  t.mock.method(pool, 'query', async sql => {
    assert.match(sql, /account_password_security/);
    return { rows: [{ version: 0 }] };
  });
  const server = app.listen(0);
  try {
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    const unauth = await fetch(`${baseUrl}/api/chat/conversations`);
    assert.equal(unauth.status, 401);

    const token = jwt.sign({ sub: '10000000-0000-0000-0000-000000000001', role: 'owner' }, process.env.JWT_SECRET);
    const badBody = await fetch(`${baseUrl}/api/chat/conversations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ businessId: 'invalid' }),
    });
    assert.equal(badBody.status, 400);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
