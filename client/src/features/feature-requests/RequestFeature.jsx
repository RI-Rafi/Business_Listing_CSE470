import { useRef, useState } from 'react';
import { apiRequest } from '../../api/http.js';

export default function RequestFeature({ business }) {
  const dialog = useRef(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  async function submit(event) {
    event.preventDefault();
    if (sending) return;
    const form = event.currentTarget;
    const featureName = form.elements.featureName.value.trim();
    const description = form.elements.description.value.trim();
    if (!featureName || !description) {
      setError('Enter a feature name and a description.');
      return;
    }
    setSending(true);
    setError('');
    try {
      await apiRequest(`/businesses/${business.id}/feature-requests`, {
        method: 'POST', body: JSON.stringify({ featureName, description }),
      });
      form.reset();
      dialog.current?.close();
      setSent(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="feature-action">
      <button type="button" className="button button-small" onClick={() => {
        setSent(false);
        setError('');
        dialog.current.showModal();
      }}>Request feature</button>
      {sent && <span role="status">Your feature request was sent to the administrator.</span>}
      <dialog ref={dialog} className="feature-dialog" aria-labelledby="feature-title"
        onCancel={event => { if (sending) event.preventDefault(); }}>
        <form className="listing-form" onSubmit={submit}>
          <div>
            <h2 id="feature-title">Request a feature</h2>
            <p>Send an idea for <strong>{business.name}</strong> to the Local Listing administrator.</p>
          </div>
          <label>Feature name<input name="featureName" required maxLength={120} autoFocus /></label>
          <label>Description<textarea name="description" rows={5} required maxLength={4000}
            placeholder="What would you like to do in your shop?" /></label>
          {error && <span className="form-error" role="alert">{error}</span>}
          <div className="feature-buttons">
            <button type="button" className="category-tab" disabled={sending} onClick={() => dialog.current.close()}>Cancel</button>
            <button type="submit" className="button button-small" disabled={sending}>{sending ? 'Sending…' : 'Send request'}</button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
