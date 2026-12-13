import sanitizeHtml from 'sanitize-html';
import { pool, query } from '../../config/database.js';
import { inboxChanged } from './notification.events.js';

export function sanitizeRichText(value) {
  return sanitizeHtml(String(value ?? '').slice(0, 20_000), {
    allowedTags: ['b', 'strong', 'i', 'em', 'u', 'br', 'p', 'ul', 'ol', 'li', 'a'],
    allowedAttributes: { a: ['href', 'target', 'rel'] },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowProtocolRelative: false,
    transformTags: { a: sanitizeHtml.simpleTransform('a', { target: '_blank', rel: 'noopener noreferrer' }) },
  });
}

let nextCleanup = 0;
export async function cleanupOldNotifications() {
  if (Date.now() < nextCleanup) return;
  nextCleanup = Date.now() + 60 * 60 * 1000;
  try {
    await query('SELECT delete_old_notifications()');
  } catch (error) {
    nextCleanup = 0;
    throw error;
  }
}

function notificationWriter(db, changed) {
  async function createNotification({ userId, type = 'test', title, message, data = {}, expiresAt = null }) {
    const result = await db.query(
      `INSERT INTO notifications (user_id, type, title, message, data, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [userId, type, String(title).slice(0, 160), sanitizeRichText(message), JSON.stringify(data), expiresAt],
    );
    changed(userId);
    return result.rows[0];
  }

  async function notifySubscribers({ businessId, type, title, message, data = {} }) {
    const result = await db.query(
      `INSERT INTO notifications (user_id, type, title, message, data)
       SELECT customer_id, $2, $3, $4, $5::jsonb FROM business_subscriptions
       WHERE business_id=$1 AND notifications_enabled
       RETURNING user_id`,
      [businessId, type, title.slice(0, 160), sanitizeRichText(message), JSON.stringify({ ...data, businessId })],
    );
    for (const row of result.rows) changed(row.user_id);
    return result.rowCount;
  }
  return { createNotification, notifySubscribers };
}

// Both methods accept rich text in message and optional data.actions (['accept', 'decline']).
export const { createNotification, notifySubscribers } = notificationWriter(pool, inboxChanged);

// Deliver one update per recipient only after all associated changes commit.
export async function withNotificationTransaction(work) {
  const client = await pool.connect();
  const recipients = new Set();
  const changed = (id) => recipients.add(id);
  try {
    await client.query('BEGIN');
    const result = await work(client, { ...notificationWriter(client, changed), changed });
    await client.query('COMMIT');
    recipients.forEach(inboxChanged);
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

const responseHandlers = new Map();

export function registerNotificationResponseHandler(type, handler) {
  responseHandlers.set(type, handler);
}

export async function handleNotificationResponse(notification, decision, client, writer) {
  await responseHandlers.get(notification.type)?.(notification, decision, client, writer);
}
