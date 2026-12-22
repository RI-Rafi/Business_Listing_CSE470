export const DEFAULT_TIMEZONE = 'Asia/Dhaka';

const FREQUENCY_DAYS = {
  daily: 1,
  weekly: 7,
  biweekly: 14,
};

export function isValidTimezone(timeZone) {
  if (typeof timeZone !== 'string' || !timeZone.trim()) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

export function normalizeTimeOfDay(timeOfDay = '09:00') {
  const match = String(timeOfDay).trim().match(/^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/);
  if (!match) return { hour: 9, minute: 0, formatted: '09:00' };
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  return {
    hour,
    minute,
    formatted: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
  };
}

function getZonedParts(date, timeZone) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const map = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== 'literal') map[part.type] = Number(part.value);
  }
  return {
    year: map.year,
    month: map.month,
    day: map.day,
    hour: map.hour === 24 ? 0 : map.hour,
    minute: map.minute,
  };
}

function zonedWallClockToUtc({ year, month, day, hour, minute }, timeZone) {
  const desiredUtc = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  const initialParts = getZonedParts(new Date(desiredUtc), timeZone);
  const initialAsUtc = Date.UTC(
    initialParts.year,
    initialParts.month - 1,
    initialParts.day,
    initialParts.hour,
    initialParts.minute,
    0,
    0,
  );
  const candidate = desiredUtc - (initialAsUtc - desiredUtc);
  const verifiedParts = getZonedParts(new Date(candidate), timeZone);
  const verifiedAsUtc = Date.UTC(
    verifiedParts.year,
    verifiedParts.month - 1,
    verifiedParts.day,
    verifiedParts.hour,
    verifiedParts.minute,
    0,
    0,
  );
  return new Date(candidate + (desiredUtc - verifiedAsUtc));
}

function addDaysToCalendarDate({ year, month, day }, days) {
  const d = new Date(Date.UTC(year, month - 1, day + days));
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}

function addMonthsClamped({ year, month, day }, months, anchorDay = day) {
  const totalMonths = year * 12 + (month - 1) + months;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12) + 1;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  return {
    year: targetYear,
    month: targetMonth,
    day: Math.min(anchorDay, lastDay),
  };
}

/**
 * Computes the next future reminder execution timestamp in UTC from a recurring wall-clock schedule.
 * Preserves month-end clamping (e.g. Jan 31 -> Feb 28) and skips past missed intervals.
 */
export function computeNextRunAt({
  frequency = 'weekly',
  intervalDays = null,
  timeOfDay = '09:00',
  timezone = DEFAULT_TIMEZONE,
  afterDate = new Date(),
  anchorDate = afterDate,
  endAt = null,
} = {}) {
  const safeTz = isValidTimezone(timezone) ? timezone : DEFAULT_TIMEZONE;
  const { hour, minute } = normalizeTimeOfDay(timeOfDay);
  const baseAfter = afterDate instanceof Date ? afterDate : new Date(afterDate);
  const baseAnchor = anchorDate instanceof Date ? anchorDate : new Date(anchorDate);
  const endDate = endAt ? (endAt instanceof Date ? endAt : new Date(endAt)) : null;

  const anchorParts = getZonedParts(baseAnchor, safeTz);
  const anchorDay = anchorParts.day;
  let calendar = {
    year: anchorParts.year,
    month: anchorParts.month,
    day: anchorParts.day,
  };

  let candidate = zonedWallClockToUtc({ ...calendar, hour, minute }, safeTz);
  const stepDays =
    frequency === 'custom_days'
      ? Math.max(1, Math.min(365, Math.floor(Number(intervalDays) || 1)))
      : FREQUENCY_DAYS[frequency] || null;

  // Guard against degenerate inputs while cleanly skipping overdue intervals.
  for (let i = 0; i < 4000 && candidate.getTime() <= baseAfter.getTime(); i += 1) {
    if (frequency === 'monthly') {
      calendar = addMonthsClamped(calendar, 1, anchorDay);
    } else {
      calendar = addDaysToCalendarDate(calendar, stepDays || 7);
    }
    candidate = zonedWallClockToUtc({ ...calendar, hour, minute }, safeTz);
  }

  if (endDate && !Number.isNaN(endDate.getTime()) && candidate.getTime() > endDate.getTime()) {
    return null;
  }

  return candidate;
}

export function formatFrequencyLabel(frequency, intervalDays = null) {
  switch (frequency) {
    case 'daily':
      return 'Every day';
    case 'weekly':
      return 'Every week';
    case 'biweekly':
      return 'Every 2 weeks';
    case 'monthly':
      return 'Every month';
    case 'custom_days': {
      const days = Math.max(1, Math.floor(Number(intervalDays) || 1));
      return days === 1 ? 'Every day' : `Every ${days} days`;
    }
    default:
      return String(frequency || 'Recurring');
  }
}
