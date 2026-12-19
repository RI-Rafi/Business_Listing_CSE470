import { pool } from '../../config/database.js';
import { inboxChanged } from '../notifications/notification.events.js';

// Older unaccepted bookings can have no deadline. They cannot be accepted
// and must not hold a seat forever. Accepted bookings also have no deadline.
const pending = "status='booked' AND booking_accepted_at IS NULL";

export async function expirePendingBookings(db = pool, filter = 'TRUE', params = [], changed = inboxChanged) {
  // Release the seat and retire only its latest booking alert in the same
  // statement, before a new reservation can claim the seat.
  const { rows } = await db.query(
    `WITH expired AS (
       UPDATE business_service_people
       SET status='available', customer_id=NULL, status_until=NULL,
           booking_expires_at=NULL, booking_accepted_at=NULL
       WHERE ${pending} AND (booking_expires_at IS NULL OR booking_expires_at <= statement_timestamp())
         AND ${filter}
       RETURNING id, user_id
     ), dismissed AS (
       UPDATE notifications n SET is_deleted=TRUE, deleted_at=NOW(), read_at=COALESCE(n.read_at,NOW())
       FROM expired e
       WHERE n.id=(
         SELECT id FROM notifications
         WHERE user_id=e.user_id AND type='service_booking' AND data->>'servicePersonId'=e.id::text
         ORDER BY created_at DESC, id DESC LIMIT 1
       ) AND NOT n.is_deleted
     )
     SELECT DISTINCT user_id FROM expired`, params);
  for (const row of rows) changed(row.user_id);
}

export function startBookingExpiryWorker(db = pool) {
  let timer;
  let stopped = false;
  async function schedule() {
    let delay = 30000;
    try {
      // Check for new reservations well inside their two-minute window and
      // wake at the nearest deadline. Use database time, including on restart.
      const { rows: [next] } = await db.query(
        `SELECT CEIL(EXTRACT(EPOCH FROM (MIN(COALESCE(booking_expires_at, statement_timestamp()))
          - statement_timestamp())) * 1000) AS wait_ms
         FROM business_service_people WHERE ${pending}`);
      if (next.wait_ms !== null) {
        if (Number(next.wait_ms) <= 0) {
          await expirePendingBookings(db);
          delay = 0;
        } else {
          delay = Math.min(delay, Number(next.wait_ms));
        }
      }
    } catch (error) {
      console.error('Could not expire service bookings:', error.message);
      delay = 2000;
    }
    if (!stopped) timer = setTimeout(schedule, delay).unref();
  }
  schedule();
  return () => { stopped = true; clearTimeout(timer); };
}
