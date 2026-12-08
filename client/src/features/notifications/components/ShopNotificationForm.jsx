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
    setPending(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest(isOwner ? '/notifications/subscribers' : '/notifications/feature-requests', {
        method: 'POST', body: JSON.stringify(body),
      });
      setNotice(isOwner ? `Sent to ${result.sent} subscriber${result.sent === 1 ? '' : 's'}.` : 'Request sent. Check your bell for the shop’s response.');
      form.reset();
    } catch (e) { setError(e.message); }
    finally { setPending(false); }
  }

  return (
    <details className="shop-notification-form">
      <summary>{isOwner ? 'Notify subscribers' : 'Request a feature'}</summary>
      <form className="listing-form" onSubmit={send}>
        {isOwner && <>
          <p>Send an update to people who have saved this shop.</p>
          <label>Update type<select name="type"><option value="announcement">Shop news</option><option value="restock">Restock</option><option value="discount">Upcoming discount</option></select></label>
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
