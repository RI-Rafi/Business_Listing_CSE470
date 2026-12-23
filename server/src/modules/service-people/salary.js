import { randomBytes } from 'node:crypto';
import { pool } from '../../config/database.js';
import { withNotificationTransaction } from '../notifications/notification.service.js';
import { onlineMode, onlineUnavailable, verifyPayment } from '../payments/sslcommerz.js';
import { localDate, workReport } from './work-report.js';

const poisha = amount => Math.round(Number(amount) * 100);
const taka = amount => (amount / 100).toFixed(2);

function reject(message, status = 409) {
  throw Object.assign(new Error(message), { status });
}

// Only cash settles real wages. Track successful tests separately so the
// owner can try checkout once, then still record the actual cash payment.
export function salaryBalance(completedPay, attempts) {
  let paid = 0, tested = 0;
  for (const row of attempts) {
    if (row.custom_demo) continue;
    if (row.status === 'paid') paid += poisha(row.total);
    if (row.status === 'simulated') tested = Math.max(tested, poisha(row.earned));
  }
  const due = Math.max(0, completedPay - paid);
  const onlineDue = Math.max(0, completedPay - Math.max(paid, tested));
  return {
    paid, due, onlineDue, onlineMode: onlineMode(),
    onlineUnavailable: onlineDue ? onlineUnavailable(taka(onlineDue)) : 'Simulation complete for these hours.',
  };
}

export async function paymentHistory(id, owner) {
  const scope = owner ? 'business_id=$1' : "worker_id=$1 AND status IN ('paid','simulated')";
  const payments = `SELECT id, business_id, worker_id, work_month, total, method, demo_channel, status, updated_at, false AS custom_demo
            ${owner ? ', earned' : ''}
     FROM salary_payments WHERE ${scope}
     UNION ALL
     SELECT id, business_id, worker_id, work_month, total, 'demo', demo_channel, status, created_at, true
            ${owner ? ', NULL' : ''}
     FROM salary_demos WHERE ${scope}`;
  // Receipts follow the worker's account even if the business later frees their seat.
  const history = owner ? payments :
    `SELECT p.*, b.name AS business, u.full_name AS name
       FROM (${payments}) p JOIN businesses b ON b.id=p.business_id
       JOIN users u ON u.id=p.worker_id AND u.is_active`;
  const { rows } = await pool.query(history + ' ORDER BY updated_at DESC, id DESC', [id]);
  return rows;
}

async function notify(writer, payment, businessName) {
  const cash = payment.status === 'paid';
  await writer.createNotification({
    userId: payment.worker_id, type: 'salary_payment',
    title: cash ? 'Cash salary recorded' : 'Salary payment simulated',
    message: `${payment.work_month} · ৳${payment.total}. ` + (cash
      ? 'Your employer recorded a cash payment. Contact the owner if you have not received it.'
      : payment.custom_demo ? 'The owner entered a demo amount. No wages changed or money moved.'
        : 'This was a test. No money was transferred.'),
    data: { businessName, businessId: payment.business_id, month: payment.work_month },
  });
}

// Only the local simulator accepts an amount entered by the owner.
export function createSalaryDemo(ownerId, { businessId, workerId, month, amount, demo }) {
  if (onlineMode() !== 'demo') reject('Custom amounts are only available in local demo mode.', 403);
  if (month > localDate(new Date()).slice(0, 7)) reject('Choose the current month or an earlier one.', 400);
  return withNotificationTransaction(async (db, writer) => {
    const { rows: [shop] } = await db.query(
      `SELECT b.name FROM businesses b JOIN users u ON u.id=b.owner_id
       JOIN business_service_people sp ON sp.business_id=b.id
       WHERE b.id=$1 AND b.owner_id=$2 AND u.is_active AND sp.user_id=$3 AND sp.accepted_at IS NOT NULL`,
      [businessId, ownerId, workerId],
    );
    if (!shop) reject('Accepted employee not found.', 404);
    const { rows: [payment] } = await db.query(
      `INSERT INTO salary_demos (business_id, owner_id, worker_id, work_month, total, demo_channel, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *, true AS custom_demo`,
      [businessId, ownerId, workerId, month, taka(amount), demo.channel, demo.outcome],
    );
    if (payment.status === 'simulated') await notify(writer, payment, shop.name);
    return payment;
  });
}

export function createSalaryPayment(ownerId, input) {
  const { businessId, workerId, month, method, demo } = input;
  return withNotificationTransaction(async (db, writer) => {
    // Serialize checkouts for this shop, including former workers without a seat.
    const { rows: [shop] } = await db.query(
      `SELECT b.name, u.full_name, u.email FROM businesses b JOIN users u ON u.id=b.owner_id
       WHERE b.id=$1 AND b.owner_id=$2 AND u.is_active FOR UPDATE OF b`, [businessId, ownerId],
    );
    if (!shop) reject('Business not found.', 404);
    const key = [businessId, workerId, month];
    const { rows: sessions } = await db.query(
      `SELECT started_at, ended_at, worked_seconds, worked_minutes, hourly_wage
       FROM service_person_work_sessions WHERE business_id=$1 AND service_person_user_id=$2`,
      [businessId, workerId],
    );
    const report = workReport(sessions, new Date(), true);
    const earned = report.months.find(m => m.key === month)?.completedPay;
    if (!earned) reject('No completed work to pay for this month.');
    const { rows: attempts } = await db.query(
      `SELECT total, earned, status FROM salary_payments
       WHERE business_id=$1 AND worker_id=$2 AND work_month=$3`, key,
    );
    if (attempts.some(row => row.status === 'pending')) reject('Finish or cancel the pending sandbox payment.');
    const balance = salaryBalance(earned, attempts);
    const amount = method === 'cash' ? balance.due : balance.onlineDue;
    if (!amount || amount !== input.expectedAmount || earned !== input.expectedEarned) {
      reject('The balance changed. Refresh employee records and check the amount.');
    }
    if (method !== 'cash') {
      if (method !== balance.onlineMode) reject('The online option changed. Refresh employee records.');
      if (balance.onlineUnavailable) reject(balance.onlineUnavailable);
    }

    const status = method === 'cash' ? 'paid' : method === 'demo' ? demo.outcome : 'pending';
    const { rows: [payment] } = await db.query(
      `INSERT INTO salary_payments (business_id, worker_id, work_month, owner_id, earned, total,
           method, status, demo_channel, gateway_tran_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [...key, ownerId, taka(earned), taka(amount), method, status, demo?.channel,
        method === 'sslcommerz' ? randomBytes(15).toString('hex') : null],
    );
    if (status === 'paid' || status === 'simulated') await notify(writer, payment, shop.name);
    return { payment, shop };
  });
}

// No lock is held during the gateway call. Only the first verified callback
// can finish a pending test and send its notification.
export async function finishSandbox(tranId, status, valId) {
  const { rows: [attempt] } = await pool.query(
    `SELECT p.*, b.name FROM salary_payments p JOIN businesses b ON b.id=p.business_id
     WHERE p.gateway_tran_id=$1 AND p.method='sslcommerz'`, [tranId],
  );
  if (!attempt || attempt.status !== 'pending') return attempt;
  if (status === 'simulated' && (!valId || !await verifyPayment(attempt, valId))) return attempt;
  return withNotificationTransaction(async (db, writer) => {
    const { rows: [updated] } = await db.query(
      `UPDATE salary_payments SET status=$2, gateway_val_id=$3, updated_at=statement_timestamp()
       WHERE id=$1 AND status='pending' RETURNING *`, [attempt.id, status, valId],
    );
    if (updated?.status === 'simulated') await notify(writer, updated, attempt.name);
    return updated || (await db.query('SELECT * FROM salary_payments WHERE id=$1', [attempt.id])).rows[0];
  });
}
