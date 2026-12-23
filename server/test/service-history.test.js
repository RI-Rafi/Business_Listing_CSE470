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
  const running = workReport([{ ...rows[0], active: true }], now, true);
  assert.deepEqual(running.months.map(m => [m.pay, m.completedPay]), [[6000,0], [6000,0]]);
  assert.doesNotMatch(JSON.stringify(workReport(rows, now)), /"pay"|"customer"|"rate"/);
  assert.deepEqual(workReport([], '2027-01-01').months.map(m => m.key), ['2027-01','2026-12']);
});

test('short shifts keep their original rates and accumulate before daily rounding', () => {
  const now = '2026-12-23T12:00:00Z';
  const sessions = [
    { started_at: '2026-12-23T08:04:31Z', worked_seconds: 10, hourly_wage: '0.06', work_type: 'store' },
    { started_at: '2026-12-23T08:04:42Z', worked_seconds: 6, hourly_wage: '0.06', work_type: 'selling' },
  ];
  const month = () => workReport(sessions, now, true).months[0];
  assert.equal(month().seconds, 16);
  assert.equal(month().completedPay, 0);
  // Each period on its own rounds to zero. Together they earn one poisha.
  sessions.push({ started_at: '2026-12-23T09:00:00Z', worked_seconds: 75, hourly_wage: '0.23', work_type: 'store' });
  assert.equal(month().completedPay, 1);
});

test('service invitations, shifts, bookings, owner pay and public experience', {
  skip: process.env.SERVICE_HISTORY_TEST_DB !== '1',
}, async t => {
  process.env.JWT_SECRET = randomUUID();
  process.env.SSLCOMMERZ_STORE_ID = 'test';
  process.env.SSLCOMMERZ_STORE_PASSWORD = 'test-password';
  process.env.SSLCOMMERZ_IS_SANDBOX = 'true';
  process.env.SERVER_PUBLIC_URL = 'https://api.example.com';
  const { pool } = await import('../src/config/database.js');
  const app = (await import('../src/app.js')).default;
  const db = await pool.connect();
  t.after(async () => {
    try { await db.query('ROLLBACK'); }
    finally { db.release(true); await pool.end(); }
  });
  await db.query('BEGIN; SET LOCAL search_path=pg_temp');
  // Session validation reads this table even for users who never reset a password.
  await db.query('CREATE TEMP TABLE account_password_security (user_id uuid PRIMARY KEY, session_version integer DEFAULT 0)');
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
  const salaries = await readFile(new URL('../../database/migrations/021_salary_payments.sql', import.meta.url), 'utf8');
  await db.query(salaries.replace('BEGIN;', '').replace('COMMIT;', '').replace('CREATE TABLE', 'CREATE TEMP TABLE'));
  const demos = await readFile(new URL('../../database/migrations/022_salary_demos.sql', import.meta.url), 'utf8');
  await db.query(demos.replace('BEGIN;', '').replace('COMMIT;', '').replace('CREATE TABLE', 'CREATE TEMP TABLE'));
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
      ($1,'Salon','salon','Salon','active',0),($2,'Books','books','Books','active',2) RETURNING id`,
    [owner,customer])).rows.map(r => r.id);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const http = globalThis.fetch;
  async function api(user, path, method='GET', body, expected=200) {
    const response = await http(`http://127.0.0.1:${server.address().port}/api${path}`, {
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
  const self = await api(owner, staff, 'POST', { ...assignment, email: 'OWNER@example.com' }, 400);
  assert.match(self.message, /another account/);
  assert.match((await api(owner, staff, 'POST', assignment, 400)).message, /seat limit/);
  assert.equal((await db.query('SELECT * FROM notifications')).rowCount, 0);
  await api(owner, staff + '/config', 'PUT', { required: false, seatCount: 2 });
  assert.equal((await api(owner, staff)).settings.seatCount, 2);
  await api(owner, staff, 'POST', assignment, 201);
  const id = (await api(owner, staff)).data[0].id;
  const invitations = await db.query("SELECT user_id, data FROM notifications WHERE type='service_person_invitation'");
  assert.equal(invitations.rowCount, 1);
  assert.equal(invitations.rows[0].user_id, worker);
  assert.equal(invitations.rows[0].data.servicePersonId, id);
  assert.equal((await api(worker, '/service-people/mine')).data[0].status, 'pending');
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
  await t.test('salary payments use completed work, stay private and verify the sandbox once', async () => {
    const month = '2025-09';
    const worked = () => db.query(
      `INSERT INTO service_person_work_sessions
        (business_id,service_person_user_id,customer_name,started_at,ended_at,worked_minutes,worked_seconds,hourly_wage,work_type)
       VALUES ($1,$2,'','2025-09-10 13:00+06','2025-09-10 13:30+06',30,1800,120,'store')`, [shop, worker]);
    await worked();
    const url = '/payments/salary';
    const record = async () => (await api(owner, employees)).data[0].months.find(m => m.key === month);
    const salary = { businessId: shop, workerId: worker, month, expectedEarned: 6000, expectedAmount: 6000 };
    const cash = { ...salary, method: 'cash', confirmed: true, total: '0.01' };
    const pay = (body, status=201, user=owner) => api(user, url, 'POST', body, status);
    assert.equal((await record()).salary.due, 6000);
    await pay(cash, 401, null);
    await pay(cash, 404, worker);
    await pay(cash, 404, customer);
    await pay({ ...cash, workerId: customer }, 409);
    await pay({ ...cash, expectedAmount: 1 }, 409);
    await pay({ ...cash, confirmed: false }, 400);
    await pay({ ...cash, method: 'cod' }, 400);
    const demo = outcome => ({ ...salary, method: 'demo', demo: { channel: 'Nagad', outcome } });
    const example = { businessId:shop, workerId:worker, month:'2025-08', amount:50025,
      demo:{ channel:'bKash', outcome:'simulated' } };
    const simulate = (patch = {}, status=201, user=owner) =>
      api(user, url+'/demo', 'POST', { ...example, ...patch }, status);
    await simulate({},403); // Sandbox credentials are configured.
    await pay(demo('simulated'), 409);
    const billing = { phone:'01700000000', address:'Road 10', city:'Dhaka', postcode:'1212' };
    const gateway = { ...salary, method: 'sslcommerz', billing };
    let init, validation;
    t.mock.method(globalThis, 'fetch', async (address, options) => {
      const endpoint = new URL(address);
      assert.equal(endpoint.origin, 'https://sandbox.sslcommerz.com');
      if (endpoint.pathname === '/gwprocess/v4/api.php') {
        init = Object.fromEntries(options.body);
        return Response.json({ status:'SUCCESS', GatewayPageURL:endpoint.origin + '/pay' });
      }
      assert.equal(endpoint.pathname, '/validator/api/validationserverAPI.php');
      return Response.json(validation);
    });
    const first = await pay(gateway);
    assert.equal(init.shipping_method,'NO');
    assert.equal(init.total_amount,'60.00');
    assert.equal(init.cus_email,'owner@example.com');
    assert.equal(init.success_url,'https://api.example.com/api/payments/salary/success');
    await pay(cash,409);
    await api(worker, url+'/'+first.id+'/cancel','POST',undefined,409);
    await api(owner, url+'/'+first.id+'/cancel','POST');
    await pay(gateway);
    const callback = async (action, expected) => {
      const response = await http('http://127.0.0.1:'+server.address().port+'/api'+url+'/'+action, {
        method:'POST', redirect:'manual', body:new URLSearchParams({tran_id:init.tran_id,val_id:'test-val'}),
      });
      assert.equal(response.status,expected);
      if (expected === 303) assert.ok(response.headers.get('location').includes(employees+'?person='+worker+'&month='+month));
    };
    validation = { status:'VALID', amount:'59.00', currency:'BDT', val_id:'test-val', tran_id:init.tran_id };
    await callback('ipn',400);
    assert.equal((await record()).payments[0].status,'pending');
    validation.amount = '60.00';
    await callback('ipn',200);
    await callback('success',303);
    await callback('cancel',303);
    assert.equal((await record()).salary.onlineDue,0);
    assert.equal((await record()).salary.due,6000);
    const notifications = async () => (await db.query("SELECT * FROM notifications WHERE type='salary_payment'")).rows;
    assert.deepEqual((await notifications()).map(n=>n.user_id),[worker]);
    await pay(cash);
    await pay(cash,409);
    assert.equal((await record()).salary.due,0);
    await worked();
    await pay(cash,409); // A stale form has the same amount but an older earned total.
    const { env } = await import('../src/config/env.js');
    env.NODE_ENV = 'development';
    env.SSLCOMMERZ_STORE_ID = '';
    salary.expectedEarned = 12000;
    await pay(demo('paid'),400);
    for (const outcome of ['failed','cancelled','simulated']) {
      assert.equal((await pay(demo(outcome))).status,outcome);
    }
    await pay(demo('simulated'),409);
    assert.equal((await record()).salary.due,6000);
    await pay({ ...cash, expectedEarned:12000 });
    const paid = await record();
    assert.equal(paid.salary.paid,12000);
    assert.equal(paid.salary.due,0);
    assert.equal((await notifications()).length,4);
    const personal = (await history()).data.find(p => p.business_id === shop).months.find(m => m.key === month);
    assert.equal(personal.payments.length,4);
    assert.doesNotMatch(JSON.stringify(personal), /"earned"|"salary"|"rate"|"pay"|"failed"|"cancelled"/);
    await simulate({},401,null);
    await simulate({},404,worker);
    await simulate({},404,customer);
    await simulate({ workerId:customer },404);
    for (const amount of [0, -1, 0.5, 50000001]) await simulate({ amount },400);
    await simulate({ demo:{ channel:'Cash salary', outcome:'paid' } },400);
    env.NODE_ENV = 'production';
    await simulate({},403);
    env.NODE_ENV = 'development';
    const actualCount = async () => (await db.query('SELECT id FROM salary_payments')).rowCount;
    const beforeDemo = await actualCount();
    await simulate({ demo:{ channel:'Visa', outcome:'failed' } });
    await simulate({ demo:{ channel:'Visa', outcome:'cancelled' } });
    const custom = await simulate();
    assert.equal(custom.status,'simulated');
    await simulate({ demo:{ channel:'Cash salary', outcome:'simulated' } });
    assert.equal(await actualCount(),beforeDemo);
    const empty = (await api(owner, employees)).data[0].months.find(m => m.key === example.month);
    assert.equal(empty.payments.length,4);
    assert.ok(empty.payments.every(p => p.custom_demo && p.total === '500.25'));
    assert.deepEqual([empty.seconds, empty.completedPay, empty.salary.paid, empty.salary.due],[0,0,0,0]);
    const demoReceipts = (await history()).data.find(p=>p.business_id===shop).months.find(m=>m.key===example.month);
    assert.equal(demoReceipts.payments.length,2);
    assert.ok(demoReceipts.payments.every(p=>p.status==='simulated' && p.custom_demo));
    assert.equal((await notifications()).length,6);
    await pay({ ...cash, month:example.month, expectedEarned:50025, expectedAmount:50025 },409);
    const current = (await api(owner, employees)).data[0].months[0];
    await simulate({month: current.key});
    assert.deepEqual((await api(owner, employees)).data[0].months[0].salary, current.salary);
    assert.doesNotMatch(JSON.stringify(await api(null,me+'/experience')), /payments|salary|earned|rate|paid/);
  });
  await api(worker,me+'/visibility','PATCH',{visible:false});
  await api(null,me+'/experience','GET',undefined,404);
  await api(owner,staff+'/'+id,'DELETE');
  assert.equal((await api(owner,employees)).data[0].jobs,1);
  assert.equal((await history()).data.find(r=>r.business_id===shop).jobs,1);
  const salariesPath = '/payments/salary/mine';
  await api(null, salariesPath, 'GET', undefined, 401);
  assert.deepEqual((await api(owner, salariesPath+'?workerId='+worker)).data, []);
  const receipts = (await api(worker, salariesPath)).data;
  assert.equal(receipts.length, 7);
  assert.ok(receipts.every(p => p.business === 'Salon' && p.name === 'Staff' && p.worker_id === worker));
  assert.equal(receipts.filter(p => p.status === 'paid').length, 2);
  assert.equal(receipts.filter(p => p.status === 'simulated').length, 5);
  assert.ok(receipts.every((p, i) => i === 0 || p.updated_at <= receipts[i - 1].updated_at));
  assert.doesNotMatch(JSON.stringify(receipts), /"earned"|hourly_wage|gateway_|"failed"|"cancelled"/);
});
