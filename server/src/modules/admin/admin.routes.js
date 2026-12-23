import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../config/database.js';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { featureRequestsChanged } from '../notifications/notification.events.js';
import { withNotificationTransaction } from '../notifications/notification.service.js';
import { requireMainAdmin } from './main-admin.js';
import { adminTransactions } from '../payments/payments.routes.js';

const router = Router();
router.use(requireAuth);
router.get('/transactions', adminTransactions);
router.use(requireMainAdmin);

// Removing from the directory must also work for shops with protected order history.
router.patch('/businesses/:id/suspend', validate(z.object({ params: z.object({ id: z.guid() }) })), async (req, res) => {
  const result = await query(
    "UPDATE businesses SET status = 'suspended', updated_at = NOW() WHERE id = $1 AND status = 'active'",
    [req.params.id],
  );
  if (!result.rowCount) return res.status(404).json({ message: 'Active business not found.' });
  res.json({ suspended: true });
});

router.get('/feature-requests/unread-count', async (_req, res) => {
  const { rows } = await query('SELECT count(*)::int AS count FROM feature_requests WHERE read_at IS NULL');
  res.json(rows[0]);
});

const listSchema = z.object({ query: z.object({ offset: z.coerce.number().int().nonnegative().default(0) }) });
router.get('/feature-requests', validate(listSchema), async (req, res) => {
  const limit = 25;
  const { rows } = await query(
    `SELECT f.id, f.feature_name, f.description, f.created_at, f.read_at, f.business_id, f.status, f.admin_message,
            u.email AS requester_email, b.name AS shop_name, b.status = 'active' AS available
       FROM feature_requests f
       JOIN users u ON u.id = f.requester_id
       LEFT JOIN businesses b ON b.id = f.business_id
      ORDER BY f.created_at DESC, f.id DESC LIMIT $1 OFFSET $2`,
    [limit + 1, req.validated.query.offset],
  );
  res.json({ data: rows.slice(0, limit), hasMore: rows.length > limit, limit });
});

const statusSchema = z.object({
  params: z.object({ id: z.guid() }),
  body: z.strictObject({
    status: z.enum(['working', 'rejected', 'completed']),
    message: z.string().trim().max(2000).optional().default(''),
  }),
});

const updates = {
  working: 'is working on',
  rejected: 'rejected',
  completed: 'completed',
};

function messageText(value) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replace(/\r?\n/g, '<br>');
}

router.patch('/feature-requests/:id/status', validate(statusSchema), async (req, res) => {
  const { status, message } = req.validated.body;
  const result = await withNotificationTransaction(async (db, writer) => {
    // Serialize decisions so retries and double-clicks only notify the requester once.
    const { rows: [item] } = await db.query(
      `SELECT f.id, f.requester_id, f.feature_name, f.business_id, f.status, b.name AS shop_name
       FROM feature_requests f LEFT JOIN businesses b ON b.id = f.business_id
       WHERE f.id = $1 FOR UPDATE OF f`, [req.params.id],
    );
    if (!item) return null;
    if (item.status === status) return { changed: false };

    await db.query(
      `UPDATE feature_requests SET status = $2, admin_message = $3, read_at = COALESCE(read_at, NOW())
       WHERE id = $1`, [item.id, status, message || null],
    );
    await writer.createNotification({
      userId: item.requester_id,
      type: 'feature_request_status',
      title: `Feature request · ${status[0].toUpperCase() + status.slice(1)}`,
      message: `The Local Listing admin ${updates[status]} your request for <strong>${messageText(item.feature_name)}</strong>.`
        + (message ? `<p><strong>Admin message</strong><br>${messageText(message)}</p>` : ''),
      data: { requestId: item.id, businessId: item.business_id, businessName: item.shop_name, status },
    });
    return { changed: true };
  });
  if (!result) return res.status(404).json({ message: 'Feature request not found.' });
  if (result.changed) featureRequestsChanged(req.user.sub);
  res.json(result);
});

router.patch('/feature-requests/:id/read', validate(z.object({ params: z.object({ id: z.guid() }) })), async (req, res) => {
  const { rows } = await query(
    'UPDATE feature_requests SET read_at = COALESCE(read_at, NOW()) WHERE id = $1 RETURNING read_at',
    [req.params.id],
  );
  if (!rows.length) return res.status(404).json({ message: 'Feature request not found.' });
  featureRequestsChanged(req.user.sub);
  res.json(rows[0]);
});

export default router;
