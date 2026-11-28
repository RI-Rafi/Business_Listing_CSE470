import { Router } from 'express';
import { z } from 'zod';
import { createBusiness, createProduct, deleteBusiness, getBusiness, listBusinesses, listMyBusinesses, listMyProducts, updateBusiness } from './business.controller.js';
import { validate } from '../../middleware/validate.middleware.js';
import { requireAuth } from '../../middleware/auth.middleware.js';

const router = Router();

const listSchema = z.object({
  query: z.object({
    search: z.string().trim().max(100).optional().default(''),
    limit: z.coerce.number().int().min(1).max(100).optional().default(20),
    offset: z.coerce.number().int().min(0).optional().default(0),
  }),
});

router.get('/', validate(listSchema), listBusinesses);
router.get('/mine', requireAuth, listMyBusinesses);
router.get('/:businessId', getBusiness);
router.post('/', requireAuth, createBusiness);
router.put('/:businessId', requireAuth, updateBusiness);
router.delete('/:businessId', requireAuth, deleteBusiness);
router.get('/:businessId/products', listMyProducts);
router.post('/:businessId/products', requireAuth, createProduct);

export default router;

