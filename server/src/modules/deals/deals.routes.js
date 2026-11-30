import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { createDeal, deleteDeal, listDeals, listMyDeals, updateDeal } from './deals.controller.js';

const router = Router();

router.get('/', listDeals);
router.get('/mine', requireAuth, listMyDeals);
router.post('/', requireAuth, createDeal);
router.put('/:id', requireAuth, updateDeal);
router.delete('/:id', requireAuth, deleteDeal);

export default router;
