import { useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../../../api/http.js';
import { timeLabel } from './WorkMonths.jsx';

export default function WorkControls({ person, clock, reload }) {
  const [minutes, setMinutes] = useState(person.service_duration_minutes || 20);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const left = Math.max(0, Math.ceil((Date.parse(person.status_until) - clock) / 1000));
  const serving = person.status === 'busy';
  const booked = person.status === 'booked';
  const duty = person.duty_kind;

  async function act(action, body) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await apiRequest(`/service-people/${person.id}/${action}`, {
        method: body ? 'PATCH' : 'POST', body: JSON.stringify(body),
      });
    } catch (err) { setError(err.message); }
    finally { await reload(); setBusy(false); }
  }
  function updateTimer(seconds) {
    return act('status', seconds > 0 ? { status: 'present', remainingSeconds: seconds } : { status: 'available' });
  }

  return <div className="work-duty">
    {error && <p className="form-error" role="alert">{error}</p>}
    {booked && <div className="work-actions">
      {person.booking_accepted_at
        ? <button className="button button-small" disabled={busy} onClick={() => act('status', { status: 'present', minutes })}>Customer present</button>
        : <button className="button button-small" disabled={busy} onClick={() => act('booking/accept')}>Accept booking</button>}
    </div>}
    {serving ? <>
      <div className="service-timer">
        <button type="button" aria-label="Reduce timer by 2 minutes" disabled={busy} onClick={() => updateTimer(left - 120)}>−</button>
        <strong className="service-timer-display">{String(Math.floor(left / 60)).padStart(2, '0')}:{String(left % 60).padStart(2, '0')}</strong>
        <button type="button" aria-label="Add 2 minutes" disabled={busy} onClick={() => updateTimer(left + 120)}>+</button>
        <label className="service-timer-manual">Minutes
          <input type="number" min="1" max="480" value={minutes} onChange={e => setMinutes(e.target.value)} />
        </label>
        <button className="category-tab" disabled={busy || minutes < 1 || minutes > 480} onClick={() => updateTimer(Number(minutes) * 60)}>Set timer</button>
        <button className="category-tab" disabled={busy} onClick={() => updateTimer(0)}>Completed</button>
      </div>
      {duty && <small>Your {duty === 'store' ? 'store' : 'sales'} clock resumes when this service ends.</small>}
    </> : person.status === 'available' || booked ? <>
      <strong>{duty ? (duty === 'store' ? 'At the store' : 'Selling products') + ' since ' + timeLabel(person.duty_started_at) : 'Off the clock'}</strong>
      <div className="work-actions">
        <button className="category-tab" aria-pressed={duty === 'store'} disabled={busy || duty === 'store'}
          onClick={() => act('duty', { duty: 'store' })}>{duty ? 'At the store' : 'Clock in at store'}</button>
        <button className="category-tab" aria-pressed={duty === 'selling'} disabled={busy || duty === 'selling'}
          onClick={() => act('duty', { duty: 'selling' })}>Selling products</button>
        {duty && <button className="button button-small" disabled={busy} onClick={() => act('duty', { duty: null })}>Clock out</button>}
      </div>
      <small>Use one activity at a time. Clock out for breaks or when you leave. The clock keeps running after you close this page.</small>
    </> : <button className="category-tab" disabled={busy} onClick={() => act('status', {status: 'available'})}>Mark available</button>}
    <div className="work-actions"><Link className="text-link" to="/services/history">View my service history →</Link></div>
  </div>;
}
