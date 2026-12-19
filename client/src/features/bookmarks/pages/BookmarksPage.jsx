import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import ShopImage from '../../../components/ShopImage.jsx';
import { apiRequest } from '../../../api/http.js';

export default function BookmarksPage() {
  const [bookmarks, setBookmarks] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    apiRequest('/bookmarks')
      .then(({ data }) => setBookmarks(data))
      .catch((requestError) => setError(requestError.message));
  }, []);

  async function removeBookmark(id) {
    try {
      await apiRequest(`/bookmarks/${id}`, { method: 'DELETE' });
      setBookmarks((current) => current.filter((item) => item.id !== id));
    } catch (requestError) { setError(requestError.message); }
  }

  return (
    <section className="page-section mal-page">
      <p className="eyebrow">Saved locally</p>
      <h1>Bookmarked businesses</h1>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="directory-grid">
        {bookmarks.map((item) => (
          <article className="directory-card" key={item.id}>
            <ShopImage business={item} />
            <p className="eyebrow">{item.category} · {item.city}</p>
            <h3>{item.name}</h3>
            <div className="mal-actions">
              <Link className="button button-small" to={`/businesses/${item.id}`}>View shop</Link>
              <button className="button button-secondary button-small" onClick={() => removeBookmark(item.id)}>Remove</button>
            </div>
          </article>
        ))}
      </div>
      {!bookmarks.length && <p>No bookmarked businesses yet.</p>}
    </section>
  );
}
