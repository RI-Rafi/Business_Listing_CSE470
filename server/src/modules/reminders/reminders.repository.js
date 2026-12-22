import { query } from '../../config/database.js';

const REMINDER_SELECT = `
  SELECT r.id,
         r.user_id,
         r.business_id,
         r.product_id,
         r.kind,
         r.title,
         r.note,
         r.frequency,
         r.interval_days,
         r.time_of_day::text AS time_of_day,
         r.timezone,
         r.next_run_at,
         r.last_sent_at,
         r.end_at,
         r.is_active,
         r.created_at,
         r.updated_at,
         b.name AS business_name,
         b.category AS business_category,
         b.city AS business_city,
         b.area AS business_area,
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
         ) AS active_deal_count
  FROM reminders r
  LEFT JOIN businesses b ON b.id = r.business_id
  LEFT JOIN products p ON p.id = r.product_id
`;

export async function verifyBusinessAndProduct({ businessId = null, productId = null }) {
  let resolvedBusinessId = businessId || null;

  if (productId) {
    const productRes = await query(
      `SELECT p.id, p.business_id, p.name
       FROM products p
       JOIN businesses b ON b.id = p.business_id
       WHERE p.id = $1 AND p.is_active = TRUE AND b.status = 'active'`,
      [productId],
    );
    if (!productRes.rowCount) {
      return { error: { status: 404, message: 'Selected item not found.' } };
    }
    const product = productRes.rows[0];
    if (resolvedBusinessId && resolvedBusinessId !== product.business_id) {
      return { error: { status: 400, message: 'Selected item does not belong to that business.' } };
    }
    resolvedBusinessId = product.business_id;
  } else if (resolvedBusinessId) {
    const bizRes = await query(
      `SELECT id FROM businesses WHERE id = $1 AND status = 'active'`,
      [resolvedBusinessId],
    );
    if (!bizRes.rowCount) {
      return { error: { status: 404, message: 'Selected business not found.' } };
    }
  }

  return { businessId: resolvedBusinessId, productId: productId || null };
}

export async function insertReminder({
  userId,
  businessId,
  productId,
  kind,
  title,
  note,
  frequency,
  intervalDays,
  timeOfDay,
  timezone,
  nextRunAt,
  endAt,
}) {
  const inserted = await query(
    `INSERT INTO reminders (
       user_id, business_id, product_id, kind, title, note,
       frequency, interval_days, time_of_day, timezone, next_run_at, end_at, is_active
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::time, $10, $11, $12, TRUE)
     RETURNING id`,
    [
      userId,
      businessId || null,
      productId || null,
      kind,
      title,
      note,
      frequency,
      frequency === 'custom_days' ? intervalDays : null,
      timeOfDay,
      timezone,
      nextRunAt,
      endAt || null,
    ],
  );
  return getReminderByIdForUser(inserted.rows[0].id, userId);
}

export async function listRemindersByUser(userId) {
  const result = await query(
    `${REMINDER_SELECT}
     WHERE r.user_id = $1
     ORDER BY r.is_active DESC, r.next_run_at ASC, r.created_at DESC`,
    [userId],
  );
  return result.rows;
}

export async function getReminderByIdForUser(reminderId, userId) {
  const result = await query(
    `${REMINDER_SELECT}
     WHERE r.id = $1 AND r.user_id = $2`,
    [reminderId, userId],
  );
  return result.rows[0] || null;
}

export async function updateReminderRow(reminderId, userId, patch) {
  const result = await query(
    `UPDATE reminders
     SET title = $3,
         note = $4,
         kind = $5,
         frequency = $6,
         interval_days = $7,
         time_of_day = $8::time,
         timezone = $9,
         next_run_at = $10,
         end_at = $11,
         is_active = $12,
         updated_at = NOW()
     WHERE id = $1 AND user_id = $2
     RETURNING id`,
    [
      reminderId,
      userId,
      patch.title,
      patch.note,
      patch.kind,
      patch.frequency,
      patch.frequency === 'custom_days' ? patch.intervalDays : null,
      patch.timeOfDay,
      patch.timezone,
      patch.nextRunAt,
      patch.endAt,
      patch.isActive,
    ],
  );
  if (!result.rowCount) return null;
  return getReminderByIdForUser(reminderId, userId);
}

export async function deleteReminderRow(reminderId, userId) {
  const result = await query(
    'DELETE FROM reminders WHERE id = $1 AND user_id = $2 RETURNING id',
    [reminderId, userId],
  );
  return result.rowCount > 0;
}

export async function listReminderCatalogOptions() {
  const [businessesRes, productsRes] = await Promise.all([
    query(
      `SELECT id, name, category, city, area
       FROM businesses
       WHERE status = 'active'
       ORDER BY name ASC
       LIMIT 200`,
    ),
    query(
      `SELECT p.id, p.business_id, p.name, p.price, p.stock_quantity, p.quantity_unit
       FROM products p
       JOIN businesses b ON b.id = p.business_id
       WHERE b.status = 'active' AND p.is_active = TRUE
       ORDER BY p.name ASC
       LIMIT 500`,
    ),
  ]);

  return {
    businesses: businessesRes.rows,
    products: productsRes.rows,
  };
}
