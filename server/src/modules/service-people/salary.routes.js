import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../config/database.js';
import { env } from '../../config/env.js';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { contactFields, demoPayment } from '../payments/payment-fields.js';
import { startSalaryPayment } from '../payments/sslcommerz.js';
import { createSalaryDemo, createSalaryPayment, finishSandbox, paymentHistory } from './salary.js';

const router = Router();
router.get('/mine', requireAuth, async (req, res) => {
  const data = await paymentHistory(req.user.sub, false);
  res.set('Cache-Control', 'private, no-store').json({ data });
});

const target = z.object({
  businessId: z.guid(), workerId: z.guid(),
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
});
const salary = target.extend({
  expectedAmount: z.int().positive(), expectedEarned: z.int().positive(),
});
const checkout = z.discriminatedUnion('method', [
  salary.extend({ method: z.literal('cash'), confirmed: z.literal(true) }),
  salary.extend({ method: z.literal('demo'), demo: demoPayment }),
  salary.extend({ method: z.literal('sslcommerz'), billing: z.object(contactFields) }),
]);

const example = target.extend({
  amount: z.int().positive().max(50_000_000), // poisha
  demo: demoPayment.extend({ channel: demoPayment.shape.channel.or(z.literal('Cash salary')) }),
});
router.post('/demo', requireAuth, validate(z.object({ body: example })), async (req, res) => {
  const { id, status } = await createSalaryDemo(req.user.sub, req.validated.body);
  res.status(201).json({ id, status });
});

router.post('/', requireAuth, validate(z.object({ body: checkout })), async (req, res) => {
  const input = req.validated.body;
  const { payment, shop } = await createSalaryPayment(req.user.sub, input);
  const { id, status } = payment;
  if (payment.method !== 'sslcommerz') return res.status(201).json({ id, status });
  try {
    const gatewayUrl = await startSalaryPayment(payment, shop, input.billing);
    res.status(201).json({ id, gatewayUrl });
  } catch {
    await finishSandbox(payment.gateway_tran_id, 'failed');
    res.status(502).json({ message: 'Could not open SSLCommerz. Please try again.' });
  }
});

// The owner may have closed the gateway tab before the redirect.
router.post('/:id/cancel', requireAuth, validate(z.object({ params: z.object({ id: z.guid() }) })), async (req, res) => {
  const result = await query(
    `UPDATE salary_payments p SET status='cancelled', updated_at=statement_timestamp()
     FROM businesses b WHERE p.id=$1 AND b.id=p.business_id AND b.owner_id=$2
       AND p.status='pending' AND p.method='sslcommerz'`, [req.params.id, req.user.sub],
  );
  if (!result.rowCount) return res.status(409).json({ message: 'No pending payment. Refresh employee records.' });
  res.json({ status: 'cancelled' });
});

router.post(['/success', '/ipn', '/fail', '/cancel'], async (req, res) => {
  const ipn = req.path === '/ipn';
  const status = req.path === '/fail' ? 'failed' : req.path === '/cancel' ? 'cancelled' : 'simulated';
  const tran = z.string().regex(/^[a-f0-9]{30}$/).safeParse(req.body?.tran_id);
  const val = z.string().trim().min(1).max(50).safeParse(req.body?.val_id);
  let payment;
  try {
    if (tran.success) payment = await finishSandbox(tran.data, status, status === 'simulated' ? val.data : undefined);
  } catch {
    if (ipn) return res.sendStatus(503);
  }
  if (ipn) return res.sendStatus(payment?.status === 'simulated' && payment.gateway_val_id === val.data ? 200 : 400);
  const url = new URL('/listings', env.CLIENT_URL);
  if (payment) {
    url.pathname = '/businesses/' + payment.business_id + '/employees';
    url.search = new URLSearchParams({ person: payment.worker_id, month: payment.work_month });
    url.hash = 'salary';
  }
  res.redirect(303, url.toString());
});

export default router;
