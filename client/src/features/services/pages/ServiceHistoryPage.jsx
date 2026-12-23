import { useEffect, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { apiRequest } from '../../../api/http.js';
import WorkMonths, { dayLabel, elapsed, taka, timeLabel } from '../components/WorkMonths.jsx';
import ExperienceCard from '../components/ExperienceCard.jsx';
import HourlyRateInput from '../components/HourlyRateInput.jsx';

function CurrentWork({ person }) {
  if (!person.id) return <p>Former assignment</p>;
  const booking = person.status === 'booked' && person.booking_accepted_at;
  const task = person.status === 'busy' ? 'Serving a customer'
    : person.duty_kind === 'selling' ? 'Selling products' : person.duty_kind ? 'At the store' : 'Off the clock';
  return <p>{task} · {person.jobs} completed services · {elapsed(person.seconds)} worked
    {booking && <small>Booking accepted {dayLabel(booking)} at {timeLabel(booking)} · Waiting for customer</small>}
    {(person.status === 'busy' || person.duty_kind) &&
      <small>Includes ongoing work through {timeLabel(person.as_of)}. Refresh for the latest time.</small>}
  </p>;
}

function PersonalRecord({ person }) {
  const [visible, setVisible] = useState(person.history_public);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function toggle() {
    setBusy(true);
    setError('');
    try {
      const result = await apiRequest('/service-people/' + person.id + '/visibility', {
        method: 'PATCH', body: JSON.stringify({ visible: !visible }),
      });
      setVisible(result.history_public);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return <article className="work-panel personal-work">
    <ExperienceCard person={person} shareable />
    <div>
      <h2>{person.business}</h2>
      <CurrentWork person={person} />
      {person.id && <div className="work-privacy">
        <label><input type="checkbox" checked={visible} disabled={busy} onChange={toggle} />
          Public service history for this business</label>
        <small>{visible ? 'Public' : 'Private'} · Visitors can see your role, completed service dates, durations and total time only when this is public.</small>
        {visible && person.business_status === 'active' &&
          <Link className="text-link" to={`/experience/${person.id}`}>View public profile →</Link>}
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>}
      <WorkMonths person={person} />
    </div>
  </article>;
}

function Salary({ person, onSaved }) {
  const [rate, setRate] = useState(person.hourly_wage);
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const active = person.status === 'busy' || person.duty_kind;
  async function save(event) {
    event.preventDefault();
    setSaving(true);
    try {
      const result = await apiRequest(`/businesses/${person.business_id}/service-people/${person.id}/wage`, {
        method: 'PATCH', body: JSON.stringify({ hourlyWage: Number(rate) }),
      });
      setRate(result.hourlyWage);
      onSaved();
      setMessage('New rate saved for future work.');
    } catch (err) { setMessage(err.message); }
    finally { setSaving(false); }
  }

  return <section className="work-panel work-salary">
    <p className="eyebrow">Owner only · Salary</p>
    <h2>{person.name}</h2>
    <span>{person.role} · {person.email}</span>
    <CurrentWork person={person} />
    {person.id && <form onSubmit={save}>
      <HourlyRateInput value={rate} disabled={Boolean(active) || saving}
        onChange={value => { setRate(value); setMessage(''); }} />
      {active ? <small>Finish the current work period before changing the rate.</small> :
        <button className="category-tab" disabled={saving}>Save rate</button>}
      {message && <small role="status">{message}</small>}
      {!active && <small>Rate changes apply to future work only.</small>}
    </form>}
    <WorkMonths person={person} owner onSaved={onSaved} />
  </section>;
}

function Employees({ result, businessId, refresh }) {
  const [params, setParams] = useSearchParams();
  const selected = params.get('person');
  const person = result.data.find(item => item.user_id === selected || (item.id && item.id === selected));
  return <>
    <p className="eyebrow">{result.business}</p>
    <h1>Employee records</h1>
    {!result.data.length && <div className="work-panel">
      <h2>No employee records yet</h2>
      <p>Accepted assignments will appear here. Use Edit profile on the shop to invite someone and set their hourly rate.</p>
    </div>}
    {result.data.length > 0 && <div className="work-directory">
      <div className="work-roster" aria-label="Employees">
        {result.data.map(item => <button key={item.user_id} aria-pressed={item === person}
          onClick={() => setParams({ person: item.user_id })}>
          <strong>{item.name}</strong><span>{item.email}</span>
          <small>{item.role} · {item.id ? taka(item.hourly_wage) + ' / hour' : 'Former employee'}</small>
        </button>)}
      </div>
      {person ? <Salary key={person.user_id + person.hourly_wage} person={person} onSaved={refresh} /> : <div className="work-panel">
        <h2>Select an employee</h2>
        <p>Choose a name to see service times, daily pay and monthly totals.</p>
      </div>}
    </div>}
    <Link className="text-link" to={`/businesses/${businessId}#service-people`}>View service people at this shop →</Link>
  </>;
}

export default function ServiceHistoryPage() {
  const { businessId, id } = useParams();
  const location = useLocation();
  // A new receipt can arrive while the worker already has this page open.
  const receiptVisit = location.hash.startsWith('#salary-') ? location.key : '';
  const path = businessId ? '/businesses/' + businessId + '/employees'
    : id ? '/service-people/' + id + '/experience' : '/service-people/history';
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    apiRequest(path, { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setResult(data); })
      .catch(err => { if (!controller.signal.aborted) setError(err.message); });
    return () => controller.abort();
  }, [path, revision, receiptVisit]);
  if (error) return <section className="work-page"><p role="alert">{error}</p><Link to="/">Home</Link></section>;
  if (!result) return <p className="work-page" role="status">Loading service history…</p>;
  if (id) return <section className="work-page public-experience">
    <h1>Service experience</h1>
    <ExperienceCard person={{ ...result, jobs: result.jobs.length, finishedSeconds: result.seconds }} />
    <div className="work-panel"><h2>Completed services</h2>
      {!result.jobs.length && <p>No completed services yet.</p>}
      {result.jobs.map((job, i) => <div className="work-entry" key={i}>
        <div><strong>{job.role}</strong><small>{dayLabel(job.date)}</small></div>
        <b>{elapsed(job.seconds)}</b>
      </div>)}
    </div>
  </section>;
  return <section className="work-page">
    <div className="work-actions">
      <Link className="text-link" to="/listings">← Profile</Link>
      {!businessId && <Link className="text-link" to="/services">Manage my services</Link>}
      <button className="category-tab" onClick={() => setRevision(value => value + 1)}>Refresh</button>
    </div>
    {businessId ? <Employees result={result} businessId={businessId} refresh={() => setRevision(value => value + 1)} /> : <>
      <h1>My service history</h1>
      {!result.data.length && <div className="work-panel">
        <h2>No accepted assignments yet</h2>
        <p>Once you accept an invitation in My Services, your work and experience card will appear here.</p>
        <Link className="button button-small" to="/services">My Services</Link>
      </div>}
      {result.data.map(person => <PersonalRecord key={person.business_id} person={person} />)}
    </>}
  </section>;
}
