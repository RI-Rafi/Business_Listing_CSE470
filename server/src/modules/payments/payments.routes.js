import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../config/database.js';
import { env } from '../../config/env.js';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { acceptPayment, closeAttempt, completeOrder, createOrder, quote } from './payments.service.js';
import { startPayment } from './sslcommerz.js';

const router = Router();
const quantity = z.number().int().positive().max(2147483647);
const item = z.object({ productId: z.guid(), quantity });
const fulfillment = z.literal('delivery').optional();
const cart = z.object({
  items: z.array(item).min(1).max(100),
  fulfillment,
});
const checkout = cart.extend({
  method: z.enum(['cod', 'sslcommerz', 'demo']),
  phone: z.string().trim().max(20).regex(/^\+?\d(?:[ -]?\d){6,14}$/),
  address: z.string().trim().min(3).max(100),
  city: z.string().trim().min(2).max(50),
  postcode: z.string().trim().regex(/^\d{4}$/),
  expectedTotal: z.string().optional(),
  demo: z.object({
    channel: z.enum(['bKash', 'Nagad', 'Visa', 'Mastercard']),
    outcome: z.enum(['simulated', 'failed', 'cancelled']),
  }).optional(),
}).refine(input => (input.method === 'demo') === Boolean(input.demo));

// Accept the original one-product checkout request as a one-line cart.
const asCart = schema => z.preprocess(input => input?.productId && !input.items
  ? { ...input, items: [{ productId: input.productId, quantity: input.quantity }] } : input, schema);
const preview = z.object({ query: item.extend({ quantity: z.coerce.number().pipe(quantity), fulfillment }) });
router.get('/quote', requireAuth, validate(preview), async (req, res) => {
  res.json(await quote(req.user.sub, { items: [req.validated.query] }));
});
router.post('/quote', requireAuth, validate(z.object({ body: cart })), async (req, res) => {
  res.json(await quote(req.user.sub, req.validated.body));
});

router.post('/checkout', requireAuth, validate(z.object({ body: asCart(checkout) })), async (req, res) => {
  const input = req.validated.body;
  const { payment, cart } = await createOrder(req.user.sub, input);
  if (payment.method !== 'sslcommerz') return res.status(201).json({ id: payment.id, status: payment.status });

  try {
    const gatewayUrl = await startPayment(payment, cart, input);
    res.status(201).json({ id: payment.id, gatewayUrl });
  } catch {
    await closeAttempt(payment.gateway_tran_id, 'failed');
    res.status(502).json({ message: 'Could not open SSLCommerz. Try again or choose cash.' });
  }
});

function redirect(res, payment) {
  const page = payment?.status === 'paid' ? 'success' : payment?.status === 'cancelled' ? 'cancelled' : 'failed';
  const url = new URL('/payment/' + page, env.CLIENT_URL);
  if (payment) url.searchParams.set('id', payment.id);
  res.redirect(303, url.toString());
}

// Callbacks come from the gateway without a user session. Only the validation
// API can approve a payment, including when IPN arrives before the browser.
const transactionId = z.string().regex(/^[a-f0-9]{30}$/);
const success = z.object({ tran_id: transactionId, val_id: z.string().trim().min(1).max(50) });
router.post(['/success', '/ipn'], async (req, res) => {
  const ipn = req.path === '/ipn';
  const parsed = success.safeParse(req.body);
  try {
    const payment = parsed.success && await acceptPayment(parsed.data.tran_id, parsed.data.val_id);
    if (ipn) return res.sendStatus(payment ? 200 : 400);
    redirect(res, payment);
  } catch {
    // Leave the attempt pending so a later notification can verify it.
    console.error('Payment verification could not be completed.');
    if (ipn) return res.sendStatus(503);
    redirect(res);
  }
});

router.post(['/fail', '/cancel'], async (req, res) => {
  const id = transactionId.safeParse(req.body?.tran_id);
  const status = req.path === '/cancel' ? 'cancelled' : 'failed';
  redirect(res, id.success && await closeAttempt(id.data, status));
});


const historyFields = `t.id, t.order_id, t.product_name, t.business_name, t.business_id, t.created_at,
                       t.subtotal, t.service_charge, t.delivery_fee, t.total, t.currency,
                       t.method, t.demo_channel, t.status, o.fulfillment, o.status AS order_status`;
const lineItems = `(SELECT json_agg(json_build_object(
                     'product_id', i.product_id, 'product_name', COALESCE(i.product_name, t.product_name),
                     'quantity', i.quantity, 'unit_price', i.unit_price) ORDER BY i.product_id)
                     FROM order_items i WHERE i.order_id = o.id) AS items`;

router.get('/mine', requireAuth, async (req, res) => {
  const { rows } = await query(
    `SELECT ${historyFields}, ${lineItems} FROM transactions t JOIN orders o ON o.id = t.order_id
     WHERE t.customer_id = $1 ORDER BY t.created_at DESC`, [req.user.sub],
  );
  res.set('Cache-Control', 'private, no-store').json({ data: rows });
});

// Include shops without orders so the profile filter and shop heading still work.
const businessQuery = z.object({ query: z.object({ businessId: z.guid().optional() }) });
router.get('/business', requireAuth, validate(businessQuery), async (req, res) => {
  const { businessId } = req.validated.query;
  const { rows: businesses } = await query(
    `SELECT b.id, b.name FROM businesses b JOIN users u ON u.id=b.owner_id AND u.is_active
      WHERE b.owner_id=$1 AND ($2::uuid IS NULL OR b.id=$2)
      ORDER BY b.name, b.id`, [req.user.sub, businessId],
  );
  if (businessId && !businesses.length) return res.status(404).json({ message: 'Business not found.' });
  const { rows } = await query(
    `SELECT ${historyFields}, ${lineItems}, t.customer_name, t.delivery_phone, o.delivery_address
       FROM transactions t JOIN orders o ON o.id=t.order_id JOIN businesses b ON b.id=o.business_id
       JOIN users u ON u.id=b.owner_id AND u.is_active
      WHERE b.owner_id=$1 AND ($2::uuid IS NULL OR b.id=$2)
        AND (o.status IN ('confirmed','delivered') OR t.status='paid')
      ORDER BY t.created_at DESC`, [req.user.sub, businessId],
  );
  res.set('Cache-Control', 'private, no-store').json({ data: rows, businesses });
});

const paymentId = z.object({ params: z.object({ id: z.guid() }) });
router.patch('/:id/delivered', requireAuth, validate(paymentId), async (req, res) => {
  await completeOrder(req.user.sub, req.params.id);
  res.json({ status: 'delivered' });
});

router.get('/:id/invoice', requireAuth, validate(paymentId), async (req, res) => {
  const { rows } = await query(
    `SELECT ${historyFields}, ${lineItems}, t.customer_name, t.delivery_phone, o.delivery_address
       FROM transactions t JOIN orders o ON o.id = t.order_id
      WHERE t.id = $1 AND t.customer_id = $2`, [req.params.id, req.user.sub],
  );
  if (!rows[0]) return res.status(404).json({ message: 'Invoice not found.' });
  res.set('Cache-Control', 'private, no-store').json(rows[0]);
});

export async function adminTransactions(req, res) {
  const admin = await query("SELECT 1 FROM users WHERE id = $1 AND role = 'admin' AND is_active", [req.user.sub]);
  if (!admin.rowCount) return res.status(403).json({ message: 'Administrator access required.' });
  const { rows } = await query(
    `SELECT ${historyFields}, t.customer_name, t.gateway_tran_id
       FROM transactions t JOIN orders o ON o.id = t.order_id ORDER BY t.created_at DESC`,
  );
  res.set('Cache-Control', 'private, no-store').json({ data: rows });
}

export default router;
