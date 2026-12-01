import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import {
  clearNotifications,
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

router.use(requireAuth);
router.get('/', listNotifications);
router.get('/unread-count', unreadCount);
router.get('/trash', trashNotifications);
router.delete('/trash', deleteTrash);
router.patch('/read-all', markAllRead);
router.patch('/clear', clearNotifications);
router.post('/test', testNotification);
router.patch('/:id/read', markRead);
router.patch('/:id/trash', trashNotification);
router.patch('/:id/restore', restoreNotification);
router.post('/:id/respond', respondToNotification);
router.delete('/:id', deleteNotification);

export default router;
