import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { apiRequest } from '../../../api/http.js';
import { ContactFields, DemoMethods } from '../../payments/PaymentFields.jsx';
import { methodLabel, money, PaymentStatus } from '../../payments/PaymentSummary.jsx';

const dateTime = value => new Date(value).toLocaleString('en-GB', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Dhaka',
});
const messages = {
  paid: 'Cash salary recorded. The worker has been notified.',
  simulated: 'Simulation successful. No money moved. Cash is still due.',
  failed: 'Payment failed. The salary balance is unchanged.',
  cancelled: 'Payment cancelled. The salary balance is unchanged.',
};

function zeroBalanceReason(month) {
  const entries = month.days.flatMap(day => day.entries);
  const completed = entries.filter(entry => entry.completed && entry.seconds > 0);
  if (!completed.length) {
    return entries.some(entry => !entry.completed)
      ? 'Finish the current work period and refresh to see the amount due.'
      : 'No completed work time this month.';
  }
  if (!completed.some(entry => Number(entry.rate) > 0)) {
    return 'These hours were recorded at ৳0 per hour. Set a positive rate for future work.';
  }
  return 'Daily pay rounds to ৳0.00 at the recorded rates. Payment becomes available at ৳0.01. Open the daily record to see the rates.';
}

function SalaryCheckout({ person, month, period, onSaved }) {
  const dialog = useRef(null);
  const [customDemo, setCustomDemo] = useState(false);
  const [demoEarnings, setDemoEarnings] = useState('500');
  const [online, setOnline] = useState(false);
  const [channel, setChannel] = useState('bKash');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const { paid, due, onlineDue, onlineMode, onlineUnavailable } = month.salary;
  const pending = month.payments.find(payment => payment.status === 'pending');
  const method = online ? onlineMode : 'cash';
  const amount = customDemo ? Math.round(Number(demoEarnings) * 100) : online ? onlineDue : due;

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const target = { businessId: person.business_id, workerId: person.user_id, month: month.key };
    const outcome = event.nativeEvent.submitter?.value;
    if (customDemo) {
      return send('/payments/salary/demo', {
        ...target, amount, demo: { channel: online ? channel : 'Cash salary', outcome },
      });
    }
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    const body = {
      ...target,
      expectedEarned: month.completedPay, expectedAmount: amount, method,
      confirmed: fields.confirmed === 'on',
      demo: method === 'demo' ? { channel, outcome } : undefined,
      billing: method === 'sslcommerz' ? fields : undefined,
    };
    await send('/payments/salary', body);
  }

  async function send(path, body) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await apiRequest(path, { method: 'POST', body: JSON.stringify(body) });
      if (result.gatewayUrl) {
        window.location.assign(result.gatewayUrl);
        return;
      }
      dialog.current.close();
      setMessage(customDemo && result.status === 'simulated'
        ? `Simulated ${money(amount / 100)}. A demo receipt was sent to the worker. Actual wages are unchanged.`
        : messages[result.status]);
      onSaved();
    } catch (err) {
      dialog.current.close();
      setError(err.message);
      onSaved();
    } finally { setBusy(false); }
  }

  function open(useDemo) {
    setCustomDemo(useDemo);
    setOnline(useDemo);
    setError('');
    setMessage('');
    dialog.current.querySelector('form').reset();
    dialog.current.showModal();
  }

  return <>
    <div className="salary-summary">
      <h3>{period} · Salary</h3>
      <div className="salary-totals">
        <div><small>Completed work</small><strong>{money(month.completedPay / 100)}</strong></div>
        <div><small>Cash paid</small><strong>{money(paid / 100)}</strong></div>
        <div><small>Still due</small><strong>{money(due / 100)}</strong></div>
      </div>
      {month.completedPay > 0 && month.pay !== month.completedPay && <small>Ongoing work becomes payable when the work period ends.</small>}
      {pending ? <div className="work-actions">
        <span>Waiting for sandbox verification · {money(pending.total)}</span>
        <button className="category-tab" disabled={busy}
          onClick={() => send('/payments/salary/' + pending.id + '/cancel')}>Cancel sandbox payment</button>
      </div> : <div className="work-actions">
        {!due && paid > 0 ? <span className="payment-status is-paid">Paid in full</span> :
          <button className="button button-small" disabled={busy || !due} onClick={() => open(false)}
            aria-describedby={!due ? 'salary-unavailable' : undefined}>Pay salary</button>}
        {onlineMode === 'demo' && person.id &&
          <button className="category-tab" disabled={busy} onClick={() => open(true)}>Simulate salary</button>}
        {!due && !paid && <small id="salary-unavailable">{zeroBalanceReason(month)}</small>}
        {due > 0 && !onlineDue && <small>Simulation complete · Cash still due</small>}
      </div>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {message && <p className="salary-result" role="status">{message}</p>}
    </div>
    {createPortal(<dialog className="payment-panel salary-dialog" ref={dialog} aria-label={customDemo ? 'Simulate salary' : 'Pay salary'}
      onCancel={event => { if (busy) event.preventDefault(); }}>
      <form onSubmit={submit}>
        <p className="eyebrow">{person.business} · {period}</p>
        <h2>{customDemo ? 'Salary demo for ' : 'Pay '}{person.name}</h2>
        <p>{person.email}</p>
        {customDemo && <div className="delivery-fields salary-demo-amount">
          <label>Demo earnings (৳)
            <input type="number" inputMode="decimal" required min="0.01" max="500000" step="0.01"
              value={demoEarnings} disabled={busy} onChange={e => setDemoEarnings(e.target.value)} />
          </label>
          <small>Enter a test amount. Hours, actual earnings and cash due stay unchanged.</small>
        </div>}
        <fieldset className="payment-methods" disabled={busy}>
          <legend>Payment method</legend>
          <label>
            <input type="radio" name="method" checked={!online} onChange={() => setOnline(false)} />
            <span><strong>Cash salary</strong><small>{customDemo ? 'Simulate handing over cash.' : 'Record a cash payment already given to the worker.'}</small></span>
          </label>
          <label>
            <input type="radio" name="method" checked={online} disabled={!customDemo && !!onlineUnavailable} onChange={() => setOnline(true)} />
            <span><strong>SSLCommerz · Sandbox</strong>
              <small>{customDemo ? 'Local simulation only. No money will move.' : onlineUnavailable || 'Test payment only. No money moves and cash remains due.'}</small>
            </span>
          </label>
        </fieldset>
        {method === 'demo' && <DemoMethods channel={channel} setChannel={setChannel} />}
        {method === 'sslcommerz' && <>
          <h3>Owner billing details</h3>
          <ContactFields />
        </>}
        <div className="payment-line payment-total">
          <strong>{customDemo || online ? 'Test amount' : 'Salary due'}</strong><strong>{money(amount / 100)}</strong>
        </div>
        {!customDemo && online && onlineDue < due && <small>Only newly completed work is included in this test.</small>}
        {!customDemo && !online && <label className="salary-confirm"><input type="checkbox" required name="confirmed" />
          I have handed {money(amount / 100)} to {person.name} in cash.</label>}
        <div className="demo-actions">
          {customDemo || method === 'demo' ? <>
            <button className="button" disabled={busy} value="simulated">Simulate success</button>
            {online && <button className="category-tab" disabled={busy} value="failed">Simulate failure</button>}
            <button className="category-tab" disabled={busy} value="cancelled">Cancel payment</button>
          </> : <button className="button" disabled={busy}>
            {busy ? 'Processing…' : online ? 'Continue to SSLCommerz' : 'Record cash payment'}
          </button>}
          <button type="button" className="nav-signout" disabled={busy} onClick={() => dialog.current.close()}>Back</button>
        </div>
      </form>
    </dialog>, document.body)}
  </>;
}

function Receipt({ payment, person, period }) {
  const dialog = useRef(null);
  const simulated = payment.status === 'simulated';
  return <>
    <button className="category-tab" onClick={() => dialog.current.showModal()}>View receipt</button>
    {createPortal(<dialog ref={dialog} className="payment-panel salary-dialog salary-receipt" aria-label="Salary receipt">
      <p className="eyebrow">{person.business} · {period}</p>
      <h2>{simulated ? 'Simulated salary payment' : 'Cash salary receipt'}</h2>
      <p>{person.name} · {dateTime(payment.updated_at)} (Dhaka)</p>
      <div className="payment-line payment-total"><strong>{methodLabel(payment)}</strong><strong>{money(payment.total)}</strong></div>
      <p>{payment.custom_demo ? 'The owner entered this example amount. No money was transferred or deducted from wages.'
        : simulated ? 'Test only. No money was transferred.' : 'The business owner recorded this amount as paid in cash.'}</p>
      <small>Reference · {payment.id}</small>
      <div className="work-actions">
        <button className="button button-small" onClick={() => window.print()}>Print receipt</button>
        <button className="category-tab" onClick={() => dialog.current.close()}>Close</button>
      </div>
    </dialog>, document.body)}
  </>;
}

export function SalaryPaymentRow({ payment, period, person, showBusiness = false }) {
  return <div className="salary-payment">
    {showBusiness && <div><strong>{person.business}</strong><small>{period}</small></div>}
    <div><strong>{money(payment.total)}</strong> · {methodLabel(payment)}<small>{dateTime(payment.updated_at)}</small></div>
    <PaymentStatus payment={payment} />
    {['paid', 'simulated'].includes(payment.status) && <Receipt payment={payment} person={person} period={period} />}
  </div>;
}

export default function SalaryPayments({ month, period, person, onSaved }) {
  const payments = month.payments || [];
  return <>
    {month.salary && <SalaryCheckout person={person} month={month} period={period} onSaved={onSaved} />}
    {payments.length > 0 && <div className="salary-history">
      <h3>{period} · {month.salary ? 'Payment history' : 'My salary receipts'}</h3>
      {payments.map(p => <SalaryPaymentRow key={p.id} payment={p} person={person} period={period} />)}
    </div>}
  </>;
}
