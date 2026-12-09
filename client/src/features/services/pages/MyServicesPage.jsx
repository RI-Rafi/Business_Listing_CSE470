import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../../../api/http.js';

export default function MyServicesPage() {
  const [assignments, setAssignments] = useState([]);
  const [error, setError] = useState('');
  async function load() { try { const result = await apiRequest('/service-people/mine'); setAssignments(result.data); } catch (e) { setError(e.message); } }
  useEffect(() => { load(); const timer = window.setInterval(load, 5000); return () => window.clearInterval(timer); }, []);
  async function accept(id) { try { await apiRequest(`/service-people/${id}/accept`, { method: 'POST' }); await load(); } catch (e) { setError(e.message); await load(); } }
  return <section className="page-section"><p className="eyebrow">Service workspace</p><h1>My Services</h1><p>Businesses that have assigned you as a service person.</p>{error && <p className="form-error" role="alert">{error}</p>}{assignments.length === 0 ? <p>No service assignments yet.</p> : <div className="directory-grid">{assignments.map((item) => <article className="directory-card" key={item.id}><h2>{item.business_name}</h2><p>{item.service_name}{item.seat_number ? ` · Seat ${item.seat_number}` : ''}</p><p>Status: <strong>{item.status === 'booked' ? 'Booking...' : item.status === 'pending' ? 'Invitation pending' : item.status}</strong>{item.status === 'booked' && <strong className="booking-count-badge">1</strong>}</p>{!item.accepted_at && <button className="button button-small" onClick={() => accept(item.id)}>Accept invitation</button>}<p><Link className="button button-small" to={`/businesses/${item.business_id}#service-people`}>Appointed Shop</Link></p></article>)}</div>}</section>;
}
