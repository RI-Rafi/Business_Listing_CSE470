import { query } from '../../config/database.js';

export function sanitizeRichText(value) {
  let text = String(value ?? '').slice(0, 20_000);
  text = text.replace(/<\s*(script|style)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
  text = text.replace(/<[^>]*>/g, (tag) => {
    const match = tag.match(/^<\s*(\/?)\s*(b|strong|i|em|u|br|p|ul|ol|li|a)\b([^>]*)>$/i);
    if (!match) return '';
    const closing = match[1];
    const name = match[2].toLowerCase();
    if (closing) return `</${name}>`;
    if (name === 'br') return '<br>';
    if (name === 'a') {
      const href = match[3].match(/href\s*=\s*["']([^"']+)["']/i)?.[1] || '';
      if (/^(https?:\/\/|mailto:)/i.test(href)) return `<a href="${href.replace(/"/g, '&quot;')}" target="_blank" rel="noopener noreferrer">`;
      return '<span>';
    }
    return `<${name}>`;
  });
  text = text.replace(/<span>([\s\S]*?)<\/span>/g, '$1');
  return text.replace(/<a\b[^>]*>/gi, (tag) => tag.replace(/<a href="([^"]+)"/i, '<a href="$1"'));
}

export async function cleanupOldNotifications() {
  await query('SELECT delete_old_notifications()');
}

export async function createNotification({ userId, type = 'test', title, message, data = {}, expiresAt = null }) {
  const result = await query(
    `INSERT INTO notifications (user_id, type, title, message, data, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING *`,
    [userId, type, String(title).slice(0, 160), sanitizeRichText(message), JSON.stringify(data), expiresAt],
  );
  return result.rows[0];
}

const responseHandlers = new Map();

export function registerNotificationResponseHandler(type, handler) {
  responseHandlers.set(type, handler);
}

export async function handleNotificationResponse(notification, decision) {
  const handler = responseHandlers.get(notification.type);
  if (handler) return handler(notification, decision);
  return { handled: true };
}
