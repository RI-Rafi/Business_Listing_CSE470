import {
  deleteReminderRow,
  getReminderByIdForUser,
  insertReminder,
  listReminderCatalogOptions,
  listRemindersByUser,
  updateReminderRow,
  verifyBusinessAndProduct,
} from './reminders.repository.js';
import { sendReminderTestNotification } from './reminders.worker.js';
import { computeNextRunAt, DEFAULT_TIMEZONE, isValidTimezone, normalizeTimeOfDay } from './schedule.js';

export function createRemindersController({
  verifyLinks = verifyBusinessAndProduct,
  createRow = insertReminder,
  listRows = listRemindersByUser,
  getRow = getReminderByIdForUser,
  updateRow = updateReminderRow,
  deleteRow = deleteReminderRow,
  listOptions = listReminderCatalogOptions,
  triggerTest = sendReminderTestNotification,
} = {}) {
  return {
    async list(request, response, next) {
      try {
        const data = await listRows(request.user.sub);
        response.json({ data });
      } catch (error) {
        next(error);
      }
    },

    async options(_request, response, next) {
      try {
        const catalog = await listOptions();
        response.json(catalog);
      } catch (error) {
        next(error);
      }
    },

    async create(request, response, next) {
      try {
        const body = request.validated.body;
        if (body.frequency === 'custom_days' && !body.intervalDays) {
          return response.status(400).json({ message: 'Enter how many days between custom reminders.' });
        }

        const timezone = isValidTimezone(body.timezone) ? body.timezone : DEFAULT_TIMEZONE;
        const timeOfDay = normalizeTimeOfDay(body.timeOfDay).formatted;
        const endAt = body.endAt ? new Date(body.endAt) : null;
        if (endAt && (Number.isNaN(endAt.getTime()) || endAt <= new Date())) {
          return response.status(400).json({ message: 'End date must be in the future.' });
        }

        const links = await verifyLinks({
          businessId: body.businessId || null,
          productId: body.productId || null,
        });
        if (links.error) {
          return response.status(links.error.status).json({ message: links.error.message });
        }

        const now = new Date();
        let nextRunAt;
        if (body.startAt) {
          const requestedStart = new Date(body.startAt);
          if (Number.isNaN(requestedStart.getTime()) || requestedStart <= now) {
            return response.status(400).json({ message: 'First reminder time must be in the future.' });
          }
          nextRunAt = requestedStart;
        } else {
          nextRunAt = computeNextRunAt({
            frequency: body.frequency,
            intervalDays: body.intervalDays || null,
            timeOfDay,
            timezone,
            afterDate: now,
            anchorDate: now,
            endAt,
          });
        }

        if (!nextRunAt) {
          return response.status(400).json({ message: 'No reminder occurrence falls before the selected end date.' });
        }

        const reminder = await createRow({
          userId: request.user.sub,
          businessId: links.businessId,
          productId: links.productId,
          kind: body.kind,
          title: body.title,
          note: body.note || '',
          frequency: body.frequency,
          intervalDays: body.intervalDays || null,
          timeOfDay,
          timezone,
          nextRunAt,
          endAt,
        });

        response.status(201).json({ reminder });
      } catch (error) {
        next(error);
      }
    },

    async update(request, response, next) {
      try {
        const existing = await getRow(request.validated.params.reminderId, request.user.sub);
        if (!existing) {
          return response.status(404).json({ message: 'Reminder not found.' });
        }

        const body = request.validated.body;
        const frequency = body.frequency ?? existing.frequency;
        const intervalDays =
          frequency === 'custom_days'
            ? (body.intervalDays ?? existing.interval_days ?? 7)
            : null;
        const timeOfDay = normalizeTimeOfDay(body.timeOfDay ?? existing.time_of_day).formatted;
        const timezone = isValidTimezone(body.timezone ?? existing.timezone)
          ? (body.timezone ?? existing.timezone)
          : DEFAULT_TIMEZONE;
        const endAt =
          body.endAt === undefined
            ? (existing.end_at ? new Date(existing.end_at) : null)
            : body.endAt
              ? new Date(body.endAt)
              : null;
        if (body.endAt !== undefined && endAt && (Number.isNaN(endAt.getTime()) || endAt <= new Date())) {
          return response.status(400).json({ message: 'End date must be in the future.' });
        }
        const isActive = body.isActive ?? existing.is_active;

        let nextRunAt = new Date(existing.next_run_at);
        const now = new Date();
        if (body.snoozeMinutes) {
          nextRunAt = new Date(now.getTime() + body.snoozeMinutes * 60_000);
        } else if (
          body.frequency !== undefined ||
          body.intervalDays !== undefined ||
          body.timeOfDay !== undefined ||
          body.timezone !== undefined ||
          (body.isActive === true && nextRunAt <= now)
        ) {
          const recomputed = computeNextRunAt({
            frequency,
            intervalDays,
            timeOfDay,
            timezone,
            afterDate: now,
            anchorDate: now,
            endAt,
          });
          if (!recomputed) {
            return response.status(400).json({ message: 'No reminder occurrence falls before the selected end date.' });
          }
          nextRunAt = recomputed;
        }

        const updated = await updateRow(existing.id, request.user.sub, {
          title: body.title ?? existing.title,
          note: body.note ?? existing.note,
          kind: body.kind ?? existing.kind,
          frequency,
          intervalDays,
          timeOfDay,
          timezone,
          nextRunAt,
          endAt,
          isActive,
        });

        response.json({ reminder: updated });
      } catch (error) {
        next(error);
      }
    },

    async remove(request, response, next) {
      try {
        const deleted = await deleteRow(request.validated.params.reminderId, request.user.sub);
        if (!deleted) {
          return response.status(404).json({ message: 'Reminder not found.' });
        }
        response.json({ deleted: true });
      } catch (error) {
        next(error);
      }
    },

    async trigger(request, response, next) {
      try {
        const existing = await getRow(request.validated.params.reminderId, request.user.sub);
        if (!existing) {
          return response.status(404).json({ message: 'Reminder not found.' });
        }
        const notification = await triggerTest(existing);
        response.status(201).json({ notification });
      } catch (error) {
        next(error);
      }
    },
  };
}

const defaultController = createRemindersController();
export const listReminders = defaultController.list;
export const getReminderOptions = defaultController.options;
export const createReminder = defaultController.create;
export const updateReminder = defaultController.update;
export const deleteReminder = defaultController.remove;
export const triggerReminderTest = defaultController.trigger;
