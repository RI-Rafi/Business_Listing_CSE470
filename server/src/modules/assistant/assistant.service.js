import { query } from '../../config/database.js';
import { createAssistantTools, TOOL_DECLARATIONS } from './assistant.tools.js';

const SYSTEM_INSTRUCTION = [
  'You are the Local Listing AI Assistant for a local business directory in Dhaka, Bangladesh.',
  'Always ground every factual answer about shops, products, prices (in BDT ৳), stock, deals, trending rankings, and service provider availability in live tool outputs.',
  'Never invent business names, prices, discounts, stock counts, phone numbers, or schedules. If a tool returns no matches, state that clearly.',
  'When a customer asks to set up a recurring reminder, call draft_recurring_reminder so the UI shows a confirmation card below your message. Never claim a reminder was already saved.',
  'Keep replies concise, friendly, and clear plain text (avoid raw HTML or Markdown asterisks like **bold**).',
].join(' ');

const KNOWN_AREAS = [
  'Gulshan',
  'Uttara',
  'Dhanmondi',
  'Mirpur',
  'Banani',
  'Old Dhaka',
  'Mohammadpur',
  'Badda',
  'Bashundhara',
  'Motijheel',
  'Khilgaon',
  'Rampura',
];

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'is', 'are', 'was', 'in', 'on', 'at', 'of', 'for', 'to', 'me', 'my',
  'find', 'show', 'list', 'give', 'tell', 'what', 'which', 'where', 'who', 'any', 'some',
  'all', 'from', 'with', 'about', 'can', 'could', 'would', 'please', 'need', 'want',
  'looking', 'under', 'below', 'less', 'than', 'within', 'max', 'bdt', 'tk', 'taka',
  'cheap', 'cheaper', 'good', 'goods', 'item', 'items', 'product', 'products', 'shop',
  'shops', 'business', 'businesses', 'store', 'stores', 'local', 'price', 'prices',
  'cost', 'available', 'availability', 'active', 'current', 'currently', 'live', 'latest',
  'open', 'now', 'today', 'right', 'free', 'seat', 'seats', 'wait', 'time', 'update',
  'updates', 'announcement', 'announcements', 'restocked', 'hairdresser', 'hairdressers',
  'barber', 'barbers', 'barbar', 'stylist', 'stylists', 'salon', 'salons', 'napid',
  'remind', 'reminder', 'reminders', 'set', 'create', 'schedule', 'recurring', 'repeat',
  'every', 'each', 'day', 'days', 'daily', 'week', 'weeks', 'weekly', 'biweekly', 'month',
  'months', 'monthly', 'morning', 'afternoon', 'evening', 'night', 'am', 'pm', 'o', 'clock',
  'buy', 'order', 'restock', 'check', 'get', 'book', 'hair', 'deal', 'deals', 'offer',
  'offers', 'discount', 'discounts', 'sale', 'sales', 'promo', 'trending', 'popular',
  'visited', 'most', 'top', 'best', 'ranked', 'ranking', 'and', 'or', 'do', 'does', 'have',
  'has', 'there', 'here', 'this', 'that', 'near', 'nearby', 'by', 'be', 'it', 'you',
]);

function dedupeMatches(matches) {
  const seen = new Set();
  const output = [];
  for (const item of matches) {
    const key = `${item.type}:${item.id}`;
    if (!seen.has(key)) {
      seen.add(key);
      output.push(item);
    }
  }
  return output.slice(0, 12);
}

function extractArea(question) {
  for (const area of KNOWN_AREAS) {
    if (new RegExp(`\\b${area.replace(/\s+/g, '\\s+')}\\b`, 'i').test(question)) {
      return area;
    }
  }
  const match = question.match(/\b(?:in|at|around|near)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/);
  if (match && !['Dhaka', 'Local', 'Listing'].includes(match[1])) {
    return match[1];
  }
  return '';
}

function extractMaxPrice(question) {
  const match = question.match(
    /(?:under|below|less\s+than|cheaper\s+than|max(?:imum)?|within|up\s+to|<=?)\s*(?:৳|bdt|tk\.?)?\s*(\d{2,6})/i,
  );
  if (match) return Number(match[1]);
  return null;
}

function extractKeywords(question, area) {
  let cleaned = question.toLowerCase();
  if (area) {
    cleaned = cleaned.replace(new RegExp(`\\b${area.toLowerCase()}\\b`, 'g'), ' ');
  }
  cleaned = cleaned
    .replace(/(?:under|below|less\s+than|cheaper\s+than|max(?:imum)?|within|up\s+to|<=?)\s*(?:৳|bdt|tk\.?)?\s*\d+/gi, ' ')
    .replace(/\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/gi, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ');

  const tokens = cleaned
    .split(/\s+/)
    .filter((token) => token.length >= 2 && !STOP_WORDS.has(token) && !/^\d+$/.test(token));
  return tokens.join(' ').trim();
}

function parseReminderIntent(question) {
  const lower = question.toLowerCase();
  const isReminder = /\b(remind me|set (?:a )?reminder|create (?:a )?reminder|recurring reminder|schedule (?:a )?reminder|remind\b)\b/.test(lower);
  if (!isReminder) return null;

  let frequency = 'weekly';
  let intervalDays = null;
  const customDaysMatch = lower.match(/\bevery\s+(\d{1,3})\s+days?\b/);
  if (customDaysMatch) {
    frequency = 'custom_days';
    intervalDays = Math.min(365, Math.max(1, Number(customDaysMatch[1])));
  } else if (/\b(biweekly|bi-weekly|every\s+(?:2|two)\s+weeks|fortnightly)\b/.test(lower)) {
    frequency = 'biweekly';
  } else if (/\b(daily|every\s+day|each\s+day)\b/.test(lower)) {
    frequency = 'daily';
  } else if (/\b(monthly|every\s+month|each\s+month)\b/.test(lower)) {
    frequency = 'monthly';
  } else if (/\b(weekly|every\s+week|each\s+week|every\s+(?:sun|mon|tues|wednes|thurs|fri|satur)day)\b/.test(lower)) {
    frequency = 'weekly';
  }

  let timeOfDay = '09:00';
  const timeMatch = lower.match(/\bat\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/);
  if (timeMatch) {
    let hour = Number(timeMatch[1]);
    const minute = timeMatch[2] ? Number(timeMatch[2]) : 0;
    const meridiem = timeMatch[3];
    if (meridiem === 'pm' && hour < 12) hour += 12;
    if (meridiem === 'am' && hour === 12) hour = 0;
    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
      timeOfDay = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    }
  } else if (/\bevening\b/.test(lower)) {
    timeOfDay = '18:00';
  } else if (/\bafternoon\b/.test(lower)) {
    timeOfDay = '14:00';
  } else if (/\bnight\b/.test(lower)) {
    timeOfDay = '20:00';
  }

  const isService = /\b(haircut|salon|service|grooming|barber|cleaning|repair|checkup|appointment|trim|spa)\b/.test(lower);
  const kind = isService ? 'service' : 'good';

  // Extract subject between "to buy/get/book/order/check/for" and frequency/time clauses.
  const subjectMatch = question.match(
    /(?:remind me(?:\s+to)?(?:\s+(?:buy|order|get|restock|book|schedule|check))?|reminder\s+(?:for|to))\s+(.+?)(?=\s+(?:every|daily|weekly|biweekly|monthly|at\s+\d|starting|from\b)|[,.!?]|$)/i,
  );
  let targetPhrase = subjectMatch ? subjectMatch[1].trim() : '';
  targetPhrase = targetPhrase.replace(/\b(?:my|a|an|the|some)\b/gi, ' ').replace(/\s+/g, ' ').trim();

  let businessName = '';
  let productName = targetPhrase;
  const atShopMatch = targetPhrase.match(/^(.+?)\s+(?:at|from)\s+(.+)$/i);
  if (atShopMatch) {
    productName = atShopMatch[1].trim();
    businessName = atShopMatch[2].trim();
  }

  const title = productName
    ? `${isService ? 'Book' : 'Restock'} ${productName.charAt(0).toUpperCase()}${productName.slice(1)}`
    : businessName
      ? `Visit ${businessName}`
      : 'Recurring listing reminder';

  return {
    title: title.slice(0, 160),
    kind,
    businessName,
    productName,
    frequency,
    intervalDays,
    timeOfDay,
    note: question.slice(0, 240),
  };
}

function formatPrice(value) {
  const num = Number(value);
  return Number.isFinite(num) ? `৳${num}` : 'price N/A';
}

export async function runLocalToolPlan({
  question,
  tools = createAssistantTools(),
  mode = 'local_tools',
  fallbackReason = null,
}) {
  const q = String(question || '').trim();
  const lower = q.toLowerCase();
  const area = extractArea(q);
  const maxPrice = extractMaxPrice(q);
  const toolsUsed = [];
  const allMatches = [];
  const lines = [];
  let reminderDraft = null;

  const reminderArgs = parseReminderIntent(q);
  if (reminderArgs) {
    toolsUsed.push('draft_recurring_reminder');
    const result = await tools.draft_recurring_reminder(reminderArgs);
    allMatches.push(...(result.matches || []));
    reminderDraft = result.reminderDraft || null;

    if (reminderDraft) {
      const targetText = [
        reminderDraft.productName ? `${reminderDraft.productName}` : null,
        reminderDraft.businessName ? `at ${reminderDraft.businessName}` : null,
      ].filter(Boolean).join(' ');
      lines.push(
        `I prepared a ${reminderDraft.frequencyLabel.toLowerCase()} reminder draft: "${reminderDraft.title}"${targetText ? ` (${targetText})` : ''} at ${reminderDraft.timeOfDay} (${reminderDraft.timezone}).`,
      );
      lines.push('Review the confirmation card below and click "Confirm & Save Reminder" to schedule it.');
    }

    return {
      reply: lines.join('\n'),
      mode,
      fallbackReason,
      toolsUsed,
      matches: dedupeMatches(allMatches),
      reminderDraft,
    };
  }

  const wantsTrending = /\b(trending|popular|most visited|top shop|top shops|best shop|best shops|ranking|rankings)\b/.test(lower);
  const wantsDeals = /\b(deal|deals|discount|discounts|offer|offers|sale|sales|promo|restock|restocks|back in stock)\b/.test(lower);
  const wantsAvailability = /\b(available|availability|barber|barbers|barbar|hairdresser|hairdressers|stylist|stylists|napid|seat|seats|free now|open slot|wait time|service person)\b/.test(lower);

  if (wantsTrending) {
    const window = /\b7\s*d|this week|last week|7 days\b/.test(lower) ? '7d' : /\ball time|overall\b/.test(lower) ? 'all' : '30d';
    toolsUsed.push('get_trending_shops');
    const result = await tools.get_trending_shops({ window, area, limit: 5 });
    allMatches.push(...(result.matches || []));
    const shops = result.data?.shops || [];
    if (shops.length) {
      lines.push(`Top trending shops${area ? ` in ${area}` : ''} (${window}):`);
      for (const s of shops) {
        lines.push(`- #${s.rank} ${s.name} (${s.category}${s.area ? `, ${s.area}` : ''}) — Score ${s.trendingScore}, ${s.shopVisits} visits, ${s.clickRate}% CTR`);
      }
    } else {
      lines.push(`I didn't find active trending shops${area ? ` in ${area}` : ''} right now.`);
    }
  }

  if (wantsDeals) {
    const keywords = extractKeywords(q, area);
    toolsUsed.push('get_active_deals');
    const result = await tools.get_active_deals({ query: keywords.length <= 24 ? keywords : '', limit: 6 });
    allMatches.push(...(result.matches || []));
    const deals = result.data?.deals || [];
    if (deals.length) {
      lines.push('Active deals and restock updates:');
      for (const d of deals) {
        const discount = d.discountPercent !== null ? ` (${d.discountPercent}% off)` : '';
        const price = d.salePrice !== null ? ` · ${formatPrice(d.salePrice)}` : '';
        lines.push(`- ${d.title}${discount}${price} at ${d.businessName}`);
      }
    } else {
      lines.push('There are no active deals or restock announcements matching your query right now.');
    }
  }

  if (wantsAvailability) {
    const keywords = extractKeywords(q, area).replace(/\b(haircut|salon)\b/gi, '').trim();
    const serviceQuery = keywords || (/\b(haircut|salon|barber|barbers|barbar|hairdresser|hairdressers|napid)\b/.test(lower) ? 'hair' : '');
    toolsUsed.push('get_service_availability');
    const result = await tools.get_service_availability({ query: serviceQuery, area, limit: 8 });
    allMatches.push(...(result.matches || []));
    const providers = result.data?.providers || [];
    if (providers.length) {
      lines.push(`Live service availability${area ? ` in ${area}` : ''}:`);
      for (const p of providers) {
        const who = p.providerName ? `${p.providerName} — ` : '';
        const seat = p.seatNumber ? ` (Seat ${p.seatNumber})` : '';
        lines.push(`- ${who}${p.serviceName} at ${p.businessName}${seat}: ${p.status}`);
      }
    } else {
      lines.push(`No live service provider availability records were found${area ? ` in ${area}` : ''}.`);
    }
  }

  if (!wantsTrending && !wantsDeals && !wantsAvailability) {
    const keywords = extractKeywords(q, area);
    const categoryHint = /\bgrocer(?:y|ies)\b/.test(lower)
      ? 'grocer'
      : /\b(haircut|salon)\b/.test(lower)
        ? 'haircut'
        : /\b(sweet|bakery|dessert)\b/.test(lower)
          ? 'sweet'
          : /\bbook(?:s|store)?\b/.test(lower)
            ? 'book'
            : '';

    const productQuery = categoryHint === 'grocer'
      ? keywords.replace(/\bgrocer(?:y|ies)\b/gi, '').trim()
      : keywords;
    toolsUsed.push('search_products');
    const productRes = await tools.search_products({
      query: productQuery,
      category: categoryHint,
      area,
      maxPrice,
      inStockOnly: /\bin stock\b/.test(lower),
      limit: 6,
    });
    allMatches.push(...(productRes.matches || []));
    const products = productRes.data?.products || [];

    if (products.length) {
      const capLabel = maxPrice !== null ? ` under ${formatPrice(maxPrice)}` : '';
      lines.push(`Matching items${area ? ` in ${area}` : ''}${capLabel}:`);
      for (const p of products) {
        lines.push(`- ${p.name} — ${formatPrice(p.price)} (${p.stockQuantity} ${p.quantityUnit}) at ${p.businessName}${p.area ? `, ${p.area}` : ''}`);
      }
    }

    if (!products.length || /\b(shop|store|business|where)\b/.test(lower)) {
      toolsUsed.push('search_businesses');
      const bizRes = await tools.search_businesses({
        query: productQuery,
        category: categoryHint,
        area,
        limit: 5,
      });
      allMatches.push(...(bizRes.matches || []));
      const businesses = bizRes.data?.businesses || [];
      if (businesses.length) {
        lines.push(`Matching shops${area ? ` in ${area}` : ''}:`);
        for (const b of businesses) {
          const range = b.minPrice !== null ? ` · from ${formatPrice(b.minPrice)}` : '';
          lines.push(`- ${b.name} (${b.category}${b.area ? `, ${b.area}` : ''})${range}`);
        }
      }
    }

    if (!lines.length) {
      lines.push(
        `I searched live listings${area ? ` in ${area}` : ''}${maxPrice !== null ? ` under ${formatPrice(maxPrice)}` : ''} and found no matching items or shops. Try broadening your search term, removing the price cap, or asking for trending shops or active deals.`,
      );
    }
  }

  return {
    reply: lines.join('\n'),
    mode,
    fallbackReason,
    toolsUsed: [...new Set(toolsUsed)],
    matches: dedupeMatches(allMatches),
    reminderDraft,
  };
}

function normalizeGeminiHistory(history = []) {
  if (!Array.isArray(history)) return [];
  return history
    .slice(-8)
    .filter((entry) => entry && typeof entry.content === 'string' && entry.content.trim())
    .map((entry) => ({
      role: entry.role === 'assistant' || entry.role === 'model' ? 'model' : 'user',
      parts: [{ text: entry.content.trim().slice(0, 1000) }],
    }));
}

async function runGeminiToolLoop({
  question,
  history,
  apiKey,
  model,
  fetchImpl,
  tools,
}) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const contents = [
    ...normalizeGeminiHistory(history),
    { role: 'user', parts: [{ text: question }] },
  ];

  const toolsUsed = [];
  const collectedMatches = [];
  let reminderDraft = null;
  let finalText = '';

  for (let round = 0; round < 5; round += 1) {
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTION }] },
        contents,
        tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
        toolConfig: { functionCallingConfig: { mode: 'AUTO' } },
      }),
      signal: AbortSignal.timeout(15_000),
    });

    if (!response.ok) {
      throw new Error(`Gemini API returned HTTP ${response.status}`);
    }

    const payload = await response.json();
    const candidateContent = payload?.candidates?.[0]?.content;
    const parts = Array.isArray(candidateContent?.parts) ? candidateContent.parts : [];
    if (!parts.length) {
      throw new Error('Gemini API returned empty content.');
    }

    // Preserve raw model content parts (including any thoughtSignature) for multi-turn tool calls.
    contents.push({
      role: 'model',
      parts,
    });

    const functionCalls = parts.filter((part) => part?.functionCall?.name);
    if (!functionCalls.length) {
      finalText = parts
        .filter((part) => typeof part?.text === 'string')
        .map((part) => part.text)
        .join('\n')
        .trim();
      break;
    }

    const functionResponseParts = [];
    for (const part of functionCalls) {
      const { name, args } = part.functionCall;
      const fn = tools[name];
      if (!fn) {
        functionResponseParts.push({
          functionResponse: {
            name,
            response: { error: `Unknown tool: ${name}` },
          },
        });
        continue;
      }

      toolsUsed.push(name);
      const toolResult = await fn(args && typeof args === 'object' ? args : {});
      if (Array.isArray(toolResult?.matches)) {
        collectedMatches.push(...toolResult.matches);
      }
      if (toolResult?.reminderDraft) {
        reminderDraft = toolResult.reminderDraft;
      }

      functionResponseParts.push({
        functionResponse: {
          name,
          response: toolResult?.data ?? { ok: true },
        },
      });
    }

    contents.push({
      role: 'user',
      parts: functionResponseParts,
    });
  }

  if (!finalText) {
    throw new Error('Gemini API did not produce a final answer within tool-call limit.');
  }

  return {
    reply: finalText,
    mode: 'gemini',
    fallbackReason: null,
    toolsUsed: [...new Set(toolsUsed)],
    matches: dedupeMatches(collectedMatches),
    reminderDraft,
  };
}

export async function runToolCallingAssistant({
  question,
  history = [],
  apiKey = '',
  model = 'gemini-2.5-flash',
  fetchImpl = fetch,
  tools = createAssistantTools(),
}) {
  const cleanQuestion = String(question || '').trim();
  if (apiKey && String(apiKey).trim()) {
    try {
      return await runGeminiToolLoop({
        question: cleanQuestion,
        history,
        apiKey: String(apiKey).trim(),
        model,
        fetchImpl,
        tools,
      });
    } catch (error) {
      console.warn('Gemini assistant failed, falling back to local tools:', error.message);
      return runLocalToolPlan({
        question: cleanQuestion,
        tools,
        mode: 'fallback',
        fallbackReason: 'llm_unavailable',
      });
    }
  }

  return runLocalToolPlan({
    question: cleanQuestion,
    tools,
    mode: 'local_tools',
  });
}

export function deriveConversationTitle(question) {
  const cleaned = String(question ?? '')
    .replace(/\s+/g, ' ')
    .replace(/^[.,;:!?\-\s]+|[.,;:!?\s]+$/g, '')
    .trim();
  if (!cleaned) return 'New chat';
  if (cleaned.length <= 58) return cleaned;
  const sliced = cleaned.slice(0, 58);
  const lastSpace = sliced.lastIndexOf(' ');
  return `${(lastSpace >= 24 ? sliced.slice(0, lastSpace) : sliced).trim()}…`;
}

export async function listAssistantConversations(userId, limit = 50) {
  const safeLimit = Math.max(1, Math.min(100, Math.floor(Number(limit) || 50)));
  const { rows } = await query(
    `SELECT c.id,
            c.title,
            c.created_at,
            c.updated_at,
            COUNT(m.id)::int AS message_count,
            (
              SELECT LEFT(m2.content, 90)
              FROM assistant_messages m2
              WHERE m2.conversation_id = c.id
              ORDER BY m2.created_at DESC
              LIMIT 1
            ) AS last_message
     FROM assistant_conversations c
     LEFT JOIN assistant_messages m ON m.conversation_id = c.id
     WHERE c.user_id = $1
     GROUP BY c.id
     ORDER BY c.updated_at DESC, c.created_at DESC
     LIMIT $2`,
    [userId, safeLimit],
  );
  return rows;
}

export async function createAssistantConversation(userId, title = 'New chat') {
  const safeTitle = String(title || 'New chat').trim().slice(0, 120) || 'New chat';
  const { rows } = await query(
    `INSERT INTO assistant_conversations (user_id, title)
     VALUES ($1, $2)
     RETURNING id, title, created_at, updated_at`,
    [userId, safeTitle],
  );
  return { ...rows[0], message_count: 0, last_message: null };
}

export async function getAssistantConversation(userId, conversationId) {
  const { rows } = await query(
    `SELECT id, title, created_at, updated_at
     FROM assistant_conversations
     WHERE id = $1 AND user_id = $2`,
    [conversationId, userId],
  );
  return rows[0] || null;
}

export async function renameAssistantConversation(userId, conversationId, title) {
  const safeTitle = String(title ?? '').trim().slice(0, 120);
  const { rows } = await query(
    `UPDATE assistant_conversations
     SET title = $3, updated_at = NOW()
     WHERE id = $1 AND user_id = $2
     RETURNING id, title, created_at, updated_at`,
    [conversationId, userId, safeTitle],
  );
  return rows[0] || null;
}

export async function deleteAssistantConversation(userId, conversationId) {
  const result = await query(
    'DELETE FROM assistant_conversations WHERE id = $1 AND user_id = $2 RETURNING id',
    [conversationId, userId],
  );
  return result.rowCount > 0;
}

export async function loadAssistantHistory(userId, limitOrOptions = 40) {
  const options =
    typeof limitOrOptions === 'object' && limitOrOptions !== null
      ? limitOrOptions
      : { limit: limitOrOptions };
  const safeLimit = Math.max(1, Math.min(100, Math.floor(Number(options.limit) || 40)));
  const conversationId = options.conversationId || null;

  if (conversationId) {
    const { rows } = await query(
      `SELECT id, conversation_id, role, content, payload, created_at
       FROM (
         SELECT id, conversation_id, role, content, payload, created_at
         FROM assistant_messages
         WHERE user_id = $1 AND conversation_id = $2
         ORDER BY created_at DESC
         LIMIT $3
       ) recent
       ORDER BY created_at ASC`,
      [userId, conversationId, safeLimit],
    );
    return rows;
  }

  const latest = await query(
    `SELECT id FROM assistant_conversations
     WHERE user_id = $1
     ORDER BY updated_at DESC, created_at DESC
     LIMIT 1`,
    [userId],
  );
  if (latest.rows[0]) {
    return loadAssistantHistory(userId, { conversationId: latest.rows[0].id, limit: safeLimit });
  }

  const { rows } = await query(
    `SELECT id, conversation_id, role, content, payload, created_at
     FROM (
       SELECT id, conversation_id, role, content, payload, created_at
       FROM assistant_messages
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT $2
     ) recent
     ORDER BY created_at ASC`,
    [userId, safeLimit],
  );
  return rows;
}

export async function saveAssistantExchange(userId, question, result, { conversationId = null } = {}) {
  let conversation = null;
  if (conversationId) {
    conversation = await getAssistantConversation(userId, conversationId);
  }
  if (!conversation) {
    conversation = await createAssistantConversation(userId, deriveConversationTitle(question));
  } else if (conversation.title === 'New chat') {
    const renamed = await renameAssistantConversation(
      userId,
      conversation.id,
      deriveConversationTitle(question),
    );
    if (renamed) conversation = renamed;
  }

  const userMsgRes = await query(
    `INSERT INTO assistant_messages (user_id, conversation_id, role, content, payload)
     VALUES ($1, $2, 'user', $3, '{}'::jsonb)
     RETURNING id, conversation_id, role, content, payload, created_at`,
    [userId, conversation.id, question],
  );

  const assistantMsgRes = await query(
    `INSERT INTO assistant_messages (user_id, conversation_id, role, content, payload)
     VALUES ($1, $2, 'assistant', $3, $4::jsonb)
     RETURNING id, conversation_id, role, content, payload, created_at`,
    [
      userId,
      conversation.id,
      result.reply,
      JSON.stringify({
        mode: result.mode,
        fallbackReason: result.fallbackReason || null,
        toolsUsed: result.toolsUsed || [],
        matches: result.matches || [],
        reminderDraft: result.reminderDraft || null,
      }),
    ],
  );

  const touched = await query(
    `UPDATE assistant_conversations
     SET updated_at = NOW()
     WHERE id = $1
     RETURNING id, title, created_at, updated_at`,
    [conversation.id],
  );

  const assistantMessage = assistantMsgRes.rows[0];
  return {
    ...assistantMessage,
    conversation: touched.rows[0] || conversation,
    userMessage: userMsgRes.rows[0],
  };
}

export async function clearAssistantHistory(userId) {
  await query('DELETE FROM assistant_messages WHERE user_id = $1', [userId]);
  const result = await query('DELETE FROM assistant_conversations WHERE user_id = $1', [userId]);
  return result.rowCount;
}
