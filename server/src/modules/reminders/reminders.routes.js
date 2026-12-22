import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import {
  createReminder,
  deleteReminder,
  getReminderOptions,
  listReminders,
  triggerReminderTest,
  updateReminder,
} from './reminders.controller.js';

const UUID_FORMAT_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIME_RE = /^([01]?\d|2[0-3]):([0-5]\d)(:[0-5]\d)?$/;

const optionalUuid = z
  .string()
  .trim()
  .refine((value) => value === '' || UUID_FORMAT_RE.test(value), 'Invalid ID')
  .transform((value) => value || null)
  .optional()
  .nullable();

export const createReminderSchema = z.object({
  body: z.object({
    businessId: optionalUuid,
    productId: optionalUuid,
    kind: z.enum(['good', 'service']).optional().default('good'),
    title: z.string().trim().min(2, 'Enter a reminder title.').max(160),
    note: z.string().trim().max(1000).optional().default(''),
    frequency: z.enum(['daily', 'weekly', 'biweekly', 'monthly', 'custom_days']),
    intervalDays: z.coerce.number().int().min(1).max(365).optional().nullable(),
    timeOfDay: z.string().trim().regex(TIME_RE, 'Use HH:mm format.').optional().default('09:00'),
    timezone: z.string().trim().min(1).max(64).optional().default('Asia/Dhaka'),
    endAt: z.string().trim().optional().nullable(),
    startAt: z.string().trim().optional().nullable(),
  }),
});

export const reminderParamsSchema = z.object({
  params: z.object({
    reminderId: z.string().regex(UUID_FORMAT_RE, 'Invalid reminder ID'),
  }),
});

export const updateReminderSchema = z.object({
  params: z.object({
    reminderId: z.string().regex(UUID_FORMAT_RE, 'Invalid reminder ID'),
  }),
  body: z.object({
    title: z.string().trim().min(2).max(160).optional(),
    note: z.string().trim().max(1000).optional(),
    kind: z.enum(['good', 'service']).optional(),
    frequency: z.enum(['daily', 'weekly', 'biweekly', 'monthly', 'custom_days']).optional(),
    intervalDays: z.coerce.number().int().min(1).max(365).optional().nullable(),
    timeOfDay: z.string().trim().regex(TIME_RE, 'Use HH:mm format.').optional(),
    timezone: z.string().trim().min(1).max(64).optional(),
    endAt: z.string().trim().optional().nullable(),
    isActive: z.boolean().optional(),
    snoozeMinutes: z.coerce.number().int().min(1).max(60 * 24 * 30).optional(),
  }),
});

const router = Router();

router.use(requireAuth);
router.get('/options', getReminderOptions);
router.get('/', listReminders);
router.post('/', validate(createReminderSchema), createReminder);
router.patch('/:reminderId', validate(updateReminderSchema), updateReminder);
router.delete('/:reminderId', validate(reminderParamsSchema), deleteReminder);
router.post('/:reminderId/trigger', validate(reminderParamsSchema), triggerReminderTest);

export default router;
