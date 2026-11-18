import { Router } from 'express';
import { z } from 'zod';
import { listBusinesses } from './business.controller.js';
import { validate } from '../../middleware/validate.middleware.js';

const router = Router();

const listSchema = z.object({
  query: z.object({
    search: z.string().trim().max(100).optional().default(''),
    limit: z.coerce.number().int().min(1).max(100).optional().default(20),
    offset: z.coerce.number().int().min(0).optional().default(0),
  }),
});

router.get('/', validate(listSchema), listBusinesses);

export default router;

