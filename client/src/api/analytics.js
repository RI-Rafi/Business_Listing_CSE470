import { API_URL } from './http.js';

const SESSION_STORAGE_KEY = 'local-listing-analytics-session';
const recentEvents = new Map();

export function getAnalyticsSessionId() {
  try {
    let sessionId = localStorage.getItem(SESSION_STORAGE_KEY);
    if (!sessionId) {
      sessionId =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `sess-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem(SESSION_STORAGE_KEY, sessionId);
    }
    return sessionId;
  } catch {
    return 'anonymous-session';
  }
}

export function isSafeHttpUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return false;
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function shouldSkipRecent(key, dedupeMs) {
  if (!dedupeMs) return false;
  const now = Date.now();
  const last = recentEvents.get(key);
  if (last && now - last < dedupeMs) return true;
  recentEvents.set(key, now);
  return false;
}

async function sendEventsPayload(payload, { keepalive = false } = {}) {
  try {
    const token = localStorage.getItem('local-listing-token');
    await fetch(`${API_URL}/analytics/events`, {
      method: 'POST',
      keepalive,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(payload),
    });
  } catch {
    // Analytics tracking must never disrupt browsing flows.
  }
}

export function trackShopEvent(
  businessId,
  eventType,
  source = 'businesses_page',
  metadata = {},
  { dedupeMs = 0, keepalive = false } = {},
) {
  if (!businessId) return;
  const key = `${eventType}:${businessId}:${source}:${metadata.action || metadata.kind || ''}`;
  if (shouldSkipRecent(key, dedupeMs)) return;

  return sendEventsPayload(
    {
      businessId,
      eventType,
      source,
      sessionId: getAnalyticsSessionId(),
      metadata,
    },
    { keepalive },
  );
}

export function trackBusinessImpressions(businessIds, source = 'businesses_page') {
  if (!Array.isArray(businessIds) || !businessIds.length) return;
  const sessionId = getAnalyticsSessionId();
  const events = [];

  for (const businessId of businessIds) {
    if (!businessId) continue;
    const key = `impression:${businessId}:${source}`;
    if (shouldSkipRecent(key, 15_000)) continue;
    events.push({
      businessId,
      eventType: 'impression',
      source,
      sessionId,
      metadata: {},
    });
  }

  if (!events.length) return;
  return sendEventsPayload({ events: events.slice(0, 100) });
}

export function trackShopClick(businessId, source = 'businesses_page') {
  return trackShopEvent(businessId, 'business_click', source, {}, { dedupeMs: 1000, keepalive: true });
}

export function trackShopVisit(businessId, source = 'direct') {
  return trackShopEvent(businessId, 'shop_visit', source, {}, { dedupeMs: 3000 });
}

export function trackWebsiteView(businessId, source = 'shop_detail', kind = 'virtual_shop_page') {
  const isExternal = kind === 'external_website';
  return trackShopEvent(
    businessId,
    'website_view',
    source,
    { kind },
    { dedupeMs: isExternal ? 1000 : 12_000, keepalive: isExternal },
  );
}

export function trackShopInteraction(businessId, action, metadata = {}, source = 'shop_detail') {
  return trackShopEvent(
    businessId,
    'interaction',
    source,
    { action, ...metadata },
    { dedupeMs: action === 'inventory_search' ? 2500 : 600 },
  );
}
