import { useEffect, useState } from 'react';
import { apiRequest } from '../../../api/http.js';

export default function BookmarkButton({ businessId }) {
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiRequest('/bookmarks/ids')
      .then(({ ids }) => setSaved(ids.includes(businessId)))
      .catch(() => setSaved(false));
  }, [businessId]);

  async function toggleBookmark() {
    setBusy(true);
    try {
      if (saved) {
        await apiRequest(`/bookmarks/${businessId}`, { method: 'DELETE' });
        setSaved(false);
      } else {
        await apiRequest(`/bookmarks/${businessId}`, { method: 'POST' });
        setSaved(true);
      }
    } catch (error) {
      window.alert(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <button className="button button-small" type="button" disabled={busy} onClick={toggleBookmark}>
      {saved ? 'Bookmarked' : 'Bookmark'}
    </button>
  );
}
