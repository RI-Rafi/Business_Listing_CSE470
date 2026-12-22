import test from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://test:test@localhost:5432/test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-key-minimum-16-chars';

const { deriveConversationTitle, runToolCallingAssistant } = await import('../src/modules/assistant/assistant.service.js');
const { createAssistantController } = await import('../src/modules/assistant/assistant.controller.js');
const {
  askAssistantSchema,
  conversationParamsSchema,
  renameConversationSchema,
} = await import('../src/modules/assistant/assistant.routes.js');
const { default: app } = await import('../src/app.js');

function makeFakeTools() {
  const calls = [];
  let dbMutated = false;

  return {
    calls,
    wasMutated: () => dbMutated,
    tools: {
      search_businesses: async (args) => {
        calls.push({ name: 'search_businesses', args });
        return {
          data: {
            count: 1,
            businesses: [
              { id: 'biz-1', name: 'Gulshan Fresh Mart', category: 'Groceries', area: 'Gulshan', minPrice: 210 },
            ],
          },
          matches: [
            { type: 'business', id: 'biz-1', businessId: 'biz-1', title: 'Gulshan Fresh Mart', link: '/businesses/biz-1' },
          ],
        };
      },
      search_products: async (args) => {
        calls.push({ name: 'search_products', args });
        return {
          data: {
            count: 1,
            products: [
              {
                id: 'prod-1',
                name: 'Rice 5kg',
                businessId: 'biz-1',
                businessName: 'Gulshan Fresh Mart',
                price: 450,
                stockQuantity: 20,
                quantityUnit: 'Per Item',
                area: 'Gulshan',
              },
            ],
          },
          matches: [
            { type: 'product', id: 'prod-1', businessId: 'biz-1', title: 'Rice 5kg', price: 450, stockQuantity: 20, link: '/businesses/biz-1' },
          ],
        };
      },
      get_business_details: async (args) => {
        calls.push({ name: 'get_business_details', args });
        return { data: { found: false }, matches: [] };
      },
      get_active_deals: async (args) => {
        calls.push({ name: 'get_active_deals', args });
        return {
          data: {
            count: 1,
            deals: [{ id: 'deal-1', title: '10% off Oil', businessName: 'Gulshan Fresh Mart', discountPercent: 10, salePrice: 189 }],
          },
          matches: [{ type: 'deal', id: 'deal-1', businessId: 'biz-1', title: '10% off Oil', link: '/businesses/biz-1' }],
        };
      },
      get_trending_shops: async (args) => {
        calls.push({ name: 'get_trending_shops', args });
        return {
          data: {
            window: args.window || '30d',
            count: 1,
            shops: [
              { rank: 1, id: 'biz-1', name: 'Gulshan Fresh Mart', category: 'Groceries', area: 'Gulshan', trendingScore: 88.5, shopVisits: 42, clickRate: 55 },
            ],
          },
          matches: [{ type: 'business', id: 'biz-1', businessId: 'biz-1', title: 'Gulshan Fresh Mart', trendingScore: 88.5, link: '/businesses/biz-1' }],
        };
      },
      get_service_availability: async (args) => {
        calls.push({ name: 'get_service_availability', args });
        return {
          data: {
            count: 1,
            providers: [
              { businessId: 'biz-2', businessName: 'Uttara Style Salon', serviceName: 'Haircut', providerName: 'Karim', seatNumber: 1, status: 'available' },
            ],
          },
          matches: [{ type: 'service_person', id: 'sp-1', businessId: 'biz-2', title: 'Haircut', status: 'available', link: '/businesses/biz-2' }],
        };
      },
      draft_recurring_reminder: async (args) => {
        calls.push({ name: 'draft_recurring_reminder', args });
        const draft = {
          title: args.title,
          kind: args.kind || 'good',
          businessId: 'biz-1',
          businessName: args.businessName || 'Gulshan Fresh Mart',
          productId: 'prod-1',
          productName: args.productName || 'Rice 5kg',
          frequency: args.frequency,
          frequencyLabel: 'Every 2 weeks',
          timeOfDay: args.timeOfDay || '09:00',
          timezone: 'Asia/Dhaka',
          requiresConfirmation: true,
        };
        return { data: { draft, savedToDatabase: false }, matches: [], reminderDraft: draft };
      },
    },
  };
}

test('Gemini tool-calling loop executes functionCall, preserves thoughtSignature, and returns grounded reply', async () => {
  const fake = makeFakeTools();
  const requests = [];

  const mockFetch = async (url, options) => {
    requests.push({ url, headers: options.headers, body: JSON.parse(options.body) });
    if (requests.length === 1) {
      return {
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                role: 'model',
                parts: [
                  {
                    thoughtSignature: 'sig-abc-123',
                    functionCall: {
                      name: 'search_products',
                      args: { query: 'rice', maxPrice: 500 },
                    },
                  },
                ],
              },
            },
          ],
        }),
      };
    }

    return {
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              role: 'model',
              parts: [{ text: 'Rice 5kg is ৳450 at Gulshan Fresh Mart (20 in stock).' }],
            },
          },
        ],
      }),
    };
  };

  const result = await runToolCallingAssistant({
    question: 'Find rice under 500',
    apiKey: 'fake-gemini-key',
    model: 'gemini-2.5-flash',
    fetchImpl: mockFetch,
    tools: fake.tools,
  });

  assert.equal(result.mode, 'gemini');
  assert.deepEqual(result.toolsUsed, ['search_products']);
  assert.equal(result.matches.length, 1);
  assert.match(result.reply, /Rice 5kg/);
  assert.equal(requests.length, 2);
  assert.equal(requests[0].headers['x-goog-api-key'], 'fake-gemini-key');
  assert.ok(!requests[0].url.includes('fake-gemini-key'));
  // Ensure thoughtSignature part from turn 1 is preserved in turn 2 contents.
  const modelTurn = requests[1].body.contents.find((c) => c.role === 'model');
  assert.equal(modelTurn.parts[0].thoughtSignature, 'sig-abc-123');
});

test('assistant falls back cleanly when API key is absent or Gemini returns HTTP 429', async () => {
  const fakeNoKey = makeFakeTools();
  const localResult = await runToolCallingAssistant({
    question: 'Find groceries under ৳500 in Gulshan',
    apiKey: '',
    tools: fakeNoKey.tools,
  });
  assert.equal(localResult.mode, 'local_tools');
  assert.deepEqual(localResult.toolsUsed, ['search_products']);
  assert.equal(fakeNoKey.calls[0].args.maxPrice, 500);
  assert.equal(fakeNoKey.calls[0].args.area, 'Gulshan');
  assert.match(localResult.reply, /Rice 5kg/);

  const fake429 = makeFakeTools();
  const fallbackResult = await runToolCallingAssistant({
    question: 'Which shops are trending right now?',
    apiKey: 'fake-gemini-key',
    fetchImpl: async () => ({ ok: false, status: 429 }),
    tools: fake429.tools,
  });
  assert.equal(fallbackResult.mode, 'fallback');
  assert.equal(fallbackResult.fallbackReason, 'llm_unavailable');
  assert.deepEqual(fallbackResult.toolsUsed, ['get_trending_shops']);
  assert.match(fallbackResult.reply, /Gulshan Fresh Mart/);
});

test('draft_recurring_reminder returns confirmation draft without mutating database', async () => {
  const fake = makeFakeTools();
  const result = await runToolCallingAssistant({
    question: 'Remind me to buy Rice 5kg from Gulshan Fresh Mart every 2 weeks at 10am',
    apiKey: '',
    tools: fake.tools,
  });
  assert.equal(fake.wasMutated(), false);
  assert.deepEqual(result.toolsUsed, ['draft_recurring_reminder']);
  assert.equal(result.reminderDraft.frequency, 'biweekly');
  assert.equal(result.reminderDraft.timeOfDay, '10:00');
  assert.equal(result.reminderDraft.requiresConfirmation, true);
  assert.match(result.reply, /Confirm & Save Reminder/);
});

test('assistant Zod schema and Express routes behave as expected', async () => {
  assert.equal(
    askAssistantSchema.safeParse({
      body: { question: '   ' },
      params: {},
      query: {},
    }).success,
    false,
  );
  assert.equal(
    askAssistantSchema.safeParse({
      body: { question: 'a'.repeat(1001) },
      params: {},
      query: {},
    }).success,
    false,
  );

  const server = app.listen(0);
  try {
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    const statusRes = await fetch(`${baseUrl}/api/assistant/status`);
    assert.equal(statusRes.status, 200);
    const statusBody = await statusRes.json();
    assert.equal(Array.isArray(statusBody.tools), true);
    assert.ok(statusBody.tools.includes('draft_recurring_reminder'));

    const historyUnauth = await fetch(`${baseUrl}/api/assistant/history`);
    assert.equal(historyUnauth.status, 401);

    const convsUnauth = await fetch(`${baseUrl}/api/assistant/conversations`);
    assert.equal(convsUnauth.status, 401);

    const badAsk = await fetch(`${baseUrl}/api/assistant/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: '' }),
    });
    assert.equal(badAsk.status, 400);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('deriveConversationTitle and conversation controller enforce thread ownership and scoping', async () => {
  assert.equal(deriveConversationTitle('   Find groceries under ৳500?!  '), 'Find groceries under ৳500');
  assert.equal(deriveConversationTitle('   '), 'New chat');
  const longTitle = deriveConversationTitle(
    'Compare all grocery prices between Gulshan Fresh Mart and Dhaka Daily Market right now please',
  );
  assert.ok(longTitle.length <= 60 && longTitle.endsWith('…'));

  assert.equal(
    conversationParamsSchema.safeParse({
      params: { conversationId: '20000000-0000-0000-0000-000000000001' },
      body: {},
      query: {},
    }).success,
    true,
  );
  assert.equal(
    renameConversationSchema.safeParse({
      params: { conversationId: '20000000-0000-0000-0000-000000000001' },
      body: { title: 'Weekly Groceries' },
      query: {},
    }).success,
    true,
  );

  const makeRes = () => {
    const res = { statusCode: 200, body: null };
    res.status = (code) => { res.statusCode = code; return res; };
    res.json = (payload) => { res.body = payload; return res; };
    return res;
  };

  let receivedHistory = null;
  let savedConvId = null;
  const controller = createAssistantController({
    apiKey: '',
    getConversationRow: async (userId, convId) =>
      userId === 'user-1' && convId === 'conv-1' ? { id: 'conv-1', title: 'Groceries' } : null,
    loadHistory: async (_userId, { conversationId }) =>
      conversationId === 'conv-1' ? [{ role: 'user', content: 'Previous turn in conv-1' }] : [],
    runAssistant: async ({ history }) => {
      receivedHistory = history;
      return { reply: 'Grounded reply', mode: 'local_tools', toolsUsed: [], matches: [], reminderDraft: null };
    },
    saveExchange: async (_userId, _q, _r, { conversationId }) => {
      savedConvId = conversationId || 'auto-created-conv';
      return { id: 'msg-9', conversation: { id: savedConvId, title: 'Auto Title' }, created_at: '2026-12-22T00:00:00.000Z' };
    },
  });

  // Foreign conversationId -> 404
  const foreignRes = makeRes();
  await controller.ask(
    { user: { sub: 'intruder' }, validated: { body: { question: 'hi', conversationId: 'conv-1', history: [] } } },
    foreignRes,
    (e) => { throw e; },
  );
  assert.equal(foreignRes.statusCode, 404);

  // Owned conversationId loads strictly its own history
  const scopedRes = makeRes();
  await controller.ask(
    { user: { sub: 'user-1' }, validated: { body: { question: 'follow up', conversationId: 'conv-1', history: [] } } },
    scopedRes,
    (e) => { throw e; },
  );
  assert.equal(scopedRes.statusCode, 200);
  assert.equal(receivedHistory.length, 1);
  assert.equal(receivedHistory[0].content, 'Previous turn in conv-1');
  assert.equal(scopedRes.body.conversationId, 'conv-1');

  // New chat (no conversationId) starts with empty history and auto-creates a thread
  const freshRes = makeRes();
  await controller.ask(
    { user: { sub: 'user-1' }, validated: { body: { question: 'new topic', conversationId: null, history: [] } } },
    freshRes,
    (e) => { throw e; },
  );
  assert.equal(freshRes.statusCode, 200);
  assert.equal(receivedHistory.length, 0);
  assert.equal(freshRes.body.conversationId, 'auto-created-conv');
});
