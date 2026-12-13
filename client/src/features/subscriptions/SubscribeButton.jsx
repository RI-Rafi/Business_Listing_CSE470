import { useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { apiRequest } from '../../api/http.js';
import './subscriptions.css';

function localTime(value) {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function SubscriptionDialog({ business, onClose, onSaved }) {
  const dialog = useRef(null);
  const titleId = useId();
  const location = useLocation();
  const signedIn = Boolean(localStorage.getItem('local-listing-token'));
  const [settings, setSettings] = useState(null);
  const [notify, setNotify] = useState(true);
  const [items, setItems] = useState([]);
  const [at, setAt] = useState('');
  const [editedPlan, setEditedPlan] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const path = `/subscriptions/${business.id}`;

  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);

  useEffect(() => {
    if (!signedIn) return;
    const controller = new AbortController();
    apiRequest(path, { signal: controller.signal }).then(data => {
      if (controller.signal.aborted) return;
      setSettings(data);
      setNotify(data.notificationsEnabled);
      setItems(data.items);
      if (data.bookingAt) setAt(localTime(data.bookingAt));
    }).catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [path, signedIn]);

  function editPlan() {
    setEditedPlan(true);
    setConfirmed(false);
  }

  function toggle(offer, checked) {
    editPlan();
    setItems(current => checked ? [...current, { ...offer, quantity: 1 }]
      : current.filter(i => i.id !== offer.id || i.kind !== offer.kind));
  }

  async function save(unsubscribe = false) {
    setError('');
    setBusy(true);
    try {
      if (unsubscribe) {
        await apiRequest(path, { method: 'DELETE' });
      } else {
        const body = { notificationsEnabled: notify };
        if (editedPlan) body.booking = items.length
          ? { confirmed, at: new Date(at).toISOString(), items: items.map(({ kind, id, quantity }) => ({ kind, id, quantity: Number(quantity) })) }
          : null;
        await apiRequest(path, { method: 'PUT', body: JSON.stringify(body) });
      }
      onSaved(!unsubscribe);
      onClose();
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  const offers = settings ? [...settings.offerings] : [];
  // Keep a removed offering visible so a pending plan can still be cancelled.
  for (const item of items) {
    if (!offers.some(o => o.id === item.id && o.kind === item.kind)) offers.push(item);
  }

  return <dialog className="subscription-dialog" ref={dialog} aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <header>
      <div><p className="eyebrow">Subscription settings</p><h2 id={titleId}>{business.name}</h2></div>
      <button className="dialog-close" type="button" aria-label="Close settings" disabled={busy} onClick={onClose}>×</button>
    </header>
    {error && <p className="form-error" role="alert">{error}</p>}
    {!signedIn && <Link to="/login" state={{ from: location.pathname }}>Sign in to subscribe</Link>}
    {signedIn && !settings && !error && <p role="status">Loading settings…</p>}
    {settings && <form onSubmit={e => { e.preventDefault(); save(); }}>
      <fieldset disabled={busy}>
        <legend>Shop notifications</legend>
        <label><input type="checkbox" checked={notify} onChange={e => setNotify(e.target.checked)} />Receive offers and arrival notices</label>
      </fieldset>
      <fieldset disabled={busy}>
        <legend>Automatic bookings (optional)</legend>
        {offers.length > 0 ? <p>Choose what to request once at your local time. Products and service providers must be available then.</p>
          : <p>This business has no products or services available for booking.</p>}
        <div className="booking-options">{offers.map(offer => {
          const selected = items.find(i => i.kind === offer.kind && i.id === offer.id);
          return <div className="booking-option" key={offer.kind + offer.id}>
            <label><input type="checkbox" checked={Boolean(selected)} onChange={e => toggle(offer, e.target.checked)} />
              <span>{offer.name}<small>{offer.kind === 'service' ? 'Service' : offer.unit || 'Product'}</small></span>
            </label>
            {selected && offer.kind === 'product' && <label className="booking-quantity">Qty
              <input aria-label={`Quantity for ${offer.name}`} type="number" min="1" step="1" required value={selected.quantity}
                onChange={e => { editPlan(); setItems(items.map(i => i === selected ? { ...i, quantity: e.target.value } : i)); }} />
            </label>}
          </div>;
        })}</div>
        {items.length > 0 && <>
          <label className="booking-time">Booking time<input type="datetime-local" required value={at}
            onChange={e => { editPlan(); setAt(e.target.value); }} /></label>
          <small>Requests expire if they cannot be submitted within two minutes of this time.</small>
          {editedPlan ? <label><input type="checkbox" required checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
            I confirm these quantities and authorize this one-time booking.</label>
            : <small>This booking is confirmed. Clear the selected items and save to cancel it.</small>}
        </>}
      </fieldset>
      <div className="subscription-actions">
        <button type="submit" className="button button-small" disabled={busy}>{settings.subscribed ? 'Save changes' : 'Subscribe'}</button>
        {settings.subscribed && <button type="button" className="unsubscribe-link" disabled={busy} onClick={() => save(true)}>Unsubscribe</button>}
      </div>
      {settings.subscribed && settings.bookingAt && <small>Unsubscribing cancels your pending automatic booking.</small>}
    </form>}
  </dialog>;
}

export default function SubscribeButton({ business, onChange }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="subscribe-button" aria-haspopup="dialog" aria-pressed={Boolean(business.is_subscribed)}
      onClick={() => setOpen(true)}>{business.is_subscribed ? 'SUBSCRIBED ✓' : 'SUBSCRIBE'}</button>
    {open && <SubscriptionDialog business={business} onClose={() => setOpen(false)} onSaved={onChange} />}
  </>;
}
