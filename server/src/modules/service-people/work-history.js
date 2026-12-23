import { query } from '../../config/database.js';
import { localDate, workReport } from './work-report.js';
import { paymentHistory, salaryBalance } from './salary.js';

// The shop and My Services refresh timers too. A history visit must also
// finish expired work, even if neither screen has been open since the job.
export async function finishExpired(column, id) {
  await query(
    `UPDATE business_service_people SET status='available'
     WHERE ${column}=$1 AND status='busy' AND status_until<=statement_timestamp()`, [id],
  );
}

export async function changeDuty(req, res) {
  const { duty } = req.validated.body;
  await finishExpired('user_id', req.user.sub);
  const result = await query(
    `UPDATE business_service_people sp SET duty_kind=$1
      FROM businesses b
      WHERE sp.id=$2 AND sp.user_id=$3 AND sp.accepted_at IS NOT NULL
        AND sp.status IN ('available','booked') AND b.id=sp.business_id
        AND (b.status='active' OR $1::text IS NULL)
        AND sp.duty_kind IS DISTINCT FROM $1
      RETURNING sp.duty_kind, sp.duty_started_at`,
    [duty, req.params.id, req.user.sub],
  );
  if (!result.rowCount) return res.status(409).json({ message: 'Check your assignment and current work status.' });
  res.json(result.rows[0]);
}

export async function setVisibility(req, res) {
  const result = await query(
    `UPDATE business_service_people SET history_public=$1
     WHERE id=$2 AND user_id=$3 AND accepted_at IS NOT NULL RETURNING history_public`,
    [req.validated.body.visible, req.params.id, req.user.sub],
  );
  if (!result.rowCount) return res.status(404).json({ message: 'Assignment not found.' });
  res.json(result.rows[0]);
}

export async function publicExperience(req, res) {
  // Only completed work, with no salary, contact, customer or shift details.
  const { rows } = await query(
    `SELECT b.name AS business, u.full_name AS name, sp.service_name AS role,
            w.work_type, w.service_name, w.started_at, COALESCE(w.worked_seconds,w.worked_minutes*60) AS seconds
       FROM business_service_people sp JOIN businesses b ON b.id=sp.business_id
       JOIN users u ON u.id=sp.user_id
       LEFT JOIN service_person_work_sessions w
         ON w.business_id=b.id AND w.service_person_user_id=sp.user_id
      WHERE sp.id=$1 AND sp.history_public AND sp.accepted_at IS NOT NULL AND b.status='active' AND u.is_active
      ORDER BY w.started_at DESC`, [req.params.id],
  );
  if (!rows.length) return res.status(404).json({ message: 'This service history is private or unavailable.' });
  const { name, business, role } = rows[0];
  const jobs = rows.filter(r => r.work_type === 'service').map(r => ({
    date: localDate(r.started_at), role: r.service_name || role, seconds: r.seconds,
  }));
  res.set('Cache-Control', 'no-store').json({
    name, business, role, jobs, seconds: rows.reduce((sum, row) => sum + row.seconds, 0),
  });
}

// Include former staff with recorded work, even after a seat is freed.
async function records(id, owner) {
  const scope = owner ? 'business_id' : 'user_id';
  await finishExpired(scope, id);
  const { rows: people } = await query(
    `WITH staff AS (
       SELECT business_id, user_id FROM business_service_people WHERE ${scope}=$1 AND accepted_at IS NOT NULL
       UNION
       SELECT business_id, service_person_user_id FROM service_person_work_sessions
       WHERE ${owner ? 'business_id' : 'service_person_user_id'}=$1
     )
     SELECT statement_timestamp() AS as_of,b.id AS business_id,b.name AS business,b.status AS business_status,
            u.id AS user_id,u.full_name AS name,sp.id,sp.service_name AS role,sp.accepted_at,
            sp.status,sp.duty_kind,sp.duty_started_at,sp.service_started_at,sp.booking_accepted_at,
            ${owner ? 'u.email,sp.hourly_wage' : 'sp.history_public'}
       FROM staff s JOIN users u ON u.id=s.user_id JOIN businesses b ON b.id=s.business_id
       LEFT JOIN business_service_people sp ON sp.business_id=s.business_id AND sp.user_id=s.user_id
         AND sp.accepted_at IS NOT NULL
       ORDER BY b.name,u.full_name`, [id],
  );
  const { rows: sessions } = await query(
    `SELECT business_id,service_person_user_id,started_at,ended_at,worked_minutes,worked_seconds,
            service_name,work_type,booking_accepted_at ${owner ? ',hourly_wage,customer_name' : ''}
       FROM service_person_work_sessions
      WHERE ${owner ? 'business_id' : 'service_person_user_id'}=$1 ORDER BY started_at DESC`, [id],
  );
  const payments = await paymentHistory(id, owner);
  return people.map(person => {
    const now = person.as_of;
    const work = sessions.filter(row => row.service_person_user_id === person.user_id && row.business_id === person.business_id);
    const role = person.role || work[0]?.service_name || 'Service person';
    const serving = person.status === 'busy';
    const started = serving ? person.service_started_at : person.duty_started_at;
    const finishedSeconds = work.reduce((sum, row) => sum + (row.worked_seconds ?? row.worked_minutes * 60), 0);
    if (started) {
      work.unshift({
        active: true, work_type: serving ? 'service' : person.duty_kind, service_name: role,
        booking_accepted_at: serving ? person.booking_accepted_at : null,
        started_at: started, ended_at: now, worked_seconds: Math.max(0, Math.floor((now - started) / 1000)),
        hourly_wage: person.hourly_wage,
      });
    }
    const receipts = payments.filter(p => p.worker_id === person.user_id && p.business_id === person.business_id);
    const report = workReport(work, now, owner, receipts.map(p => p.work_month));
    for (const month of report.months) {
      month.payments = receipts.filter(p => p.work_month === month.key);
      if (owner) month.salary = salaryBalance(month.completedPay, month.payments);
    }
    return { ...person, role, finishedSeconds, ...report };
  });
}

export async function myHistory(req, res) {
  res.set('Cache-Control', 'private, no-store').json({ data: await records(req.user.sub, false) });
}

export async function employeeRecords(req, res) {
  const { businessId } = req.params;
  const { rows: [business] } = await query(
    `SELECT b.name FROM businesses b JOIN users u ON u.id=b.owner_id
      WHERE b.id=$1 AND b.owner_id=$2 AND u.is_active`, [businessId, req.user.sub],
  );
  if (!business) return res.status(404).json({ message: 'Business not found.' });
  res.set('Cache-Control', 'private, no-store').json({ business: business.name, data: await records(businessId, true) });
}
