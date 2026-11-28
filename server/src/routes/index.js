import { Router } from 'express';
import healthRouter from '../modules/health/health.routes.js';
import businessRouter from '../modules/businesses/business.routes.js';
import authRouter from '../modules/auth/auth.routes.js';

const router = Router();

router.use('/health', healthRouter);
router.use('/businesses', businessRouter);
router.use('/auth', authRouter);

export default router;

