import { useState } from 'react';
import { Link } from 'react-router-dom';
import useServiceAvailability, { acceptanceSeconds, isPendingBooking } from '../useServiceAvailability.js';
import { apiRequest } from '../../../api/http.js';
import WorkControls from './WorkControls.jsx';

const statusText = { available: 'Available', booked: 'Booking…', busy: 'Busy', absent: 'Not present', break: 'On break', pending: 'Invitation pending' };

export default function ServicePeople({ businessId, category, isOwner, canManage = false }) {
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [form, setForm] = useState({
    serviceName: /salon|saloon|haircut/i.test(category) ? 'Hair Dresser' : '',
    email: '', seatNumber: '', serviceDurationMinutes: 20, hourlyWage: 0,
  });
  const [current, setCurrent] = useState({ required: false, seatCount: 0 });
  const [draft, setSettings] = useState(null);
  const settings = draft || current;
  const { people, clock, load, loadError } = useServiceAvailability(
    `/businesses/${businessId}/service-people`, 3000, isOwner ? setCurrent : undefined,
  );
  const records = `/businesses/${businessId}/employees`;

  async function act(path, method = 'POST', body) {
    setError('');
    setNotice('');
    try {
      await apiRequest(path, { method, body: body ? JSON.stringify(body) : undefined });
      if (method === 'PUT') {
        setSettings(null);
        setNotice('Service settings saved.');
      }
    } catch (e) { setError(e.message); }
    await load();
  }

  return <section id="service-people" className="service-people">
    <h2>Service people</h2>
    <p>Check staff availability and reserve a service.</p>
    {isOwner && <Link className="text-link" to={records}>See employee records →</Link>}
    {(error || loadError) && <p className="form-error" role="alert">{error || loadError}</p>}
    {notice && <p className="form-success" role="status">{notice}</p>}
    {people.map(person => {
      const pending = isPendingBooking(person);
      const seconds = pending ? acceptanceSeconds(person, clock) : 0;
      const status = pending && !seconds ? 'Checking availability…'
        : person.status === 'booked' && person.booking_accepted_at ? 'Booking accepted'
        : statusText[person.status] || person.status;
      return <article className={`service-person service-${person.status}`} key={person.id}>
        <div>
          <strong>{person.name}</strong>{person.seat_number && <span> · Seat {person.seat_number}</span>}
          <p>{person.service_name} · <b>{status}</b></p>
          {seconds > 0 && <small>Accept within {seconds} seconds</small>}
          {isOwner && person.email && <small>{person.email}</small>}
        </div>
        {person.history_public && <Link className="text-link" to={`/experience/${person.id}`}>Service history →</Link>}
        {person.status === 'available' && !isOwner && !person.is_self &&
          <button className="button button-small" onClick={() => act(`/service-people/${person.id}/book`)}>Book service</button>}
        {person.is_self && person.status !== 'pending' && <WorkControls person={person} clock={clock} reload={load} />}
        {isOwner && <div className="service-owner-actions">
          {person.status !== 'pending' && <Link className="category-tab" to={records + '?person=' + person.id}>Employee record</Link>}
          <button type="button" className="category-tab" onClick={() => {
            if (window.confirm(`Remove ${person.name} from this seat?`)) act(`/businesses/${businessId}/service-people/${person.id}`, 'DELETE');
          }}>Remove from seat</button>
        </div>}
      </article>;
    })}
    {canManage && <form className="service-person-config" onSubmit={async(e)=>{e.preventDefault();setError('');setNotice('');try{await apiRequest(`/businesses/${businessId}/service-people`,{method:'POST',body:JSON.stringify({...form,seatNumber:Number(form.seatNumber)})});setNotice('Invitation sent successfully.');setForm({...form,email:'',seatNumber:''});await load();}catch(err){setError(err.message);}}}><h3>Appoint service person</h3>
      <label>Service name<input required value={form.serviceName} onChange={(e)=>setForm({...form,serviceName:e.target.value})}/></label>
      <label>Business Listing account email<input required type="email" value={form.email} onChange={(e)=>setForm({...form,email:e.target.value})}/></label>
      <label>Default service duration (minutes)<input type="number" min="1" max="480" value={form.serviceDurationMinutes} onChange={(e)=>setForm({...form,serviceDurationMinutes:Number(e.target.value)})}/></label>
      <label>Base rate (৳ / hour)<input required type="number" max="9999999999.99" min="0" step="0.01" value={form.hourlyWage} onChange={(e)=>setForm({...form,hourlyWage:e.target.value})}/></label>
      <fieldset className="service-seat-picker"><legend>Appoint service person’s seat</legend><div>{Array.from({length:Number(settings.seatCount)||0},(_,i)=>i+1).map((seat)=>{const assigned=people.some((person)=>Number(person.seat_number)===seat && person.email?.toLowerCase()!==form.email.trim().toLowerCase());return <button type="button" key={seat} className="category-tab" aria-pressed={Number(form.seatNumber)===seat} disabled={assigned} onClick={()=>setForm({...form,seatNumber:String(seat)})}>Seat {seat}{assigned?' · assigned':''}</button>;})}</div>{!settings.seatCount && <small>Set the seat limit below before appointing staff.</small>}</fieldset>
      <button className="button button-small" disabled={!form.seatNumber}>Send invitation</button></form>}
    {canManage && <div className="service-person-config"><h3>Service availability settings</h3>
      <label><input type="checkbox" checked={settings.required} onChange={(e)=>setSettings({...settings,required:e.target.checked})}/> Service person required</label>
      <label>Maximum service person seats<input type="number" min={settings.required?1:0} max="100" value={settings.seatCount} onChange={(e)=>setSettings({...settings,seatCount:e.target.value})}/></label>
      <button className="button button-small" onClick={()=>act(`/businesses/${businessId}/service-people/config`,'PUT',settings)}>Save settings</button></div>}
  </section>;
}
