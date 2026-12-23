import { useState } from 'react';
import { apiRequest } from '../../../api/http.js';
import HourlyRateInput from './HourlyRateInput.jsx';

export default function StaffInvitation({ businessId, category, ownerEmail, people, current, reload }) {
  const path = `/businesses/${businessId}/service-people`;
  const [draft, setDraft] = useState(null);
  const [settingsMessage, setSettingsMessage] = useState(null);
  const [result, setResult] = useState(null);
  const [pending, setPending] = useState('');
  const [form, setForm] = useState({
    serviceName: /salon|saloon|haircut/i.test(category) ? 'Hair Dresser' : '',
    email: '', seatNumber: null, serviceDurationMinutes: 20, hourlyWage: 0,
  });
  const settings = draft || current;
  const changed = settings.seatCount === '' || Number(settings.seatCount) !== current.seatCount || settings.required !== current.required;
  const email = form.email.trim().toLowerCase();
  const self = email && email === ownerEmail?.trim().toLowerCase();
  const highestSeat = Math.max(0, ...people.map(person => Number(person.seat_number)));
  // Use saved seats only. The server checks whether the same account can be invited again.
  const seats = Array.from({ length: current.seatCount }, (_, i) => i + 1);
  function occupied(seat) {
    return people.some(person => Number(person.seat_number) === seat && person.email?.toLowerCase() !== email);
  }
  const selected = seats.includes(form.seatNumber) && !occupied(form.seatNumber);
  const hint = changed ? 'Save the seat settings above before sending an invitation.'
    : !seats.length ? 'Set and save a seat limit above to enable invitations.'
    : seats.every(occupied) ? 'All seats are taken. To add a new person, increase the limit and save it first.'
    : !selected ? 'Choose an available seat to enable Send invitation.' : '';

  function editSettings(fields) {
    setDraft({ ...settings, ...fields });
    setSettingsMessage(null);
    setResult(null);
  }
  function edit(fields) {
    setForm({ ...form, ...fields });
    setResult(null);
  }

  async function saveSettings(event) {
    event.preventDefault();
    if (pending) return;
    setPending('settings');
    setSettingsMessage(null);
    try {
      await apiRequest(path + '/config', { method: 'PUT', body: JSON.stringify({ ...settings, seatCount: Number(settings.seatCount) }) });
      await reload();
      setDraft(null);
      setSettingsMessage({ text: 'Seat settings saved.' });
    } catch (err) { setSettingsMessage({ error: true, text: err.message }); }
    finally { setPending(''); }
  }

  async function invite(event) {
    event.preventDefault();
    if (pending || hint || self) return;
    setPending('invite');
    setResult(null);
    try {
      await apiRequest(path, { method: 'POST', body: JSON.stringify({ ...form, email }) });
      setResult({ text: `Invitation sent to ${email}. They can accept in My Services or Notifications.` });
      setForm({ ...form, email: '', seatNumber: null });
      await reload();
    } catch (err) {
      setResult({ error: true, text: err.message });
      await reload();
    } finally { setPending(''); }
  }

  return <>
    <form className="service-person-config" onSubmit={saveSettings}>
      <h3>Service availability settings</h3>
      <label><input type="checkbox" checked={settings.required} disabled={!!pending}
        onChange={e => editSettings({ required: e.target.checked })} /> Service person required</label>
      <label>Maximum service person seats
        <input type="number" required min={Math.max(highestSeat, settings.required ? 1 : 0)} max="100"
          value={settings.seatCount} disabled={!!pending} onChange={e => editSettings({ seatCount: e.target.value })} />
      </label>
      <small>Saved limit · {current.seatCount}{highestSeat > 0 && ` · Seat ${highestSeat} is already in use.`}</small>
      <button className="button button-small" disabled={!!pending}>{pending === 'settings' ? 'Saving…' : 'Save settings'}</button>
      <Feedback message={settingsMessage} />
    </form>
    <form className="service-person-config" onSubmit={invite}>
      <h3>Appoint service person</h3>
      <label>Service name
        <input required value={form.serviceName} disabled={!!pending} onChange={e => edit({ serviceName: e.target.value })} />
      </label>
      <label>Service person’s account email
        <input required type="email" autoComplete="off" value={form.email} disabled={!!pending}
          aria-invalid={!!self} onChange={e => edit({ email: e.target.value })} />
      </label>
      {self ? <p className="form-error" role="alert">This is your own account. Enter the service person’s registered email.</p>
        : <small>The invitation goes to their Local Listing account, inside the app.</small>}
      <label>Default service duration (minutes)
        <input type="number" required min="1" max="480" value={form.serviceDurationMinutes} disabled={!!pending}
          onChange={e => edit({ serviceDurationMinutes: e.target.value })} />
      </label>
      <HourlyRateInput value={form.hourlyWage} disabled={!!pending} onChange={hourlyWage => edit({ hourlyWage })} />
      <fieldset className="service-seat-picker" disabled={!!pending || changed}>
        <legend>Appoint service person’s seat</legend>
        <div>{seats.map(seat => <button type="button" key={seat} className="category-tab"
          aria-pressed={selected && form.seatNumber === seat} disabled={occupied(seat)}
          onClick={() => edit({ seatNumber: seat })}>Seat {seat}{occupied(seat) && ' · assigned'}</button>)}</div>
      </fieldset>
      {hint && !result && <small>{hint}</small>}
      <button className="button button-small" disabled={!!pending || !!self || !!hint}>
        {pending === 'invite' ? 'Sending…' : 'Send invitation'}
      </button>
      <Feedback message={result} />
    </form>
  </>;
}

function Feedback({ message }) {
  if (!message) return null;
  return message.error ? <p className="form-error" role="alert">{message.text}</p>
    : <p className="form-success" role="status">{message.text}</p>;
}
