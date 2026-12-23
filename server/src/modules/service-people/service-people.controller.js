import { pool, query } from '../../config/database.js';
import { registerNotificationResponseHandler, withNotificationTransaction } from '../notifications/notification.service.js';
import { logUserActivitySafe, recordUserActivity } from '../analytics/history.service.js';
import { expirePendingBookings } from './booking-expiry.js';
import { finishExpired } from './work-history.js';
import { workReport } from './work-report.js';

function validWage(value) {
  return /^(0|[1-9]\d{0,9})(\.\d{1,2})?$/.test(String(value));
}

async function isOwner(businessId, userId) {
  const result = await query('SELECT id FROM businesses WHERE id=$1 AND owner_id=$2', [businessId, userId]);
  return result.rowCount > 0;
}

async function refreshAvailability(db, filter, params, changed) {
  await expirePendingBookings(db, filter, params, changed);
  await db.query(`UPDATE business_service_people SET status='available', customer_id=NULL, status_until=NULL
    WHERE ${filter} AND status IN ('busy','break') AND status_until<=statement_timestamp()`, params);
}

// Polling is read-only until a deadline has actually passed. If it has,
// perform the normal guarded transition and read back the winning state.
const dueSql = `statement_timestamp() AS as_of, ((sp.status='booked' AND sp.booking_accepted_at IS NULL
    AND (sp.booking_expires_at IS NULL OR sp.booking_expires_at <= statement_timestamp()))
  OR (sp.status IN ('busy','break') AND sp.status_until <= statement_timestamp())) AS due`;

async function readAvailability(sql, params, filter) {
  let result = await query(sql, params);
  if (result.rows.some(row => row.due)) {
    await refreshAvailability(pool, filter, [params[0]]);
    result = await query(sql, params);
  }
  return result.rows;
}

export async function listMyServicePeople(req, res, next) {
  try {
    const rows = await readAvailability(
      `SELECT ${dueSql}, sp.id,sp.service_name,sp.seat_number,sp.status,sp.status_until,
              sp.booking_expires_at,sp.booking_accepted_at,sp.accepted_at,b.id AS business_id,
              sp.duty_kind,sp.duty_started_at,sp.service_started_at,sp.service_duration_minutes,
              b.name AS business_name,b.category,b.city
       FROM business_service_people sp JOIN businesses b ON b.id=sp.business_id
       WHERE sp.user_id=$1 ORDER BY sp.created_at DESC`, [req.user.sub], 'user_id=$1');
    res.json({ data: rows.map(({ due, as_of, ...person }) => person), serverTime: rows[0]?.as_of.getTime() ?? Date.now() });
  } catch (error) { next(error); }
}

export async function getServicePeople(req, res, next) {
  try {
    const rows = await readAvailability(
      `SELECT ${dueSql}, b.service_person_required AS required, b.service_seat_count AS "seatCount",
              sp.id, sp.service_name, sp.seat_number, sp.status, sp.status_until, sp.booking_expires_at, sp.booking_accepted_at, sp.service_duration_minutes,
              (sp.history_public AND b.status='active' AND sp.accepted_at IS NOT NULL) AS history_public,
              CASE WHEN sp.user_id=$2::uuid THEN sp.duty_kind END AS duty_kind,
              CASE WHEN sp.user_id=$2::uuid THEN sp.duty_started_at END AS duty_started_at,
              CASE WHEN b.owner_id=$2::uuid THEN sp.hourly_wage ELSE NULL END AS hourly_wage,
              u.full_name AS name, (sp.user_id=$2::uuid) AS is_self,
              (sp.status='booked' AND sp.customer_id=$2::uuid) AS booked_by_me,
              CASE WHEN b.owner_id=$2::uuid THEN u.email ELSE NULL END AS email
       FROM businesses b LEFT JOIN business_service_people sp ON b.id=sp.business_id
         AND (sp.accepted_at IS NOT NULL OR b.owner_id=$2::uuid OR sp.user_id=$2::uuid)
       LEFT JOIN users u ON u.id=sp.user_id
       WHERE b.id=$1 ORDER BY sp.seat_number NULLS LAST, sp.created_at`,
      [req.params.businessId, req.user?.sub || null], 'business_id=$1');
    const { required = false, seatCount = 0 } = rows[0] || {};
    const data = rows.filter(row => row.id).map(({ required, seatCount, due, as_of, ...person }) => person);
    res.set('Cache-Control','private, no-store').json({ data, serverTime: rows[0]?.as_of.getTime() ?? Date.now(), settings: { required, seatCount } });
  } catch (error) { next(error); }
}

export async function configureServicePeople(req, res, next) {
  try {
    if (!await isOwner(req.params.businessId, req.user.sub)) return res.status(404).json({ message: 'Business not found.' });
    const count = Math.max(0, Math.min(100, Number(req.body.seatCount) || 0));
    if (req.body.required && count < 1) return res.status(400).json({ message: 'A required service person needs at least one seat.' });
    const assigned = await query('SELECT COUNT(*)::int AS count FROM business_service_people WHERE business_id=$1', [req.params.businessId]);
    if (assigned.rows[0].count > count) return res.status(409).json({ message: 'The seat limit cannot be lower than the number of appointed service people.' });
    const occupied = await query('SELECT COUNT(*)::int AS count FROM business_service_people WHERE business_id=$1 AND seat_number>$2', [req.params.businessId, count]);
    if (occupied.rows[0].count) return res.status(409).json({ message: 'Move service people out of seats above this number before reducing seats.' });
    const result = await query('UPDATE businesses SET service_person_required=$1, service_seat_count=$2 WHERE id=$3 RETURNING service_person_required, service_seat_count', [Boolean(req.body.required), count, req.params.businessId]);
    res.json({ settings: result.rows[0] });
  } catch (error) { next(error); }
}

export async function assignServicePerson(req, res, next) {
  try {
    const { serviceName, email, seatNumber = null, serviceDurationMinutes = 20, hourlyWage = 0 } = req.body;
    if (!await isOwner(req.params.businessId, req.user.sub)) return res.status(404).json({ message: 'Business not found.' });
    if (typeof serviceName !== 'string' || !serviceName.trim()) return res.status(400).json({ message: 'Add a service person name.' });
    if (!validWage(hourlyWage)) return res.status(400).json({ message: 'Enter a valid hourly wage in BDT.' });
    const user = await query(`SELECT id, full_name FROM users WHERE LOWER(email)=LOWER($1) AND is_active=TRUE`, [String(email || '').trim()]);
    if (!user.rowCount) return res.status(404).json({ message: 'No active Business Listing account uses that email.' });
    if (user.rows[0].id === req.user.sub) return res.status(400).json({ message: 'Assign another account as the service person.' });
    const shop = await query('SELECT name, service_seat_count FROM businesses WHERE id=$1', [req.params.businessId]);
    if (shop.rows[0].service_seat_count < 1) return res.status(400).json({ message: 'Set the business seat limit before appointing service people.' });
    if (!Number.isInteger(Number(seatNumber)) || Number(seatNumber) < 1 || Number(seatNumber) > shop.rows[0].service_seat_count) return res.status(400).json({ message: `Choose a seat between 1 and ${shop.rows[0].service_seat_count}.` });
    if (seatNumber !== null && seatNumber !== '') {
      const occupied = await query('SELECT id FROM business_service_people WHERE business_id=$1 AND seat_number=$2 AND user_id<>$3', [req.params.businessId, Number(seatNumber), user.rows[0].id]);
      if (occupied.rowCount) return res.status(409).json({ message: 'That seat is already assigned to a service person.' });
    }
    await withNotificationTransaction(async (client, writer) => {
      // A fresh invitation replaces any unanswered invitation for this assignment.
      await client.query(
        `UPDATE notifications SET data=data-'actions', read_at=COALESCE(read_at,NOW())
         WHERE user_id=$1 AND type='service_person_invitation' AND response IS NULL AND data ? 'actions'
           AND data->>'servicePersonId'=(SELECT id::text FROM business_service_people WHERE user_id=$1 AND business_id=$2)`,
        [user.rows[0].id, req.params.businessId],
      );
      const added = await client.query(
        `INSERT INTO business_service_people (business_id,user_id,service_name,seat_number,service_duration_minutes,hourly_wage)
         VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (business_id,user_id) DO UPDATE SET service_name=EXCLUDED.service_name, seat_number=EXCLUDED.seat_number, service_duration_minutes=EXCLUDED.service_duration_minutes, hourly_wage=EXCLUDED.hourly_wage, accepted_at=NULL, status='pending'
         WHERE business_service_people.accepted_at IS NULL
         RETURNING id`, [req.params.businessId, user.rows[0].id, serviceName.trim().slice(0,100), seatNumber, Math.max(1,Math.min(480,Number(serviceDurationMinutes)||20)), hourlyWage]);
      if (!added.rowCount) throw Object.assign(new Error('Already assigned. Update the rate in employee records.'), { status: 409 });
      await recordUserActivity(client, {
        businessId: req.params.businessId, userId: req.user.sub, activityType: 'service_person_invited',
        entityType: 'service_person', entityId: added.rows[0].id, summary: 'Invited a service person',
      });
      await writer.createNotification({
        userId: user.rows[0].id, type: 'service_person_invitation', title: 'Service person invitation',
        message: `You have been invited to provide ${serviceName.trim()} at ${shop.rows[0].name}.`,
        data: { servicePersonId: added.rows[0].id, actions: ['accept', 'decline'] },
      });
    });
    res.status(201).json({ assigned: true });
  } catch (error) { next(error); }
}

export async function acceptServicePerson(req, res, next) {
  try {
    await withNotificationTransaction(async (client, writer) => {
      const updated = await client.query(
        `UPDATE notifications SET response='accept', responded_at=NOW(), read_at=COALESCE(read_at,NOW())
         WHERE id=(SELECT id FROM notifications WHERE user_id=$1 AND type='service_person_invitation'
           AND data->>'servicePersonId'=$2 ORDER BY created_at DESC LIMIT 1) AND response IS DISTINCT FROM 'accept'`,
        [req.user.sub, req.params.id],
      );
      const result = await client.query(
        `UPDATE business_service_people SET accepted_at=COALESCE(accepted_at,NOW()),
         status=CASE WHEN accepted_at IS NULL THEN 'available' ELSE status END WHERE id=$1 AND user_id=$2 AND status='pending' RETURNING id`,
        [req.params.id, req.user.sub],
      );
      if (!result.rowCount) throw Object.assign(new Error('Service invitation not found.'), { status: 404 });
      if (updated.rowCount) writer.changed(req.user.sub);
    });
    res.json({ accepted: true });
  } catch (error) { next(error); }
}

export async function removeServicePerson(req, res, next) {
  try {
    if (!await isOwner(req.params.businessId, req.user.sub)) return res.status(404).json({ message: 'Business not found.' });
    await finishExpired('id', req.params.id);
    const result = await query(`DELETE FROM business_service_people WHERE id=$1 AND business_id=$2
      AND status NOT IN ('booked','busy') AND duty_kind IS NULL RETURNING id`, [req.params.id, req.params.businessId]);
    if (!result.rowCount) return res.status(409).json({ message: 'Finish active shifts and bookings before removing the person.' });
    res.json({ removed: true });
  } catch (error) { next(error); }
}

export async function getServicePersonStatistics(req, res, next) {
  try {
    if (!await isOwner(req.params.businessId, req.user.sub)) return res.status(404).json({ message: 'Business not found.' });
    const assignment = await query('SELECT user_id,hourly_wage FROM business_service_people WHERE id=$1 AND business_id=$2', [req.params.id, req.params.businessId]);
    if (!assignment.rowCount) return res.status(404).json({ message: 'Service person not found.' });
    await finishExpired('id', req.params.id);
    const { rows } = await query(`SELECT *, statement_timestamp() AS as_of FROM service_person_work_sessions
      WHERE business_id=$1 AND service_person_user_id=$2 ORDER BY started_at DESC`,
      [req.params.businessId, assignment.rows[0].user_id]);
    const month = workReport(rows, rows[0]?.as_of || new Date(), true).months[0];
    const data = month.days.flatMap(day => day.entries.map(entry => ({
      customer_name: entry.customer || entry.kind, started_at: entry.start, ended_at: entry.end,
      worked_minutes: entry.seconds / 60, wage: (entry.rate * entry.seconds / 3600).toFixed(2),
    })));
    res.json({ data, totalMinutes: month.seconds / 60, hourlyWage: Number(assignment.rows[0].hourly_wage), monthlyWage: month.pay / 100 });
  } catch (error) { next(error); }
}

export async function updateServicePersonWage(req, res, next) {
  try {
    if (!await isOwner(req.params.businessId, req.user.sub)) return res.status(404).json({ message: 'Business not found.' });
    const wage = req.body.hourlyWage;
    if (!validWage(wage)) return res.status(400).json({ message: 'Enter a valid hourly wage.' });
    const result = await query(`UPDATE business_service_people SET hourly_wage=$1
      WHERE id=$2 AND business_id=$3 AND status<>'busy' AND duty_kind IS NULL RETURNING hourly_wage`,
      [wage, req.params.id, req.params.businessId]);
    if (!result.rowCount) return res.status(409).json({ message: 'Rate unavailable. Finish active work before changing the rate.' });
    res.json({ hourlyWage: result.rows[0].hourly_wage });
  } catch (error) { next(error); }
}

export async function reserveServicePerson(client, writer, customerId, personId, businessId = null) {
  await refreshAvailability(client, 'id=$1 AND ($2::uuid IS NULL OR business_id=$2)', [personId, businessId], writer.changed);
  const { rows } = await client.query(
    `UPDATE business_service_people SET status='booked', customer_id=$1, status_until=NULL, booking_expires_at=clock_timestamp()+INTERVAL '2 minutes', booking_accepted_at=NULL
     WHERE id=$2 AND accepted_at IS NOT NULL AND status='available' AND user_id<>$1 AND ($3::uuid IS NULL OR business_id=$3)
       AND EXISTS (SELECT 1 FROM businesses b WHERE b.id=business_service_people.business_id AND b.status='active')
     RETURNING id,user_id,service_name,business_id`, [customerId, personId, businessId]);
  if (!rows.length) throw Object.assign(new Error('This service person is no longer available.'), { status: 409 });
  await recordUserActivity(client, {
    businessId: rows[0].business_id,
    userId: customerId,
    activityType: 'service_booking_created',
    entityType: 'service_person',
    entityId: rows[0].id,
    summary: `Booked ${rows[0].service_name}`,
    metadata: { servicePersonId: rows[0].id, providerUserId: rows[0].user_id },
  });
  await writer.createNotification({
    userId: rows[0].user_id, type: 'service_booking', title: 'Customer booked your service',
    message: `A customer booked your ${rows[0].service_name} service. Accept within two minutes or the booking will be cancelled.`,
    data: { servicePersonId: rows[0].id, businessId: rows[0].business_id, actions: ['open_service'] },
  });
}

export async function bookServicePerson(req, res, next) {
  try {
    await withNotificationTransaction((client, writer) =>
      reserveServicePerson(client, writer, req.user.sub, req.params.id));
    res.json({ booked: true });
  } catch (error) { next(error); }
}

export async function acceptServiceBooking(req, res, next) {
  try {
    const result = await query(`UPDATE business_service_people SET booking_accepted_at=clock_timestamp(), booking_expires_at=NULL
      WHERE id=$1 AND user_id=$2 AND status='booked' AND booking_accepted_at IS NULL
        AND booking_expires_at>clock_timestamp() RETURNING id, business_id, service_name`, [req.params.id, req.user.sub]);
    if (!result.rowCount) {
      await expirePendingBookings(pool, 'id=$1 AND user_id=$2', [req.params.id, req.user.sub]);
      return res.status(410).json({ message: 'This booking expired or is no longer waiting.' });
    }
    await logUserActivitySafe({
      businessId: result.rows[0].business_id,
      userId: req.user.sub,
      activityType: 'service_booking_accepted',
      entityType: 'service_person',
      entityId: result.rows[0].id,
      summary: `Accepted booking for ${result.rows[0].service_name}`,
    });
    res.json({ accepted: true });
  } catch (error) { next(error); }
}

export async function updateServicePersonStatus(req, res, next) {
  try {
    const { status, minutes, remainingSeconds } = req.body;
    if (!['present','absent','break','available'].includes(status)) return res.status(400).json({ message: 'Invalid service status.' });
    const duration = Math.max(1, Math.min(480, Number(minutes) || (status === 'break' ? 30 : 20)));
    const mapped = status === 'present' ? 'busy' : status;
    if (status === 'available') {
      const completed = await query(
        `UPDATE business_service_people SET status='available', status_until=NULL, customer_id=NULL,
         booking_expires_at=NULL, booking_accepted_at=NULL WHERE id=$1 AND user_id=$2 AND accepted_at IS NOT NULL
         AND status IN ('busy','absent','break')
         RETURNING id,business_id,service_name,status,status_until`, [req.params.id, req.user.sub]);
      if (!completed.rowCount) return res.status(404).json({ message: 'Service person not found.' });
      await logUserActivitySafe({
        businessId: completed.rows[0].business_id,
        userId: req.user.sub,
        activityType: 'service_session_completed',
        entityType: 'service_person',
        entityId: completed.rows[0].id,
        summary: `Marked ${completed.rows[0].service_name} available`,
      });
      return res.json({ servicePerson: completed.rows[0] });
    }
    if (status === 'present') {
      await finishExpired('user_id', req.user.sub);
      const seconds = Math.max(1, Math.min(28_800, Number(remainingSeconds) || duration * 60));
      const started = await query(
        `UPDATE business_service_people SET status='busy', status_until=statement_timestamp()+($1::int * INTERVAL '1 second'),
         service_started_at=CASE WHEN status='booked' THEN statement_timestamp() ELSE service_started_at END,
         booking_expires_at=NULL WHERE id=$2 AND user_id=$3
         AND accepted_at IS NOT NULL AND ((status='booked' AND booking_accepted_at IS NOT NULL)
           OR (status='busy' AND status_until > statement_timestamp()))
         RETURNING id,status,status_until`, [seconds, req.params.id, req.user.sub]);
      if (!started.rowCount) return res.status(409).json({ message: 'Accept the customer booking before marking them present.' });
      return res.json({ servicePerson: started.rows[0] });
    }
    const until = ['present','break'].includes(status) ? new Date(Date.now() + duration * 60000) : null;
    const result = await query(
      `UPDATE business_service_people SET status=$1, status_until=$2,
       customer_id=CASE WHEN $1 IN ('available','absent') THEN NULL ELSE customer_id END,
       booking_expires_at=CASE WHEN $1 IN ('available','absent','busy') THEN NULL ELSE booking_expires_at END,
       booking_accepted_at=CASE WHEN $1 IN ('available','absent') THEN NULL ELSE booking_accepted_at END
       WHERE id=$3 AND user_id=$4 AND accepted_at IS NOT NULL AND status IN ('available','break','absent')
       RETURNING id,status,status_until`, [mapped, until, req.params.id, req.user.sub]);
    if (!result.rowCount) return res.status(404).json({ message: 'Service person not found.' });
    res.json({ servicePerson: result.rows[0] });
  } catch (error) { next(error); }
}

registerNotificationResponseHandler('service_person_invitation', async (notification, decision, client) => {
  const result = await client.query(
    `UPDATE business_service_people SET accepted_at=CASE WHEN $1='accept' THEN NOW() ELSE NULL END,
     status=CASE WHEN $1='accept' THEN 'available' ELSE 'absent' END WHERE id=$2 AND user_id=$3 AND status='pending'`,
    [decision, notification.data?.servicePersonId, notification.user_id],
  );
  if (!result.rowCount) throw Object.assign(new Error('This invitation is no longer pending.'), { status: 409 });
});
