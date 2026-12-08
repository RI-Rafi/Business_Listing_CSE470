import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import {
  getMessages,
  getUnreadCount,
  listConversations,
  openConversation,
  sendMessage,
} from './chat.controller.js';

const UUID_FORMAT_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const openConversationSchema = z.object({
  body: z.object({
    businessId: z.string().regex(UUID_FORMAT_RE, 'Invalid business ID'),
    productId: z.string().regex(UUID_FORMAT_RE, 'Invalid item ID').optional().nullable(),
  }),
});

const optionalUuidQuery = z
  .string()
  .trim()
  .refine((value) => value === '' || UUID_FORMAT_RE.test(value), 'Invalid ID')
  .optional()
  .default('');

export const listConversationsSchema = z.object({
  query: z.object({
    businessId: optionalUuidQuery,
    productId: optionalUuidQuery,
  }),
});

export const conversationParamsSchema = z.object({
  params: z.object({
    conversationId: z.string().regex(UUID_FORMAT_RE, 'Invalid conversation ID'),
  }),
});

export const sendMessageSchema = z.object({
  params: z.object({
    conversationId: z.string().regex(UUID_FORMAT_RE, 'Invalid conversation ID'),
  }),
  body: z.object({
    body: z.string().trim().min(1, 'Type a message before sending.').max(2000),
  }),
});

const router = Router();

router.use(requireAuth);
router.get('/unread-count', getUnreadCount);
router.get('/conversations', validate(listConversationsSchema), listConversations);
router.post('/conversations', validate(openConversationSchema), openConversation);
router.get('/conversations/:conversationId/messages', validate(conversationParamsSchema), getMessages);
router.post('/conversations/:conversationId/messages', validate(sendMessageSchema), sendMessage);

export default router;
