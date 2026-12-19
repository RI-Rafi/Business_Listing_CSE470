import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../../api/http.js';
import FeatureRequestActions from './FeatureRequestActions.jsx';

export default function FeatureRequestsPage({ revision, refresh }) {
  const [page, setPage] = useState(null);
  const [offset, setOffset] = useState(0);
  const [expanded, setExpanded] = useState(null);
  const [error, setError] = useState('');
  const [readError, setReadError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    apiRequest(`/admin/feature-requests?offset=${offset}`, { signal: controller.signal })
      .then(result => {
        if (controller.signal.aborted) return;
        setPage(result);
        setError('');
      })
      .catch(err => { if (!controller.signal.aborted) setError(err.message); });
    return () => controller.abort();
  }, [offset, revision]);

  async function toggle(item) {
    const opening = expanded !== item.id;
    setExpanded(opening ? item.id : null);
    setReadError('');
    if (!opening || item.read_at) return;
    try {
      await apiRequest(`/admin/feature-requests/${item.id}/read`, { method: 'PATCH' });
      refresh();
    } catch (err) {
      setReadError('Could not mark this request as read. Reopen it to retry.');
    }
  }

  function changePage(next) {
    setOffset(next);
    setPage(null);
    setExpanded(null);
    setReadError('');
    window.scrollTo(0, 0);
  }

  return (
    <section className="feature-inbox">
      <p className="eyebrow">Administration</p>
      <h1>Feature requests</h1>
      {error && <p role="alert">{error} <button className="category-tab" onClick={refresh}>Retry</button></p>}
      {readError && <p className="form-error" role="alert">{readError}</p>}
      {!error && !page && <p role="status">Loading requests…</p>}
      {page?.data.length === 0 && <p>No feature requests yet.</p>}
      {page?.data.map(item => {
        const open = expanded === item.id;
        return (
          <article className={`feature-row${item.read_at ? '' : ' unread'}`} key={item.id}>
            <button type="button" className="feature-summary" onClick={() => toggle(item)} aria-expanded={open}
              aria-controls={`description-${item.id}`}>
              <span className="feature-name">
                {!item.read_at && <span className="feature-dot" role="img" aria-label="Unread" />}
                <strong>{item.feature_name}</strong>
                <span aria-hidden="true">{open ? '−' : '+'}</span>
              </span>
              <span>{item.requester_email}</span>
              <span className="feature-shop">{item.shop_name} · Shop ID <code>{item.business_id}</code></span>
            </button>
            {item.available ? (
              <Link className="feature-arrow" to={`/businesses/${item.business_id}`}
                aria-label={`Open virtual shop for ${item.shop_name}`} title="Open virtual shop">↗</Link>
            ) : <small>Shop unavailable</small>}
            <div className="feature-description" id={`description-${item.id}`} hidden={!open}>
              <h2>{item.feature_name}</h2>
              <p>{item.description}</p>
              {item.admin_message && <p><strong>Admin message</strong><br />{item.admin_message}</p>}
            </div>
            <FeatureRequestActions item={item} onChange={refresh} />
          </article>
        );
      })}
      {page && (offset > 0 || page.hasMore) && <div className="feature-buttons">
        <button className="category-tab" disabled={!offset} onClick={() => changePage(offset - page.limit)}>Previous</button>
        <span>Page {offset / page.limit + 1}</span>
        <button className="category-tab" disabled={!page.hasMore} onClick={() => changePage(offset + page.limit)}>Next</button>
      </div>}
    </section>
  );
}
