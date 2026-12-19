import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { apiRequest } from '../../api/http.js';
import PhotoField from './PhotoField.jsx';
import VerificationStatus, { useVerificationUpdates } from './VerificationStatus.jsx';

export default function VerificationPage({ user }) {
  const { businessId } = useParams();
  const { state } = useLocation();
  const path = `/verification/${businessId}`;
  const revision = useVerificationUpdates();
  const [shop, setShop] = useState(null);
  const [email, setEmail] = useState(/@gmail\.com$/i.test(user.email) ? user.email : '');
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [license, setLicense] = useState([]);
  const [photos, setPhotos] = useState([]);
  const [location, setLocation] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    apiRequest(path, { signal: controller.signal }).then(result => setShop(result.shop))
      .catch(err => { if (!controller.signal.aborted) setError(err.message); });
    return () => controller.abort();
  }, [path, revision]);

  async function run(label, work) {
    if (busy) return;
    setBusy(label);
    setError('');
    try { await work(); }
    catch (err) { setError(err.message); }
    finally { setBusy(''); }
  }
  function send() {
    run('Sending code…', async () => {
      if (!/^[^@\s]+@gmail\.com$/i.test(email.trim())) throw new Error('Enter an address ending in @gmail.com.');
      await apiRequest(path + '/otp', { method: 'POST', body: JSON.stringify({ email }) });
      setCode('');
      setSent(true);
    });
  }
  function confirmCode() {
    run('Checking code…', async () => {
      await apiRequest(path + '/confirm', { method: 'POST', body: JSON.stringify({ email, code }) });
      setShop(current => ({ ...current, verified_email: email.trim().toLowerCase() }));
      setCode('');
    });
  }
  function locate() {
    run('Getting your location…', async () => {
      if (!navigator.geolocation) throw new Error('Location access requires HTTPS or localhost and a supported browser.');
      const position = await new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve,
        () => reject(new Error('Location unavailable. Allow location access while at the shop and try again.')),
        { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }));
      const { latitude, longitude, accuracy } = position.coords;
      setLocation({ latitude, longitude, accuracy });
    });
  }
  function submit() {
    run('Submitting evidence…', async () => {
      const body = new FormData();
      body.append('license', license[0]);
      photos.forEach(file => body.append('shop', file));
      for (const [key, value] of Object.entries(location)) body.append(key, value);
      await apiRequest(path + '/submit', { method: 'POST', body });
      setShop(current => ({ ...current, status: 'pending', verification_pending: true }));
      setLicense([]);
      setPhotos([]);
      setLocation(null);
      window.scrollTo(0, 0);
    });
  }

  if (!shop) return <section className="page-section"><p>{error || 'Loading verification…'}</p><Link to="/listings">Back to profile</Link></section>;
  const step = !shop.verified_email ? 1 : !license.length ? 2 : !photos.length ? 3 : 4;
  return <section className="verification-page">
    <Link className="text-link" to="/listings">← Back to profile</Link>
    <p className="eyebrow">Business verification</p>
    <h1>{shop.name}</h1>
    <VerificationStatus shop={shop} />
    {state?.invitationError && <p className="form-error">Your shop was saved, but the staff invitation failed. {state.invitationError}</p>}
    {shop.is_verified || shop.verification_pending ? (
      <div className="verification-card" role="status">
        <h2>{shop.is_verified ? 'Your business is verified' : 'Sent for approval'}</h2>
        <p>{shop.is_verified ? 'Your virtual shop is listed in Businesses.' : 'Your shop is private during review. Check your notifications for the decision.'}</p>
        <Link className="button button-small" to={`/businesses/${businessId}`}>View virtual shop</Link>
      </div>
    ) : <>
      <p>{shop.status === 'active' ? 'Submitting will hide this shop from Businesses until approval.' : 'Your shop is saved in your profile and stays private until approval.'} Only the administrator can review your submitted evidence.</p>
      {shop.rejection_reason && <div className="verification-card correction"><strong>Additional information needed</strong><p>{shop.rejection_reason}</p></div>}
      <div className="verification-progress" aria-label={`Step ${step} of 4`}>
        {['Gmail', 'License', 'Shop', 'Location'].map((label, i) => <span key={label} className={step > i ? 'reached' : ''}>{i + 1}. {label}</span>)}
      </div>
      <fieldset disabled={Boolean(busy)} className="verification-form">
        <div className="verification-card">
          <h2>1. Verify Gmail</h2>
          {shop.verified_email ? <div className="verification-actions">
            <strong>Verified · {shop.verified_email}</strong>
            <button className="category-tab" onClick={() => { setSent(false); setShop({ ...shop, verified_email: null }); }}>Verify again</button>
          </div> : <form onSubmit={event => { event.preventDefault(); sent ? confirmCode() : send(); }}>
            <label>Gmail address<input type="email" autoComplete="email" required maxLength={254} value={email}
              onChange={e => { setEmail(e.target.value); setSent(false); setCode(''); }} placeholder="you@gmail.com" /></label>
            {sent && <>
              <p>Check your Gmail for the six-digit code. It expires in 10 minutes.</p>
              <label>Verification code<input autoComplete="one-time-code" inputMode="numeric" required pattern="[0-9]{6}" maxLength={6}
                value={code} onChange={e => setCode(e.target.value)} /></label>
            </>}
            <div className="verification-actions">
              <button className="button button-small">{sent ? 'Verify code' : 'Send code'}</button>
              {sent && <button type="button" className="category-tab" onClick={send}>Resend code</button>}
            </div>
          </form>}
        </div>
        {step >= 2 && <div className="verification-card"><h2>2. Trade license</h2>
          <p>Include the entire document with legible text. Use JPEG, PNG or WebP, up to 8 MB per photo.</p>
          <PhotoField label="Trade license" files={license} onChange={setLicense} limit={1} />
        </div>}
        {step >= 3 && <div className="verification-card"><h2>3. Shop photos</h2>
          <p>Include one to three photos showing your shop and its sign.</p>
          <PhotoField label="Shop photos" files={photos} onChange={setPhotos} limit={3} />
        </div>}
        {step >= 4 && <div className="verification-card"><h2>4. Live location</h2>
          <p>While at your shop, share your current location for comparison with your listing. It will be sent with your photos on submission.</p>
          <button className="category-tab" onClick={locate}>{location ? 'Refresh location' : 'Get live location'}</button>
          {location && <p>{location.latitude.toFixed(6)}, {location.longitude.toFixed(6)} · Accuracy ±{Math.round(location.accuracy)} m</p>}
        </div>}
        {step === 4 && <button className="button" disabled={!location} onClick={submit}>Send for approval</button>}
      </fieldset>
      {busy && <p role="status">{busy}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
    </>}
  </section>;
}
