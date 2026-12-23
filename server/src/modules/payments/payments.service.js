import { randomBytes } from 'node:crypto';
import { pool } from '../../config/database.js';
import { recordProductHistory } from '../analytics/history.service.js';
import { withNotificationTransaction } from '../notifications/notification.service.js';
import { calculateTotals, SERVICE_CHARGE_RATE, DELIVERY_FEE } from './constants.js';
import { onlineMode, onlineUnavailable, verifyPayment } from './sslcommerz.js';

function reject(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}

// Read every price from the catalog. Lock in a stable order when placing an order.
async function readCart(db, customerId, { items }, lock = false) {
  const quantities = new Map(items.map(item => [item.productId.toLowerCase(), item.quantity]));
  if (quantities.size !== items.length) reject('Use a single quantity for each product.');
  const { rows } = await db.query(
    `SELECT p.id AS product_id, p.name AS product_name, p.price AS unit_price,
            p.stock_quantity, p.quantity_unit, p.business_id, b.name AS business_name,
            b.owner_id, b.category, u.full_name, u.email
       FROM products p JOIN businesses b ON b.id = p.business_id
       JOIN users u ON u.id = $2 AND u.is_active
      WHERE p.id = ANY($1::uuid[]) AND p.is_active AND p.price > 0 AND p.currency = 'BDT'
        AND b.status = 'active' ORDER BY p.id ${lock ? 'FOR UPDATE OF p' : ''}`,
    [[...quantities.keys()], customerId],
  );
  if (rows.length !== items.length) reject('An item is unavailable. Update your cart.', 409);
  const shop = rows[0];
  if (shop.owner_id === customerId) reject('You cannot buy from your own shop.', 403);
  const lines = rows.map(product => {
    if (product.business_id !== shop.business_id) reject('Check out one shop at a time.');
    const { product_id, product_name, unit_price, quantity_unit, stock_quantity } = product;
    const quantity = quantities.get(product_id);
    if (quantity > stock_quantity) reject(`Only ${stock_quantity} left for ${product_name}. Update your cart.`, 409);
    return { product_id, product_name, unit_price, quantity_unit, quantity };
  });
  return {
    business_id: shop.business_id, business_name: shop.business_name,
    full_name: shop.full_name, email: shop.email, category: shop.category,
    items: lines, fulfillment: 'delivery', ...calculateTotals(lines),
  };
}

export async function quote(customerId, input) {
  const { full_name, email, category, ...cart } = await readCart(pool, customerId, input);
  return { ...cart, rate: SERVICE_CHARGE_RATE, deliveryFee: DELIVERY_FEE,
    onlineMode: onlineMode(), onlineUnavailable: onlineUnavailable(cart.total) };
}

export function createOrder(customerId, input) {
  return withNotificationTransaction(async (db, writer) => {
    const cart = await readCart(db, customerId, input, true);
    const { subtotal, service_charge, delivery_fee, total, business_id, items } = cart;
    const { method, address, city, postcode, phone, demo } = input;
    if (input.expectedTotal && input.expectedTotal !== total) reject('The price changed. Refresh checkout to review the new total.', 409);
    if (method !== 'cod') {
      if (method !== onlineMode()) reject('The payment option changed. Refresh checkout.', 409);
      const reason = onlineUnavailable(total);
      if (reason) reject(reason);
    }

    const status = method === 'demo' ? demo.outcome : 'pending';
    const cancelled = ['failed', 'cancelled'].includes(status);
    const destination = `${address}, ${city} ${postcode}`;
    const { rows: [order] } = await db.query(
      `INSERT INTO orders (customer_id, business_id, subtotal, delivery_fee, total, fulfillment,
          delivery_address, payment_method, payment_status, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [customerId, business_id, subtotal, delivery_fee, total, cart.fulfillment, destination, method,
        status, cancelled ? 'cancelled' : 'pending'],
    );
    await db.query(
      `INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price)
       SELECT $1, product_id, product_name, quantity, unit_price FROM jsonb_to_recordset($2)
         AS line(product_id uuid, product_name text, quantity int, unit_price numeric)`,
      [order.id, JSON.stringify(items)],
    );
    const summary = items.length === 1 ? items[0].product_name :
      `${items[0].product_name.slice(0, 145)} + ${items.length - 1} more`;
    const { rows: [payment] } = await db.query(
      `INSERT INTO transactions (order_id, customer_id, business_id, subtotal, service_charge,
         delivery_fee, total, method, status, gateway_tran_id, product_name, business_name,
         customer_name, delivery_phone, demo_channel)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING *`,
      [order.id, customerId, business_id, subtotal, service_charge, delivery_fee, total, method, status,
        method === 'sslcommerz' ? randomBytes(15).toString('hex') : null, summary,
        cart.business_name, cart.full_name, phone, demo?.channel],
    );
    if (method === 'cod' || status === 'simulated') await confirmOrder(db, writer, payment);
    return { payment, cart };
  });
}

// Validate all lines before changing any stock. A gateway payment may arrive
// after the last unit has sold. Keep that order pending for the shop to resolve.
async function confirmOrder(db, writer, payment) {
  const { rows: items } = await db.query(
    `SELECT i.product_id, i.quantity, i.product_name, p.stock_quantity, p.price, p.is_active,
            o.delivery_address, o.fulfillment, b.owner_id
       FROM order_items i JOIN products p ON p.id = i.product_id
       JOIN orders o ON o.id = i.order_id JOIN businesses b ON b.id = o.business_id
      WHERE o.id = $1 ORDER BY p.id FOR UPDATE OF p`, [payment.order_id],
  );
  const available = items.every(item => item.is_active && item.stock_quantity >= item.quantity);
  if (!available && payment.method !== 'sslcommerz') reject('Insufficient stock.', 409);
  if (available) {
    await db.query(
      `UPDATE products p SET stock_quantity = p.stock_quantity - i.quantity, updated_at = NOW()
       FROM order_items i WHERE i.order_id = $1 AND i.product_id = p.id`, [payment.order_id],
    );
    for (const item of items) {
      await recordProductHistory(db, {
        businessId: payment.business_id, productId: item.product_id, productName: item.product_name ?? payment.product_name,
        oldPrice: item.price, newPrice: item.price, oldStock: item.stock_quantity,
        newStock: item.stock_quantity - item.quantity, changeSource: 'checkout', note: `Order ${payment.order_id}`,
      });
    }
  }
  await db.query(
    'UPDATE orders SET status = $2, payment_status = $3, updated_at = NOW() WHERE id = $1',
    [payment.order_id, available ? 'confirmed' : 'pending', payment.status],
  );

  const { fulfillment, delivery_address, owner_id } = items[0];
  const data = { businessName: payment.business_name, businessId: payment.business_id, orderId: payment.order_id };
  const action = fulfillment === 'pickup' ? 'pickup' : 'delivery';
  const paymentText = { cod: 'due on ' + action, demo: 'simulated (no money transferred)', sslcommerz: 'paid in sandbox' };
  const list = items.map(item => `${item.quantity} × ${item.product_name ?? payment.product_name}`).join(', ');
  const warning = available ? '' : ' Insufficient stock. Please contact the other party.';
  const details = `${list} · ৳${payment.total} ${paymentText[payment.method]}.${warning}`;
  await writer.createNotification({
    userId: payment.customer_id, type: 'payment',
    title: payment.method === 'demo' ? 'Demo order confirmed' : payment.status === 'paid' ? 'Payment received' : 'Order confirmed',
    message: escapeText(details), data: { ...data, paymentId: payment.id },
  });
  await writer.createNotification({
    userId: owner_id, type: 'shop_order', title: payment.method === 'demo' ? 'New demo order' : 'New ' + action + ' order',
    message: escapeText(`${details} ${payment.customer_name} · ${payment.delivery_phone} · ${action === 'pickup' ? 'Shop pickup' : delivery_address}`),
    data,
  });
}

export function completeOrder(ownerId, id) {
  return withNotificationTransaction(async (db, writer) => {
    const { rows: [order] } = await db.query(
      `SELECT o.id, o.status, o.fulfillment, t.customer_id, t.business_name, t.method, t.status AS payment_status
         FROM transactions t JOIN orders o ON o.id=t.order_id JOIN businesses b ON b.id=o.business_id
         JOIN users u ON u.id=b.owner_id AND u.is_active
        WHERE t.id=$1 AND b.owner_id=$2 FOR UPDATE OF t, o`, [id, ownerId],
    );
    if (!order) reject('Order not found.', 404);
    if (order.status !== 'confirmed') reject('Only confirmed orders can be completed.', 409);
    const cash = order.method === 'cod';
    if (cash) await db.query("UPDATE transactions SET status='paid', updated_at=NOW() WHERE id=$1", [id]);
    await db.query("UPDATE orders SET status='delivered', payment_status=$2, updated_at=NOW() WHERE id=$1",
      [order.id, cash ? 'paid' : order.payment_status]);
    const action = order.fulfillment === 'pickup' ? 'picked up' : 'delivered';
    await writer.createNotification({
      userId: order.customer_id, type: 'payment', title: 'Order ' + action,
      message: 'Your order was ' + action + '.' + (cash ? ' Cash payment received.' : ''),
      data: { paymentId: id, businessName: order.business_name, orderId: order.id },
    });
  });
}

function escapeText(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

export async function acceptPayment(tranId, valId) {
  const { rows: [payment] } = await pool.query(
    "SELECT * FROM transactions WHERE gateway_tran_id = $1 AND method = 'sslcommerz'", [tranId],
  );
  if (!payment) return null;
  if (payment.status === 'paid') return payment.gateway_val_id === valId ? payment : null;
  // No database locks are held while we call the gateway.
  if (!await verifyPayment(payment, valId)) return null;
  return withNotificationTransaction(async (db, writer) => {
    // If the browser and IPN arrive together, only one UPDATE returns a row.
    const { rows: [paid] } = await db.query(
      `UPDATE transactions SET status = 'paid', gateway_val_id = $2, updated_at = NOW()
       WHERE id = $1 AND status <> 'paid' RETURNING *`, [payment.id, valId],
    );
    if (paid) await confirmOrder(db, writer, paid);
    return paid ?? { ...payment, status: 'paid' };
  });
}

export function closeAttempt(tranId, status) {
  return withNotificationTransaction(async db => {
    const { rows: [payment] } = await db.query(
      `UPDATE transactions SET status = $2, updated_at = NOW()
       WHERE gateway_tran_id = $1 AND method = 'sslcommerz' AND status = 'pending'
       RETURNING id, order_id, status`, [tranId, status],
    );
    if (!payment) {
      const { rows } = await db.query('SELECT id, status FROM transactions WHERE gateway_tran_id = $1', [tranId]);
      return rows[0];
    }
    await db.query(
      "UPDATE orders SET status = 'cancelled', payment_status = $2, updated_at = NOW() WHERE id = $1",
      [payment.order_id, status],
    );
    return payment;
  });
}
