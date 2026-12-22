import { Router } from 'express';
import { z } from 'zod';
import { optionalAuth, requireAuth } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import {
  askAssistant,
  clearHistory,
  createConversation,
  deleteConversation,
  getAssistantConversations,
  getAssistantHistory,
  getAssistantStatus,
  getConversationMessages,
  renameConversation,
} from './assistant.controller.js';

const UUID_FORMAT_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 20;
const rateBuckets = new Map();

function assistantRateLimiter(request, response, next) {
  const key = request.user?.sub || request.ip || 'anonymous';
  const now = Date.now();
  const recent = (rateBuckets.get(key) || []).filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
  if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
    return response.status(429).json({
      message: 'Too many assistant requests. Please wait a moment and try again.',
    });
  }
  recent.push(now);
  rateBuckets.set(key, recent);
  if (rateBuckets.size > 500) {
    for (const [bucketKey, timestamps] of rateBuckets.entries()) {
      const alive = timestamps.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
      if (!alive.length) rateBuckets.delete(bucketKey);
      else rateBuckets.set(bucketKey, alive);
    }
  }
  return next();
}

const optionalUuid = z
  .string()
  .trim()
  .refine((value) => value === '' || UUID_FORMAT_RE.test(value), 'Invalid conversation ID')
  .transform((value) => value || null)
  .optional()
  .nullable();

export const conversationParamsSchema = z.object({
  params: z.object({
    conversationId: z.string().regex(UUID_FORMAT_RE, 'Invalid conversation ID'),
  }),
});

export const createConversationSchema = z.object({
  body: z.object({
    title: z.string().trim().min(1).max(120).optional().default('New chat'),
  }),
});

export const renameConversationSchema = z.object({
  params: z.object({
    conversationId: z.string().regex(UUID_FORMAT_RE, 'Invalid conversation ID'),
  }),
  body: z.object({
    title: z.string().trim().min(1, 'Enter a conversation title.').max(120),
  }),
});

export const historyQuerySchema = z.object({
  query: z.object({
    conversationId: optionalUuid,
  }),
});

export const askAssistantSchema = z.object({
  body: z.object({
    question: z.string().trim().min(1, 'Ask a question about local listings.').max(1000),
    conversationId: optionalUuid,
    history: z
      .array(
        z.object({
          role: z.enum(['user', 'assistant', 'model']),
          content: z.string().trim().min(1).max(1000),
        }),
      )
      .max(12)
      .optional()
      .default([]),
  }),
});

const router = Router();

router.get('/status', getAssistantStatus);
router.get('/conversations', requireAuth, getAssistantConversations);
router.post('/conversations', requireAuth, validate(createConversationSchema), createConversation);
router.get('/conversations/:conversationId/messages', requireAuth, validate(conversationParamsSchema), getConversationMessages);
router.patch('/conversations/:conversationId', requireAuth, validate(renameConversationSchema), renameConversation);
router.delete('/conversations/:conversationId', requireAuth, validate(conversationParamsSchema), deleteConversation);
router.get('/history', requireAuth, validate(historyQuerySchema), getAssistantHistory);
router.delete('/history', requireAuth, clearHistory);
router.post('/ask', optionalAuth, assistantRateLimiter, validate(askAssistantSchema), askAssistant);

export default router;
