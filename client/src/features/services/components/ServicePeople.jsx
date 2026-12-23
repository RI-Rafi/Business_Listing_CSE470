import { useState } from 'react';
import { Link } from 'react-router-dom';
import useServiceAvailability, { acceptanceSeconds, isPendingBooking } from '../useServiceAvailability.js';
import { apiRequest } from '../../../api/http.js';
import StaffInvitation from './StaffInvitation.jsx';
import WorkControls from './WorkControls.jsx';

const statusText = { available: 'Available', booked: 'Booking…', busy: 'Busy', absent: 'Not present', break: 'On break', pending: 'Invitation pending' };

export default function ServicePeople({ businessId, category, isOwner, canManage = false, ownerEmail }) {
  const [error, setError] = useState('');
  const [current, setCurrent] = useState({ required: false, seatCount: 0 });
  const { people, clock, load, loadError } = useServiceAvailability(
    `/businesses/${businessId}/service-people`, 3000, isOwner ? setCurrent : undefined,
  );
  const records = `/businesses/${businessId}/employees`;

  async function act(path, method = 'POST') {
    setError('');
    try {
      await apiRequest(path, { method });
    } catch (e) { setError(e.message); }
    await load();
  }

  return <section id="service-people" className="service-people">
    <h2>Service people</h2>
    <p>Check staff availability and reserve a service.</p>
    {isOwner && <Link className="text-link" to={records}>See employee records →</Link>}
    {(error || loadError) && <p className="form-error" role="alert">{error || loadError}</p>}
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
    {canManage && <StaffInvitation businessId={businessId} category={category} ownerEmail={ownerEmail}
      current={current} people={people} reload={load} />}
  </section>;
}
