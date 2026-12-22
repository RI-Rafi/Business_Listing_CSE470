import { Router } from 'express';
import { z } from 'zod';
import { optionalAuth, requireAuth } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { getOwnerDashboard, getProductHistory, getTrending, trackEvents } from './analytics.controller.js';

const EVENT_TYPES = [
  'impression',
  'business_click',
  'shop_visit',
  'website_view',
  'interaction',
  'grocery_order',
];

const UUID_FORMAT_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const singleEventSchema = z.object({
  businessId: z.string().regex(UUID_FORMAT_RE, 'Invalid business ID'),
  eventType: z.enum(EVENT_TYPES),
  source: z.string().trim().min(1).max(60).optional().default('businesses_page'),
  sessionId: z.string().trim().min(1).max(120).optional(),
  metadata: z.record(z.string(), z.unknown()).optional().default({}),
});

export const trackEventsSchema = z.object({
  body: z.union([
    singleEventSchema,
    z.object({
      events: z.array(singleEventSchema).min(1).max(100),
    }),
  ]),
});

export const trendingQuerySchema = z.object({
  query: z.object({
    window: z.enum(['7d', '30d', 'all']).optional().default('30d'),
    category: z.string().trim().max(100).optional().default(''),
    area: z.string().trim().max(100).optional().default(''),
    search: z.string().trim().max(100).optional().default(''),
    sort: z.enum(['score', 'visits', 'clickRate', 'websiteViews', 'interactions', 'groceryOrders']).optional().default('score'),
    limit: z.coerce.number().int().min(1).max(100).optional().default(20),
    includeUnvisited: z.enum(['true', 'false']).optional().default('false').transform((v) => v === 'true'),
  }),
});

export const ownerDashboardQuerySchema = z.object({
  query: z.object({
    window: z.enum(['7d', '30d', '90d']).optional().default('30d'),
    businessId: z
      .string()
      .trim()
      .refine((v) => v === '' || UUID_FORMAT_RE.test(v), 'Invalid business ID')
      .transform((v) => v || '')
      .optional()
      .default(''),
    lowStockThreshold: z.coerce.number().int().min(0).max(100).optional().default(5),
  }),
});

export const productHistoryParamsSchema = z.object({
  params: z.object({
    productId: z.string().regex(UUID_FORMAT_RE, 'Invalid product ID'),
  }),
});

const router = Router();

router.post('/events', optionalAuth, validate(trackEventsSchema), trackEvents);
router.get('/trending', validate(trendingQuerySchema), getTrending);
router.get('/owner/dashboard', requireAuth, validate(ownerDashboardQuerySchema), getOwnerDashboard);
router.get('/owner/products/:productId/history', requireAuth, validate(productHistoryParamsSchema), getProductHistory);

export default router;
