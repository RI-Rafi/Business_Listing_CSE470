import { query } from '../../config/database.js';
import { registerNotificationResponseHandler, withNotificationTransaction } from '../notifications/notification.service.js';

async function isOwner(businessId, userId) {
  const result = await query('SELECT id FROM businesses WHERE id=$1 AND owner_id=$2', [businessId, userId]);
  return result.rowCount > 0;
}

export async function listMyServicePeople(req, res, next) {
  try {
    const result = await query(`SELECT sp.id,sp.service_name,sp.seat_number,sp.status,sp.status_until,sp.accepted_at,b.id AS business_id,b.name AS business_name,b.category,b.city FROM business_service_people sp JOIN businesses b ON b.id=sp.business_id WHERE sp.user_id=$1 ORDER BY sp.created_at DESC`, [req.user.sub]);
    res.json({ data: result.rows });
  } catch (error) { next(error); }
}

export async function getServicePeople(req, res, next) {
  try {
    const rows = await query(
      `UPDATE business_service_people SET status='available', customer_id=NULL, status_until=NULL
       WHERE business_id=$1 AND status IN ('busy','break') AND status_until <= NOW()`, [req.params.businessId]);
    const result = await query(
      `SELECT sp.id, sp.service_name, sp.seat_number, sp.status, sp.status_until,
              u.full_name AS name, (sp.user_id=$2::uuid) AS is_self,
              (sp.status='booked' AND sp.customer_id=$2::uuid) AS booked_by_me,
              CASE WHEN b.owner_id=$2::uuid THEN u.email ELSE NULL END AS email
       FROM business_service_people sp JOIN businesses b ON b.id=sp.business_id JOIN users u ON u.id=sp.user_id
       WHERE sp.business_id=$1 AND (sp.accepted_at IS NOT NULL OR b.owner_id=$2::uuid OR sp.user_id=$2::uuid) ORDER BY sp.seat_number NULLS LAST, sp.created_at`,
      [req.params.businessId, req.user?.sub || null]);
    const config = await query('SELECT service_person_required AS required, service_seat_count AS "seatCount" FROM businesses WHERE id=$1', [req.params.businessId]);
    res.json({ data: result.rows, settings: config.rows[0] || { required: false, seatCount: 0 } });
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
    const { serviceName, email, seatNumber = null } = req.body;
    if (!await isOwner(req.params.businessId, req.user.sub)) return res.status(404).json({ message: 'Business not found.' });
    if (typeof serviceName !== 'string' || !serviceName.trim()) return res.status(400).json({ message: 'Add a service person name.' });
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
        `INSERT INTO business_service_people (business_id,user_id,service_name,seat_number)
         VALUES ($1,$2,$3,$4) ON CONFLICT (business_id,user_id) DO UPDATE SET service_name=EXCLUDED.service_name, seat_number=EXCLUDED.seat_number, accepted_at=NULL, status='pending'
         RETURNING id`, [req.params.businessId, user.rows[0].id, serviceName.trim().slice(0,100), seatNumber]);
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
         status=CASE WHEN accepted_at IS NULL THEN 'available' ELSE status END WHERE id=$1 AND user_id=$2 RETURNING id`,
        [req.params.id, req.user.sub],
      );
      if (!result.rowCount) throw Object.assign(new Error('Service invitation not found.'), { status: 404 });
      if (updated.rowCount) writer.changed(req.user.sub);
    });
    res.json({ accepted: true });
  } catch (error) { next(error); }
}

export async function bookServicePerson(req, res, next) {
  try {
    await withNotificationTransaction(async (client, writer) => {
      const { rows } = await client.query(
        `UPDATE business_service_people SET status='booked', customer_id=$1, status_until=NULL
         WHERE id=$2 AND accepted_at IS NOT NULL AND status='available' AND user_id<>$1 RETURNING id,user_id,service_name`, [req.user.sub, req.params.id]);
      if (!rows.length) throw Object.assign(new Error('This service person is no longer available.'), { status: 409 });
      await writer.createNotification({
        userId: rows[0].user_id, type: 'service_booking', title: 'Customer booked your service',
        message: `A customer booked your ${rows[0].service_name} service. Mark them present when they arrive.`,
        data: { servicePersonId: rows[0].id },
      });
    });
    res.json({ booked: true });
  } catch (error) { next(error); }
}

export async function updateServicePersonStatus(req, res, next) {
  try {
    const { status, minutes } = req.body;
    if (!['present','absent','break','available'].includes(status)) return res.status(400).json({ message: 'Invalid service status.' });
    const duration = Math.max(1, Math.min(480, Number(minutes) || (status === 'break' ? 30 : 20)));
    const mapped = status === 'present' ? 'busy' : status;
    const until = ['present','break'].includes(status) ? new Date(Date.now() + duration * 60000) : null;
    const result = await query(
      `UPDATE business_service_people SET status=$1, status_until=$2,
       customer_id=CASE WHEN $1 IN ('available','absent') THEN NULL ELSE customer_id END
       WHERE id=$3 AND user_id=$4 RETURNING id,status,status_until`, [mapped, until, req.params.id, req.user.sub]);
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
