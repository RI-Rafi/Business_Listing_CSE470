import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { apiRequest } from '../../../api/http.js';

export default function ListingPhoto({ business, showBookmark = false, detail = false }) {
  const [saved, setSaved] = useState(Boolean(business.is_bookmarked));
  const [count, setCount] = useState(business.bookmark_count);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const location = useLocation();
  const photo = detail ? business.logo_url || business.cover_image_url : business.cover_image_url || business.logo_url;
  const label = saved ? 'Remove bookmark' : 'Bookmark shop';
  const icon = <svg viewBox="0 0 20 24" aria-hidden="true"><path d="M3 2h14v19l-7-4.5L3 21z"
    fill={saved ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" /></svg>;

  async function toggle() {
    setBusy(true);
    setError('');
    try {
      const result = await apiRequest(`/businesses/${business.id}/bookmark`, { method: saved ? 'DELETE' : 'POST' });
      setSaved(result.bookmarked);
      setCount(result.bookmarkCount);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  return <div className="listing-photo">
    {photo && <img loading={detail ? 'eager' : 'lazy'} decoding="async" src={photo} alt={business.name} />}
    {showBookmark && (localStorage.getItem('local-listing-token')
      ? <button type="button" className="photo-bookmark" aria-label={label} aria-pressed={saved}
          title={count == null ? label : `${label} (${count} saved)`} disabled={busy} onClick={toggle}>{icon}</button>
      : <Link className="photo-bookmark" to="/login" state={{ from: location.pathname }} aria-label="Sign in to bookmark this shop">{icon}</Link>)}
    {error && <p className="form-error" role="alert">{error}</p>}
  </div>;
}
