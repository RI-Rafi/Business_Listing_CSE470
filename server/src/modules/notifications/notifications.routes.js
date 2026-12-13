import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { query } from '../../config/database.js';
import { sanitizeRichText } from './notification.service.js';
import {
  clearNotifications,
  broadcastNotification,
  requestFeature,
  deleteNotification,
  deleteTrash,
  markAllRead,
  markRead,
  respondToNotification,
  restoreNotification,
  trashNotification,
  trashNotifications,
  testNotification,
  unreadCount,
  listNotifications,
} from './notifications.controller.js';

const router = Router();
const message = z.string().trim().min(1).max(20_000)
  .refine((value) => Boolean(sanitizeRichText(value).replace(/<[^>]*>|&nbsp;/g, '').trim()), 'Enter a message.');
const shopMessage = z.object({ businessId: z.string().uuid(), message });

router.use(requireAuth);
router.get('/', listNotifications);
router.get('/unread-count', unreadCount);
router.get('/trash', trashNotifications);
router.delete('/trash', deleteTrash);
router.patch('/read-all', markAllRead);
router.patch('/clear', clearNotifications);
router.post('/test', testNotification);
router.post('/subscribers', validate(z.object({ body: shopMessage.extend({
  type: z.enum(['restock', 'discount', 'announcement', 'deal', 'combo', 'arrival']),
  startsAt: z.iso.datetime().optional(),
  title: z.string().trim().min(1).max(160),
}) })), broadcastNotification);
router.post('/feature-requests', validate(z.object({ body: shopMessage })), requestFeature);
router.get('/:id/request', validate(z.object({ params: z.object({ id: z.string().uuid() }) })), async (req, res) => {
  const { rows } = await query(
    `SELECT title, message, type, response FROM notifications WHERE id=$1 AND user_id=$2 AND NOT is_deleted
     AND (expires_at IS NULL OR expires_at>NOW()) AND type IN ('item_request','feature_request','service_person_invitation')`,
    [req.params.id, req.user.sub]);
  if (!rows.length) return res.status(404).json({ message: 'Request not found.' });
  res.json({ ...rows[0], message: sanitizeRichText(rows[0].message) });
});
router.patch('/:id/read', markRead);
router.patch('/:id/trash', trashNotification);
router.patch('/:id/restore', restoreNotification);
router.post('/:id/respond', respondToNotification);
router.delete('/:id', deleteNotification);

export default router;
