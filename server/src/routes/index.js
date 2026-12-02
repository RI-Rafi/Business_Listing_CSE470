import { Router } from 'express';
import healthRouter from '../modules/health/health.routes.js';
import businessRouter from '../modules/businesses/business.routes.js';
import authRouter from '../modules/auth/auth.routes.js';
import analyticsRouter from '../modules/analytics/analytics.routes.js';

const router = Router();

router.use('/health', healthRouter);
router.use('/businesses', businessRouter);
router.use('/auth', authRouter);
router.use('/analytics', analyticsRouter);

export default router;

