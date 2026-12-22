import { query } from '../../config/database.js';

export function classifyProductChange({
  oldPrice = null,
  newPrice = null,
  oldStock = null,
  newStock = null,
  isCreate = false,
} = {}) {
  if (isCreate) return 'created';
  const prevP = oldPrice === null || oldPrice === undefined ? null : Number(oldPrice);
  const nextP = newPrice === null || newPrice === undefined ? null : Number(newPrice);
  const prevS = oldStock === null || oldStock === undefined ? null : Number(oldStock);
  const nextS = newStock === null || newStock === undefined ? null : Number(newStock);

  const priceChanged = prevP !== null && nextP !== null && Math.abs(prevP - nextP) >= 0.005;
  const stockChanged = prevS !== null && nextS !== null && prevS !== nextS;

  if (priceChanged && stockChanged) return 'price_and_stock';
  if (priceChanged) return 'price_change';
  if (stockChanged) return 'stock_change';
  return null;
}

export async function recordProductHistory(
  db,
  {
    businessId,
    productId = null,
    productName,
    changedBy = null,
    oldPrice = null,
    newPrice = null,
    oldStock = null,
    newStock = null,
    isCreate = false,
    changeSource = 'owner_edit',
    note = '',
  },
) {
  const changeType = classifyProductChange({ oldPrice, newPrice, oldStock, newStock, isCreate });
  if (!changeType) return null;

  const prevS = oldStock === null || oldStock === undefined ? null : Number(oldStock);
  const nextS = newStock === null || newStock === undefined ? null : Number(newStock);
  const stockDelta =
    isCreate && nextS !== null
      ? nextS
      : prevS !== null && nextS !== null
        ? nextS - prevS
        : null;

  const runner = typeof db === 'function' ? db : db.query.bind(db);
  const result = await runner(
    `INSERT INTO product_history (
       business_id, product_id, product_name, changed_by, change_type, change_source,
       old_price, new_price, old_stock, new_stock, stock_delta, note
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     RETURNING id, change_type, stock_delta, created_at`,
    [
      businessId,
      productId || null,
      String(productName || 'Unnamed item').slice(0, 160),
      changedBy || null,
      changeType,
      String(changeSource || 'owner_edit').slice(0, 48),
      oldPrice === null || oldPrice === undefined ? null : Number(oldPrice),
      newPrice === null || newPrice === undefined ? null : Number(newPrice),
      prevS,
      nextS,
      stockDelta,
      String(note || '').slice(0, 500),
    ],
  );
  return result?.rows?.[0] || null;
}

export async function recordUserActivity(
  db,
  {
    businessId = null,
    userId = null,
    sessionId = null,
    productId = null,
    activityType,
    entityType = null,
    entityId = null,
    summary = '',
    metadata = {},
  },
) {
  const runner = typeof db === 'function' ? db : db.query.bind(db);
  await runner(
    `INSERT INTO user_activities (
       business_id, user_id, session_id, product_id,
       activity_type, entity_type, entity_id, summary, metadata
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)`,
    [
      businessId || null,
      userId || null,
      sessionId ? String(sessionId).slice(0, 120) : null,
      productId || null,
      String(activityType || 'activity').slice(0, 64),
      entityType ? String(entityType).slice(0, 32) : null,
      entityId || null,
      String(summary || '').slice(0, 240),
      JSON.stringify(metadata && typeof metadata === 'object' ? metadata : {}),
    ],
  );
}

export async function logUserActivitySafe(payload) {
  try {
    await recordUserActivity(query, payload);
  } catch (error) {
    console.warn('Could not log user activity:', error.message);
  }
}

export function buildProductChangeSummary(productName, changeType, { oldPrice, newPrice, oldStock, newStock }) {
  if (changeType === 'created') {
    return `Added ${productName} at ৳${Number(newPrice)} (stock: ${Number(newStock)})`;
  }
  const parts = [];
  if (changeType === 'price_change' || changeType === 'price_and_stock') {
    parts.push(`price ৳${Number(oldPrice)} → ৳${Number(newPrice)}`);
  }
  if (changeType === 'stock_change' || changeType === 'price_and_stock') {
    parts.push(`stock ${Number(oldStock)} → ${Number(newStock)}`);
  }
  return `Updated ${productName}: ${parts.join(', ')}`;
}
