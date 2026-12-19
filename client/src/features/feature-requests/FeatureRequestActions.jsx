import { useRef, useState } from 'react';
import { apiRequest } from '../../api/http.js';

const actions = { working: 'Working', rejected: 'Rejected', completed: 'Completed' };

export default function FeatureRequestActions({ item, onChange }) {
  const dialog = useRef(null);
  const [decision, setDecision] = useState(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  async function update(status, message = '') {
    if (sending) return;
    setSending(true);
    setError('');
    try {
      const { changed } = await apiRequest(`/admin/feature-requests/${item.id}/status`, {
        method: 'PATCH', body: JSON.stringify({ status, message }),
      });
      dialog.current?.close();
      setFeedback(changed ? 'Owner notified.' : 'Status already set. No duplicate notification sent.');
      onChange();
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  }

  function choose(status) {
    setFeedback('');
    setError('');
    if (status === 'working') return update(status);
    setDecision(status);
    dialog.current.showModal();
  }

  return (
    <div className="feature-decisions">
      <div className="feature-status">
        <strong>{actions[item.status] || 'Pending'}</strong>
        {feedback && <span role="status">{feedback}</span>}
      </div>
      <div className="feature-options" role="group" aria-label={`Update ${item.feature_name}`}>
        {Object.entries(actions).map(([status, label]) => (
          <button type="button" key={status} className={`feature-option ${status}`}
            aria-pressed={item.status === status} disabled={sending || item.status === status}
            onClick={() => choose(status)}>{label}</button>
        ))}
      </div>
      {error && !decision && <span className="form-error" role="alert">{error}</span>}
      <dialog className="feature-dialog" ref={dialog} aria-labelledby={`decision-${item.id}`}
        onCancel={event => { if (sending) event.preventDefault(); }}
        onClose={() => { setDecision(null); setError(''); }}>
        <form className="listing-form" key={decision} onSubmit={event => {
          event.preventDefault();
          update(decision, event.currentTarget.elements.message.value.trim());
        }}>
          <div>
            <h2 id={`decision-${item.id}`}>Mark as {actions[decision]}</h2>
            <p>Notify <strong>{item.requester_email}</strong> about “{item.feature_name}” in Local Listing.</p>
          </div>
          <label>Message to the owner (optional)
            <textarea name="message" rows={5} maxLength={2000} disabled={sending}
              placeholder={decision === 'completed' ? 'Tell the owner where to find the feature.' : 'Explain why the request was rejected.'} />
          </label>
          {error && <span className="form-error" role="alert">{error}</span>}
          <div className="feature-buttons">
            <button type="button" className="category-tab" disabled={sending} onClick={() => dialog.current.close()}>Cancel</button>
            <button type="submit" className="button button-small" disabled={sending}>
              {sending ? 'Sending…' : 'Send notification'}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
