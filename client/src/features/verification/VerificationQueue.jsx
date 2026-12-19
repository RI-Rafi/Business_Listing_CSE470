import { useEffect, useState } from 'react';
import { apiRequest } from '../../api/http.js';
import { ReviewDialog } from './AdminVerification.jsx';
import { useVerificationUpdates } from './VerificationStatus.jsx';

export default function VerificationQueue() {
  const revision = useVerificationUpdates();
  const [queue, setQueue] = useState(null);
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    apiRequest('/admin/verifications', { signal: controller.signal })
      .then(({ data }) => { setQueue(data); setError(''); })
      .catch(err => { if (!controller.signal.aborted) setError(err.message); });
    return () => controller.abort();
  }, [revision]);
  return <section className="verification-page">
    <p className="eyebrow">Administration</p>
    <h1>Verification</h1>
    {error && <p className="form-error" role="alert">{error}</p>}
    {notice && <p className="form-success" role="status">{notice}</p>}
    {!queue && !error && <p>Loading requests…</p>}
    {queue?.length === 0 && <p className="verification-card">No businesses are waiting for review.</p>}
    {queue?.map(item => (
      <button className="verification-card verification-request" key={item.submission_id} onClick={() => setSelected(item.id)}>
        <span><strong>{item.name}</strong><span>{item.owner_email}</span><small>{item.address}, {item.city}</small></span>
        <span><small>{new Date(item.submitted_at).toLocaleString()}</small><b>Review →</b></span>
      </button>
    ))}
    {selected && <ReviewDialog businessId={selected} onClose={() => setSelected(null)} onDecision={business => {
      setQueue(items => items.filter(item => item.id !== business.id));
      setNotice(business.is_verified ? 'Business verified and published. Owner notified.' : 'Request rejected. Feedback sent to the owner.');
    }} />}
  </section>;
}
