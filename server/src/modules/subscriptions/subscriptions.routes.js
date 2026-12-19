import { Router } from 'express';
import { z } from 'zod';
import { pool, query } from '../../config/database.js';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { withNotificationTransaction } from '../notifications/notification.service.js';
import { listedCategorySql } from '../businesses/business.repository.js';

const router = Router();
const params = z.object({ businessId: z.string().uuid() });
const item = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('product'), id: z.string().uuid(), quantity: z.number().int().min(1).max(2147483647) }),
  z.object({ kind: z.literal('service'), id: z.string().uuid(), quantity: z.literal(1) }),
]);
const plan = z.object({
  confirmed: z.literal(true),
  at: z.iso.datetime(),
  items: z.array(item).min(1).refine(items => new Set(items.map(i => i.kind + i.id)).size === items.length),
});
const settings = z.object({
  notificationsEnabled: z.boolean(),
  // Omitted preserves an existing plan. Null explicitly cancels it.
  booking: plan.nullable().optional(),
});

async function offerings(db, businessId, userId) {
  const { rows } = await db.query(
    `SELECT 'product' AS kind, p.id, p.name, p.quantity_unit AS unit
     FROM products p JOIN businesses b ON b.id=p.business_id
     WHERE p.business_id=$1 AND p.is_active AND NOT ${listedCategorySql}
     UNION ALL
     SELECT 'service', sp.id, sp.service_name || ' · ' || u.full_name, NULL
     FROM business_service_people sp JOIN users u ON u.id=sp.user_id
     WHERE sp.business_id=$1 AND sp.accepted_at IS NOT NULL AND sp.user_id<>$2
     ORDER BY kind, name`, [businessId, userId]);
  return rows;
}

router.use(requireAuth);

router.get('/owner-counts', async (req, res) => {
  const { rows } = await query(
    `SELECT b.id, COUNT(s.customer_id)::int AS count FROM businesses b
     LEFT JOIN business_subscriptions s ON s.business_id=b.id WHERE b.owner_id=$1 GROUP BY b.id`, [req.user.sub]);
  res.json({ counts: Object.fromEntries(rows.map(row => [row.id, row.count])) });
});

router.get('/:businessId', validate(z.object({ params })), async (req, res) => {
  const { businessId } = req.params;
  const { rows } = await query(
    `SELECT s.customer_id IS NOT NULL AS subscribed, COALESCE(s.notifications_enabled, TRUE) AS "notificationsEnabled",
            s.booking_at AS "bookingAt", COALESCE(s.booking_items, '[]') AS items
     FROM businesses b LEFT JOIN business_subscriptions s ON b.id=s.business_id AND s.customer_id=$2
     WHERE b.id=$1 AND b.status='active'`, [businessId, req.user.sub]);
  if (!rows.length) return res.status(404).json({ message: 'Business not found.' });
  res.json({ ...rows[0], offerings: await offerings(pool, businessId, req.user.sub) });
});

router.put('/:businessId', validate(z.object({ params, body: settings })), async (req, res) => {
  const { businessId } = req.params;
  const userId = req.user.sub;
  const { notificationsEnabled, booking } = req.validated.body;
  await withNotificationTransaction(async db => {
    const business = await db.query("SELECT owner_id FROM businesses WHERE id=$1 AND status='active' FOR SHARE", [businessId]);
    if (!business.rowCount) throw Object.assign(new Error('Business not found.'), { status: 404 });
    if (business.rows[0].owner_id === userId) throw Object.assign(new Error('Choose another business to subscribe to.'), { status: 400 });

    await db.query(
      `INSERT INTO business_subscriptions (business_id, customer_id, notifications_enabled) VALUES ($1,$2,$3)
       ON CONFLICT (business_id, customer_id) DO UPDATE SET notifications_enabled=EXCLUDED.notifications_enabled`,
      [businessId, userId, notificationsEnabled]);
    if (booking === undefined) return;

    let items = [];
    if (booking) {
      if (Date.parse(booking.at) <= Date.now()) throw Object.assign(new Error('Choose a future booking time.'), { status: 400 });
      const available = await offerings(db, businessId, userId);
      items = booking.items.map(selection => {
        const offer = available.find(o => o.kind === selection.kind && o.id === selection.id);
        if (!offer) throw Object.assign(new Error('A selected item or service is no longer offered by this business.'), { status: 400 });
        return { ...selection, name: offer.name };
      });
    }
    await db.query('UPDATE business_subscriptions SET booking_at=$3, booking_items=$4 WHERE business_id=$1 AND customer_id=$2',
      [businessId, userId, booking?.at ?? null, JSON.stringify(items)]);
  });
  res.json({ subscribed: true });
});

router.delete('/:businessId', validate(z.object({ params })), async (req, res) => {
  await query('DELETE FROM business_subscriptions WHERE business_id=$1 AND customer_id=$2', [req.params.businessId, req.user.sub]);
  res.json({ subscribed: false });
});

export default router;
