import { withNotificationTransaction } from '../notifications/notification.service.js';
import { computeNextRunAt, formatFrequencyLabel } from './schedule.js';

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[ch]);
}

export function buildReminderNotificationContent(reminder, { isTest = false, missed = false } = {}) {
  const lines = [];
  const prefix = isTest ? 'Test reminder: ' : '';
  const freqLabel = formatFrequencyLabel(reminder.frequency, reminder.interval_days);
  lines.push(
    `<p><strong>${escapeHtml(prefix + reminder.title)}</strong> (${escapeHtml(freqLabel)} · ${escapeHtml(reminder.kind === 'service' ? 'Service' : 'Good')}).</p>`,
  );

  if (reminder.note) {
    lines.push(`<p>${escapeHtml(reminder.note)}</p>`);
  }

  if (reminder.business_id && reminder.business_name) {
    if (reminder.business_status !== 'active') {
      lines.push(`<p>Note: ${escapeHtml(reminder.business_name)} is currently unavailable.</p>`);
    } else if (reminder.product_id && reminder.product_name) {
      const priceText = reminder.product_price !== null && reminder.product_price !== undefined
        ? `৳${Number(reminder.product_price)}`
        : 'price unavailable';
      const stockText = reminder.product_is_active === false
        ? 'currently inactive'
        : Number(reminder.product_stock) > 0
          ? `${Number(reminder.product_stock)} in stock`
          : 'out of stock';
      const dealNote = Number(reminder.active_deal_count) > 0
        ? ` · ${Number(reminder.active_deal_count)} active deal${Number(reminder.active_deal_count) > 1 ? 's' : ''}`
        : '';
      lines.push(
        `<p><strong>${escapeHtml(reminder.product_name)}</strong> at ${escapeHtml(reminder.business_name)} — ${escapeHtml(priceText)} (${escapeHtml(stockText)}${escapeHtml(dealNote)}).</p>`,
      );
    } else {
      const dealNote = Number(reminder.active_deal_count) > 0
        ? ` · ${Number(reminder.active_deal_count)} active deal${Number(reminder.active_deal_count) > 1 ? 's' : ''} right now`
        : '';
      lines.push(`<p>Shop: <strong>${escapeHtml(reminder.business_name)}</strong>${escapeHtml(dealNote)}.</p>`);
    }
  }

  if (missed) {
    lines.push('<p><em>Sent after a brief delay because the scheduled time passed while the server was offline.</em></p>');
  }

  return {
    title: `${isTest ? 'Test: ' : 'Reminder: '}${reminder.title}`.slice(0, 160),
    message: lines.join(''),
    data: {
      reminderId: reminder.id,
      businessId: reminder.business_id || null,
      businessName: reminder.business_name || null,
      productId: reminder.product_id || null,
      productName: reminder.product_name || null,
      kind: reminder.kind,
      frequency: reminder.frequency,
      isTest,
    },
  };
}

/**
 * Claims one due recurring reminder using FOR UPDATE SKIP LOCKED, creates a real-time
 * notification with live price/stock/deal context, and advances next_run_at past NOW().
 */
export async function processNextDueReminder({ now = new Date() } = {}) {
  return withNotificationTransaction(async (db, writer) => {
    const { rows } = await db.query(
      `SELECT r.*,
              b.name AS business_name,
              b.status AS business_status,
              p.name AS product_name,
              p.price AS product_price,
              p.stock_quantity AS product_stock,
              p.is_active AS product_is_active,
              (
                SELECT COUNT(*)::int
                FROM deals d
                WHERE d.business_id = r.business_id
                  AND d.is_active = TRUE
                  AND (d.expires_at IS NULL OR d.expires_at > NOW())
                  AND (d.product_id IS NULL OR d.product_id = r.product_id)
              ) AS active_deal_count,
              (r.next_run_at < NOW() - INTERVAL '10 minutes') AS missed
       FROM reminders r
       LEFT JOIN businesses b ON b.id = r.business_id
       LEFT JOIN products p ON p.id = r.product_id
       WHERE r.is_active = TRUE AND r.next_run_at <= $1
       ORDER BY r.next_run_at ASC
       LIMIT 1
       FOR UPDATE OF r SKIP LOCKED`,
      [now],
    );

    const reminder = rows[0];
    if (!reminder) return false;

    const payload = buildReminderNotificationContent(reminder, { missed: Boolean(reminder.missed) });
    await writer.createNotification({
      userId: reminder.user_id,
      type: 'reminder',
      title: payload.title,
      message: payload.message,
      data: payload.data,
    });

    const nextRunAt = computeNextRunAt({
      frequency: reminder.frequency,
      intervalDays: reminder.interval_days,
      timeOfDay: reminder.time_of_day,
      timezone: reminder.timezone,
      afterDate: now,
      anchorDate: new Date(reminder.next_run_at),
      endAt: reminder.end_at,
    });

    if (nextRunAt) {
      await db.query(
        `UPDATE reminders
         SET last_sent_at = $2, next_run_at = $3, updated_at = NOW()
         WHERE id = $1`,
        [reminder.id, now, nextRunAt],
      );
    } else {
      await db.query(
        `UPDATE reminders
         SET last_sent_at = $2, is_active = FALSE, updated_at = NOW()
         WHERE id = $1`,
        [reminder.id, now],
      );
    }

    return true;
  });
}

export async function sendReminderTestNotification(reminder) {
  return withNotificationTransaction(async (_db, writer) => {
    const payload = buildReminderNotificationContent(reminder, { isTest: true });
    return writer.createNotification({
      userId: reminder.user_id,
      type: 'reminder',
      title: payload.title,
      message: payload.message,
      data: payload.data,
    });
  });
}

export function startReminderWorker() {
  let stopped = false;
  let timer = null;

  async function run() {
    try {
      while (await processNextDueReminder()) {
        // Drain all currently due reminders.
      }
    } catch (error) {
      console.error('Could not process recurring reminders:', error.message);
    } finally {
      if (!stopped) {
        timer = setTimeout(run, 15_000).unref();
      }
    }
  }

  run();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
