import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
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
  type: z.enum(['restock', 'discount', 'announcement']),
  title: z.string().trim().min(1).max(160),
}) })), broadcastNotification);
router.post('/feature-requests', validate(z.object({ body: shopMessage })), requestFeature);
router.patch('/:id/read', markRead);
router.patch('/:id/trash', trashNotification);
router.patch('/:id/restore', restoreNotification);
router.post('/:id/respond', respondToNotification);
router.delete('/:id', deleteNotification);

export default router;
