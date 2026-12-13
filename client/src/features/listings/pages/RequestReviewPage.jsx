import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { apiRequest } from '../../../api/http.js';

export default function RequestReviewPage() {
  const { id } = useParams();
  const [request, setRequest] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    setRequest(null);
    setError('');
    apiRequest(`/notifications/${id}/request`, { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setRequest(data); })
      .catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [id]);

  async function respond(decision) {
    setBusy(true);
    setError('');
    try {
      const { notification } = await apiRequest(`/notifications/${id}/respond`,
        { method: 'POST', body: JSON.stringify({ decision }) });
      setRequest(current => ({ ...current, response: notification.response }));
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  return <section className="page-section">
    <Link to="/businesses">Back to businesses</Link>
    <h1>{request?.title || 'Review request'}</h1>
    {error && <p className="form-error" role="alert">{error}</p>}
    {request && <>
      <div className="rich-text" dangerouslySetInnerHTML={{ __html: request.message }} />
      {request.response ? <p role="status">Request {request.response === 'accept' ? 'accepted' : 'declined'}.</p>
        : <div className="owner-shop-actions">
          <button className="button button-small" disabled={busy} onClick={() => respond('accept')}>{request.type === 'item_request' ? 'Provide item' : 'Accept request'}</button>
          <button className="category-tab" disabled={busy} onClick={() => respond('decline')}>Decline request</button>
        </div>}
    </>}
  </section>;
}
