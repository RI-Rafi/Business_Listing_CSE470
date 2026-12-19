import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../../api/http.js';
import VerificationStatus from './VerificationStatus.jsx';

const steps = ['Gmail verification', 'Trade license', 'Shop photos', 'Live location'];

function Evidence({ shop, step }) {
  if (!shop.submission_id) return <p>No verification documents have been submitted for this shop.</p>;
  switch (step) {
    case 0: return <>
      <strong className="verification-status verified">Email OTP verified</strong>
      <h3>{shop.email}</h3>
      <p>Code confirmed on {new Date(shop.verified_at).toLocaleString()}</p>
      <p>Account email · {shop.owner_email}</p>
      {shop.rejection_reason && <p>Previous feedback · {shop.rejection_reason}</p>}
    </>;
    case 1: return <img className="proof-image" src={shop.license_photo} alt="Trade license" />;
    case 2: return shop.shop_photos.map((src, index) => <img className="proof-image" key={index} src={src} alt={`Shop photo ${index + 1}`} />);
    case 3: return <>
      <h3>{shop.latitude.toFixed(6)}, {shop.longitude.toFixed(6)}</h3>
      {shop.accuracy != null && <p>Device accuracy ±{Math.round(shop.accuracy)} m</p>}
      <p>Listed address · {shop.address}, {shop.city}</p>
      {shop.pin_lat != null && <p>Listing pin · {shop.pin_lat}, {shop.pin_lng}</p>}
      <a className="text-link" href={`https://www.google.com/maps/search/?api=1&query=${shop.latitude},${shop.longitude}`}
        target="_blank" rel="noopener noreferrer">Open location on Google Maps ↗</a>
    </>;
  }
}

export function ReviewDialog({ businessId, onClose, onDecision }) {
  const dialog = useRef(null);
  const [shop, setShop] = useState(null);
  const [step, setStep] = useState(0);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const path = `/admin/verifications/${businessId}`;
  useEffect(() => {
    dialog.current.showModal();
    const controller = new AbortController();
    apiRequest(path, { signal: controller.signal })
      .then(result => setShop(result.shop))
      .catch(err => { if (!controller.signal.aborted) setError(err.message); });
    return () => controller.abort();
  }, [path]);

  async function decide(action) {
    if (busy) return;
    if (action === 'reject' && !reason.trim()) return setError('Explain what the owner needs to provide.');
    setBusy(true);
    setError('');
    try {
      const { business } = await apiRequest(path, {
        method: 'PATCH', body: JSON.stringify({ action, submissionId: shop.submission_id, reason: reason.trim() }),
      });
      onDecision(business);
      onClose();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  function move(delta) {
    setStep(current => Math.max(0, Math.min(3, current + delta)));
  }
  return <dialog ref={dialog} className="verification-modal" aria-label="Verification details"
    onCancel={e => { if (busy) e.preventDefault(); }} onClose={onClose}
    onKeyDown={e => {
      if (e.target.tagName === 'TEXTAREA') return;
      if (e.key === 'ArrowRight') move(1);
      if (e.key === 'ArrowLeft') move(-1);
    }}>
    <div className="verification-heading">
      <h2>{shop?.name || 'Verification details'}</h2>
      <button className="category-tab" disabled={busy} onClick={onClose}>Close</button>
    </div>
    {!shop && !error && <p role="status">Loading evidence…</p>}
    {shop && <>
      <div className="verification-actions">
        <VerificationStatus shop={shop} />
        <Link className="text-link" to={`/businesses/${businessId}`} onClick={onClose}>View virtual shop ↗</Link>
      </div>
      {shop.submission_id && <div className="proof-navigation">
        <button className="category-tab" aria-label="Previous step" disabled={step === 0} onClick={() => move(-1)}>←</button>
        <strong aria-live="polite">{step + 1} / 4 · {steps[step]}</strong>
        <button className="category-tab" aria-label="Next step" disabled={step === 3} onClick={() => move(1)}>→</button>
      </div>}
      <div className="proof-content" key={step}><Evidence shop={shop} step={step} /></div>
      {shop.verification_pending && (rejecting ? <>
        <label>Additional information required
          <textarea autoFocus rows={3} maxLength={2000} value={reason} onChange={e => setReason(e.target.value)} />
        </label>
        <div className="verification-actions">
          <button className="category-tab" disabled={busy} onClick={() => { setRejecting(false); setError(''); }}>Cancel</button>
          <button className="remove-action" disabled={busy || !reason.trim()} onClick={() => decide('reject')}>Reject and notify owner</button>
        </div>
      </> : <div className="verification-actions">
        <button className="button button-small approve-business" disabled={busy} onClick={() => decide('verify')}>Verified</button>
        <button className="remove-action" disabled={busy} onClick={() => setRejecting(true)}>Rejected</button>
      </div>)}
    </>}
    {error && <p role="alert" className="form-error">{error}</p>}
  </dialog>;
}

export default function AdminVerification({ business, onDecision }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function change(action) {
    if (business.verification_pending) return setOpen(true);
    const prompt = action === 'verify' ? 'Verify and publish' : 'Revoke verification for';
    if (!window.confirm(`${prompt} “${business.name}” and notify the owner?`)) return;
    setBusy(true);
    setError('');
    try {
      const result = await apiRequest(`/admin/verifications/${business.id}`, { method: 'PATCH', body: JSON.stringify({ action }) });
      onDecision(result.business);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return <section className="verification-card">
    <p className="eyebrow">Administrator</p>
    <div className="verification-actions">
      <button className="button button-small approve-business" disabled={busy || business.is_verified || (business.status === 'pending' && !business.verification_pending)} onClick={() => change('verify')}>Verified</button>
      <button className="remove-action" disabled={busy || !business.is_verified} onClick={() => change('revoke')}>Revoke verification</button>
      <button className="category-tab" onClick={() => setOpen(true)}>Verification details</button>
    </div>
    {error && <p role="alert" className="form-error">{error}</p>}
    {open && <ReviewDialog businessId={business.id} onClose={() => setOpen(false)} onDecision={onDecision} />}
  </section>;
}
