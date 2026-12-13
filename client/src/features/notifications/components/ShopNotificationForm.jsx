import { useState } from 'react';
import { apiRequest } from '../../../api/http.js';

export default function ShopNotificationForm({ businessId, isOwner }) {
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  async function send(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = { ...Object.fromEntries(new FormData(form)), businessId };
    if (body.startsAt) body.startsAt = new Date(body.startsAt).toISOString();
    else delete body.startsAt;
    setPending(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest(isOwner ? '/notifications/subscribers' : '/notifications/feature-requests', {
        method: 'POST', body: JSON.stringify(body),
      });
      setNotice(isOwner ? `Sent to ${result.sent} subscriber${result.sent === 1 ? '' : 's'}.` : 'Your feature request was sent to the shop.');
      form.reset();
    } catch (e) { setError(e.message); }
    finally { setPending(false); }
  }

  return (
    <details className="shop-notification-form">
      <summary>{isOwner ? 'Notify subscribers' : 'Request a feature'}</summary>
      <form className="listing-form" onSubmit={send}>
        {isOwner && <>
          <label>Update type<select name="type"><option value="announcement">Shop news</option><option value="restock">Restock</option><option value="discount">Discount</option><option value="deal">Deal</option><option value="combo">Combo offer</option><option value="arrival">Daily essentials arrival</option></select></label>
          <label>Offer or arrival starts (optional)<input name="startsAt" type="datetime-local" /></label>
          <small>For advance notice, enter the future start time. Subscribers receive your message when you send it.</small>
          <label>Title<input name="title" maxLength={160} required /></label>
        </>}
        <label>{isOwner ? 'Message' : 'What would you like the shop to offer?'}
          <textarea name="message" rows={3} maxLength={20000} required />
        </label>
        {isOwner && <small>You can use HTML for emphasis, lists and links.</small>}
        <button type="submit" className="button button-small" disabled={pending}>{isOwner ? 'Send notification' : 'Send request'}</button>
        {notice && <p className="form-success" role="status">{notice}</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
      </form>
    </details>
  );
}
