import { Router } from 'express';
import healthRouter from '../modules/health/health.routes.js';
import businessRouter from '../modules/businesses/business.routes.js';

const router = Router();

router.use('/health', healthRouter);
router.use('/businesses', businessRouter);

export default router;

