import { Router } from 'express';
import healthRouter from '../modules/health/health.routes.js';
import businessRouter from '../modules/businesses/business.routes.js';
import authRouter from '../modules/auth/auth.routes.js';
import analyticsRouter from '../modules/analytics/analytics.routes.js';
import bookmarksRouter from '../modules/bookmarks/bookmarks.routes.js';
import dealsRouter from '../modules/deals/deals.routes.js';
import notificationsRouter from '../modules/notifications/notifications.routes.js';
import subscriptionsRouter from '../modules/subscriptions/subscriptions.routes.js';
import servicePeopleRouter from '../modules/service-people/service-people.routes.js';
import chatRouter from '../modules/chat/chat.routes.js';
import adminRouter from '../modules/admin/admin.routes.js';
import verificationRouter from '../modules/verification/owner.routes.js';
import verificationAdminRouter from '../modules/verification/admin.routes.js';
import remindersRouter from '../modules/reminders/reminders.routes.js';
import assistantRouter from '../modules/assistant/assistant.routes.js';
import paymentsRouter from '../modules/payments/payments.routes.js';

const router = Router();

router.use('/health', healthRouter);
router.use('/businesses', businessRouter);
router.use('/auth', authRouter);
router.use('/verification', verificationRouter);
router.use('/admin/verifications', verificationAdminRouter);
router.use('/admin', adminRouter);
router.use('/analytics', analyticsRouter);
router.use('/bookmarks', bookmarksRouter);
router.use('/deals', dealsRouter);
router.use('/notifications', notificationsRouter);
router.use('/subscriptions', subscriptionsRouter);
router.use('/chat', chatRouter);
router.use('/reminders', remindersRouter);
router.use('/assistant', assistantRouter);
router.use('/payments', paymentsRouter);
router.use('/', servicePeopleRouter);

export default router;
