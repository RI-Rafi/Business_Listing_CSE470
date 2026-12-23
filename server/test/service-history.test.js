import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import { workReport } from '../src/modules/service-people/work-report.js';

test('Dhaka month boundary, historical rates, daily rounding and privacy', () => {
  const start = '2026-11-30T17:30:00Z';
  const now = '2026-12-01T12:00:00Z';
  const rows = [
    { work_type: 'store', started_at: start, ended_at: '2026-11-30T18:30:00Z', worked_seconds: 3600, hourly_wage: '120.00' },
    { work_type: 'service', started_at: '2026-12-01T05:00:00Z', worked_minutes: 20, hourly_wage: '200.00', customer_name: 'Test' },
    { work_type: 'selling', started_at: '2026-12-01T08:00:00Z', worked_seconds: 1200, hourly_wage: '200.00' },
  ];
  const report = workReport(rows, now, true);
  assert.equal(report.seconds, 6000);
  assert.equal(report.jobs, 1);
  assert.deepEqual(report.months.map(m => [m.key, m.seconds, m.pay]), [['2026-12',4200,19333], ['2026-11',1800,6000]]);
  assert.equal(report.months[0].days[0].pay, 19333);
  assert.doesNotMatch(JSON.stringify(workReport(rows, now)), /"pay"|"customer"|"rate"/);
  assert.deepEqual(workReport([], '2027-01-01').months.map(m => m.key), ['2027-01','2026-12']);
});

test('service invitations, shifts, bookings, owner pay and public experience', {
  skip: process.env.SERVICE_HISTORY_TEST_DB !== '1',
}, async t => {
  process.env.JWT_SECRET = randomUUID();
  const { pool } = await import('../src/config/database.js');
  const app = (await import('../src/app.js')).default;
  const db = await pool.connect();
  t.after(async () => {
    try { await db.query('ROLLBACK'); }
    finally { db.release(true); await pool.end(); }
  });
  await db.query('BEGIN; SET LOCAL search_path=pg_temp');
  for (const table of ['businesses','business_service_people','service_person_work_sessions','users','notifications','user_activities']) {
    // Let 020 install its named partial index just once. LIKE INCLUDING ALL
    // otherwise copies the live index under a new, generated name.
    if (table === 'business_service_people') {
      await db.query(`CREATE TEMP TABLE business_service_people (
        LIKE public.business_service_people INCLUDING ALL EXCLUDING INDEXES,
        PRIMARY KEY (id), UNIQUE (business_id,user_id), UNIQUE (business_id,seat_number))`);
    } else await db.query(`CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING ALL)`);
  }
  const migration = await readFile(new URL('../../database/migrations/020_service_history.sql', import.meta.url), 'utf8');
  await db.query(migration.replace('BEGIN;', '').replace('COMMIT;', '')
    .replaceAll('record_completed_service_person_work()', 'pg_temp.record_completed_service_person_work()'));
  t.mock.method(pool, 'query', (sql, args) => db.query(sql, args));
  const tx = { BEGIN: 'SAVEPOINT action', COMMIT: 'RELEASE SAVEPOINT action', ROLLBACK: 'ROLLBACK TO SAVEPOINT action' };
  t.mock.method(pool, 'connect', async () => ({
    query: (sql, args) => db.query(tx[sql] || sql, args), release() {},
  }));

  const [owner, worker, customer] = (await db.query(
    `INSERT INTO users(full_name,email,password_hash) VALUES
      ('Owner','owner@example.com','x'),('Staff','staff@example.com','x'),('Buyer','buyer@example.com','x') RETURNING id`
  )).rows.map(r => r.id);
  const [shop, second] = (await db.query(
    `INSERT INTO businesses(owner_id,name,slug,category,status,service_seat_count) VALUES
      ($1,'Salon','salon','Salon','active',2),($2,'Books','books','Books','active',2) RETURNING id`,
    [owner,customer])).rows.map(r => r.id);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  async function api(user, path, method='GET', body, expected=200) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, headers: { 'Content-Type': 'application/json', ...(user && { Authorization: 'Bearer ' + jwt.sign({sub:user}, process.env.JWT_SECRET) }) },
      body: JSON.stringify(body),
    });
    const result = await response.json();
    assert.equal(response.status, expected, path + ' ' + JSON.stringify(result));
    return result;
  }
  const assignment = { serviceName:'Stylist',email:'staff@example.com',seatNumber:1,hourlyWage:120 };
  const path = '/businesses/' + shop;
  const staff = path + '/service-people';
  await api(owner, staff, 'POST', assignment, 201);
  const id = (await api(owner, staff)).data[0].id;
  const me = '/service-people/' + id;
  const employees = path + '/employees';
  const duty = (value, expected) => api(worker, me+'/duty','PATCH',{duty:value},expected);
  const history = () => api(worker,'/service-people/history');
  assert.equal((await api(owner, employees)).data.length, 0);
  await duty('store',409);
  await api(worker, me+'/accept','POST');
  await api(owner, staff, 'POST', assignment,409);
  await api(worker, employees,'GET',undefined,404);
  await api(customer, employees,'GET',undefined,404);
  await api(null, employees,'GET',undefined,401);
  await api(worker, staff+'/'+id+'/wage','PATCH',{hourlyWage:999},404);
  await api(null, me+'/experience','GET',undefined,404);
  await api(owner, me+'/visibility','PATCH',{visible:true},404);
  await duty('store');
  await duty('store',409);
  await api(owner,staff+'/'+id+'/wage','PATCH',{hourlyWage:400},409);
  await api(owner,staff+'/'+id,'DELETE',undefined,409);
  const other = (await db.query(`INSERT INTO business_service_people(business_id,user_id,service_name,accepted_at,status)
    VALUES ($1,$2,'Clerk',NOW(),'available') RETURNING id`,[second,worker])).rows[0];
  await db.query('SAVEPOINT overlap');
  await api(worker,'/service-people/'+other.id+'/duty','PATCH',{duty:'selling'},409);
  await db.query('ROLLBACK TO SAVEPOINT overlap');
  await db.query("UPDATE business_service_people SET duty_started_at=clock_timestamp()-interval '10 minutes' WHERE id=$1",[id]);
  await duty('selling');
  await api(customer,me+'/book','POST');
  await api(worker,me+'/booking/accept','POST');
  await api(worker,me+'/status','PATCH',{status:'present',minutes:10});
  const running = (await db.query('SELECT * FROM business_service_people WHERE id=$1',[id])).rows[0];
  assert.equal(running.duty_started_at,null);
  assert.equal(running.duty_kind,'selling');
  await duty(null,409);
  await db.query("UPDATE business_service_people SET service_started_at=statement_timestamp()-interval '7 minutes', status_until=statement_timestamp()-interval '2 minutes' WHERE id=$1",[id]);
  const result = await api(owner,employees);
  const employee = result.data[0];
  assert.equal(employee.email,'staff@example.com');
  assert.equal(employee.jobs,1);
  assert.ok(employee.seconds>=1020 && employee.seconds<1050, 'Timed seconds ' + employee.seconds);
  assert.ok(employee.months[0].pay>0);
  await duty(null);
  const completed = await db.query('SELECT * FROM service_person_work_sessions WHERE business_id=$1 ORDER BY created_at',[shop]);
  assert.equal(completed.rowCount,4);
  const job = completed.rows.find(r => r.work_type==='service');
  assert.equal(job.worked_seconds,300);
  assert.equal(job.customer_name,'Buyer');
  assert.equal(job.service_name,'Stylist');
  assert.ok(job.booking_accepted_at);
  const before = (await api(owner, employees)).data[0].months[0].pay;
  await api(owner,staff+'/'+id+'/wage','PATCH',{hourlyWage:240});
  const after = (await api(owner,employees)).data[0];
  assert.equal(after.months[0].pay,before);
  assert.equal(Number(after.hourly_wage),240);
  assert.equal((await api(owner,staff+'/'+id+'/statistics')).monthlyWage,before/100);
  assert.equal((await api(customer,'/businesses/'+second+'/employees')).data[0].seconds,0);
  const mine = await history();
  assert.doesNotMatch(JSON.stringify(mine), /"pay"|"customer"|"rate"|hourly_wage|Buyer/);
  assert.equal(mine.data.find(r=>r.id===id).jobs,1);
  await api(worker,me+'/visibility','PATCH',{visible:true});
  const experience = await api(null,me+'/experience');
  assert.equal(experience.jobs.length,1);
  assert.equal(experience.seconds,after.seconds);
  assert.doesNotMatch(JSON.stringify(experience), /"pay"|email|customer|hourly_wage|Buyer|started_at/);
  await api(worker,me+'/visibility','PATCH',{visible:false});
  await api(null,me+'/experience','GET',undefined,404);
  await api(owner,staff+'/'+id,'DELETE');
  assert.equal((await api(owner,employees)).data[0].jobs,1);
  assert.equal((await history()).data.find(r=>r.business_id===shop).jobs,1);
});
