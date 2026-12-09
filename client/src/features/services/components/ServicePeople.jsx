import { useEffect, useState } from 'react';
import { apiRequest } from '../../../api/http.js';

const statusText = { available: 'Available', booked: 'Booked', busy: 'Busy', absent: 'Not present', break: 'On break', pending: 'Invitation pending' };
export default function ServicePeople({ businessId, category, isOwner, canManage = false }) {
  const [people, setPeople] = useState([]); const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [form, setForm] = useState({ serviceName: /salon|saloon|haircut/i.test(category) ? 'Hair Dresser' : '', email: '', seatNumber: '' });
  const [settings, setSettings] = useState({ required: false, seatCount: 0 });
  async function load() { try { const result = await apiRequest(`/businesses/${businessId}/service-people`); setPeople(result.data); if (isOwner) setSettings(result.settings); } catch (e) { setError(e.message); } }
  useEffect(() => {
    load();
    const refresh = window.setInterval(() => {
      if (document.visibilityState === 'visible') load();
    }, 30_000);
    return () => window.clearInterval(refresh);
  }, [businessId, isOwner]);
  async function act(path, method = 'POST', body) { setError(''); setNotice(''); try { await apiRequest(path, { method, body: body ? JSON.stringify(body) : undefined }); await load(); } catch (e) { setError(e.message); } }
  const self = people.find((person) => person.is_self);
  return <section className="service-people"><h2>Service people</h2><p>Check staff availability and reserve a service.</p>{error && <p className="form-error" role="alert">{error}</p>}
    {notice && <p className="form-success" role="status">{notice}</p>}
    {people.map((person) => <article className={`service-person service-${person.status}`} key={person.id}><div><strong>{person.name}</strong>{person.seat_number && <span> ? Seat {person.seat_number}</span>}<p>{person.service_name} ? <b>{statusText[person.status] || person.status}</b></p>{isOwner && person.email && <small>{person.email}</small>}</div>{person.status === 'available' && !isOwner && <button className="button button-small" onClick={() => act(`/service-people/${person.id}/book`)}>Book service</button>}{person.is_self && person.status === 'booked' && <button className="button button-small" onClick={() => act(`/service-people/${person.id}/status`, 'PATCH', {status:'present',minutes:20})}>Customer present</button>}</article>)}
    {canManage && <form className="service-person-config" onSubmit={async(e)=>{e.preventDefault();setError('');setNotice('');try{await apiRequest(`/businesses/${businessId}/service-people`,{method:'POST',body:JSON.stringify({...form,seatNumber:Number(form.seatNumber)})});setNotice('Invitation sent successfully.');setForm({...form,email:'',seatNumber:''});await load();}catch(err){setError(err.message);}}}><h3>Appoint service person</h3><label>Service name<input required value={form.serviceName} onChange={(e)=>setForm({...form,serviceName:e.target.value})}/></label><label>Business Listing account email<input required type="email" value={form.email} onChange={(e)=>setForm({...form,email:e.target.value})}/></label><fieldset className="service-seat-picker"><legend>Appoint service person’s seat</legend><div>{Array.from({length:Number(settings.seatCount)||0},(_,i)=>i+1).map((seat)=>{const assigned=people.some((person)=>Number(person.seat_number)===seat && person.email?.toLowerCase()!==form.email.trim().toLowerCase());return <button type="button" key={seat} className="category-tab" aria-pressed={Number(form.seatNumber)===seat} disabled={assigned} onClick={()=>setForm({...form,seatNumber:String(seat)})}>Seat {seat}{assigned?' · assigned':''}</button>;})}</div>{!settings.seatCount && <small>Set the seat limit below before appointing staff.</small>}</fieldset><button className="button button-small" disabled={!form.seatNumber}>Send invitation</button></form>}
    {canManage && <div className="service-person-config"><h3>Service availability settings</h3><label><input type="checkbox" checked={settings.required} onChange={(e)=>setSettings({...settings,required:e.target.checked})}/> Service person required</label><label>Maximum service person seats<input type="number" min={settings.required?1:0} max="100" value={settings.seatCount} onChange={(e)=>setSettings({...settings,seatCount:e.target.value})}/></label><button className="button button-small" onClick={()=>act(`/businesses/${businessId}/service-people/config`,'PUT',settings)}>Save settings</button></div>}
  </section>;
}
