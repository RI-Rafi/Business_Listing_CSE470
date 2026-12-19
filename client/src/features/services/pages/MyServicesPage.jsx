import { useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../../../api/http.js';
import useServiceAvailability, { acceptanceSeconds, isPendingBooking } from '../useServiceAvailability.js';

export default function MyServicesPage() {
  const { people: assignments, clock, load, loadError } = useServiceAvailability('/service-people/mine', 5000);
  const [error, setError] = useState('');
  async function accept(id) {
    setError('');
    try {
      await apiRequest(`/service-people/${id}/accept`, { method: 'POST' });
    } catch (e) { setError(e.message); }
    await load();
  }
  return (
    <section className="page-section">
      <p className="eyebrow">Service workspace</p>
      <h1>My Services</h1>
      <p>Businesses that have assigned you as a service person.</p>
      {(error || loadError) && <p className="form-error" role="alert">{error || loadError}</p>}
      {assignments.length === 0 ? <p>No service assignments yet.</p> : (
        <div className="directory-grid">
          {assignments.map(item => {
            const pending = isPendingBooking(item);
            const seconds = pending ? acceptanceSeconds(item, clock) : 0;
            const status = pending ? (seconds ? 'Awaiting acceptance' : 'Checking availability…')
              : item.status === 'booked' ? 'Booking accepted'
              : item.status === 'pending' ? 'Invitation pending' : item.status;
            return (
              <article className="directory-card" key={item.id}>
                <h2>{item.business_name}</h2>
                <p>{item.service_name}{item.seat_number ? ` · Seat ${item.seat_number}` : ''}</p>
                <p>Status: <strong>{status}</strong>
                  {seconds > 0 && <strong className="booking-count-badge">1</strong>}
                </p>
                {seconds > 0 && <small>Accept within {seconds} seconds</small>}
                {!item.accepted_at && <button className="button button-small" onClick={() => accept(item.id)}>Accept invitation</button>}
                <p><Link className="button button-small" to={`/businesses/${item.business_id}#service-people`}>Appointed Shop</Link></p>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
