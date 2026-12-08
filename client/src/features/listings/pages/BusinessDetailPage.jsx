import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { apiRequest } from '../../../api/http.js';
import {
  isSafeHttpUrl,
  trackShopInteraction,
  trackShopVisit,
  trackWebsiteView,
} from '../../../api/analytics.js';
import MarketInventory from '../../individual-listings/components/MarketInventory.jsx';
import ServicePeople from '../../services/components/ServicePeople.jsx';
import ProductPhotoGallery from '../components/ProductPhotoGallery.jsx';

const RECOMMENDED_STORAGE_KEY = 'local-listing-recommended-shops';

function loadRecommendedIds() {
  try {
    return new Set(JSON.parse(localStorage.getItem(RECOMMENDED_STORAGE_KEY) || '[]'));
  } catch {
    return new Set();
  }
}

export default function BusinessDetailPage() {
  const { businessId } = useParams();
  const location = useLocation();
  const [business, setBusiness] = useState(null);
  const [products, setProducts] = useState([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [isOwner, setIsOwner] = useState(false);
  const [isBookmarked, setIsBookmarked] = useState(false);
  const [bookmarkCount, setBookmarkCount] = useState(0);
  const [bookmarkPending, setBookmarkPending] = useState(false);
  const [recommended, setRecommended] = useState(() => loadRecommendedIds().has(businessId));
  const [selectedProductId, setSelectedProductId] = useState(null);
  const [requestQuantities, setRequestQuantities] = useState({});
  const [requestError, setRequestError] = useState('');

  useEffect(() => {
    setNotice('');
    setError('');
    setRecommended(loadRecommendedIds().has(businessId));

    apiRequest(`/businesses/${businessId}`)
      .then(async ({ business: value }) => {
        setBusiness(value);
        setIsBookmarked(Boolean(value.is_bookmarked));
        setBookmarkCount(Number(value.bookmark_count || 0));

        const visitSource = location.state?.source || 'direct';
        trackShopVisit(value.id, visitSource);

        if (localStorage.getItem('local-listing-token')) {
          try {
            const { data } = await apiRequest('/businesses/mine');
            setIsOwner(data.some((owned) => String(owned.id) === String(businessId)));
          } catch {
            // Ignore when signed-in session lacks owner businesses or expired.
          }
        }
      })
      .catch((e) => setError(e.message));

    apiRequest(`/businesses/${businessId}/products`)
      .then(({ data }) => setProducts(data))
      .catch(() => {});
  }, [businessId, location.state]);

  useEffect(() => {
    if (!business?.id) return;
    let viewed = false;
    const recordVirtualView = () => {
      if (viewed || document.visibilityState !== 'visible') return;
      viewed = true;
      trackWebsiteView(business.id, 'shop_detail', 'virtual_shop_page');
    };

    const timer = window.setTimeout(recordVirtualView, 2500);
    const onVisibility = () => {
      if (!viewed && document.visibilityState === 'visible') {
        recordVirtualView();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [business?.id]);

  async function toggleBookmark() {
    if (!business) return;
    if (!localStorage.getItem('local-listing-token')) {
      setNotice('Sign in to save this virtual shop to your bookmarks.');
      return;
    }
    setBookmarkPending(true);
    setNotice('');
    try {
      const method = isBookmarked ? 'DELETE' : 'POST';
      const result = await apiRequest(`/businesses/${business.id}/bookmark`, { method });
      setIsBookmarked(result.bookmarked);
      setBookmarkCount(result.bookmarkCount);
      setNotice(result.bookmarked ? 'Shop saved to bookmarks.' : 'Removed from bookmarks.');
    } catch (e) {
      setNotice(e.message);
    } finally {
      setBookmarkPending(false);
    }
  }

  function handleRecommend() {
    if (!business) return;
    const next = loadRecommendedIds();
    if (next.has(business.id)) {
      next.delete(business.id);
      setRecommended(false);
    } else {
      next.add(business.id);
      setRecommended(true);
      trackShopInteraction(business.id, 'recommend');
      setNotice('Thanks for recommending this virtual shop!');
    }
    try {
      localStorage.setItem(RECOMMENDED_STORAGE_KEY, JSON.stringify([...next]));
    } catch {
      // Ignore storage quota issues.
    }
  }

  async function handleShare() {
    if (!business) return;
    trackShopInteraction(business.id, 'share');
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(window.location.href);
        setNotice('Virtual shop link copied to clipboard.');
      } else {
        setNotice('Share interaction recorded.');
      }
    } catch {
      setNotice('Share interaction recorded.');
    }
  }

  function inspectProduct(product) {
    setSelectedProductId((current) => (current === product.id ? null : product.id));
    if (business) {
      trackShopInteraction(business.id, 'product_inspect', { productId: product.id });
    }
  }

  async function requestProduct(product) {
    setRequestError('');
    setNotice('');
    if (!localStorage.getItem('local-listing-token')) {
      setNotice('Sign in to request this item.');
      return;
    }
    try {
      await apiRequest(`/businesses/${business.id}/products/${product.id}/requests`, {
        method: 'POST',
        body: JSON.stringify({ quantity: Number(requestQuantities[product.id] || 1) }),
      });
      setNotice(`Your request for ${product.name} was sent to the business owner.`);
    } catch (requestErrorValue) {
      setRequestError(requestErrorValue.message);
    }
  }

  if (error) {
    return (
      <section className="page-section">
        <p>{error}</p>
        <Link to="/businesses">Back to businesses</Link>
      </section>
    );
  }
  if (!business) return <section className="page-section"><p>Loading shop…</p></section>;

  const supportsIndividualItems = ['market', 'grocery', 'groceries'].includes(
    business.category?.trim().toLowerCase(),
  );
  const hasWebsite = isSafeHttpUrl(business.website_url);

  return (
    <section className="shop-detail">
      {business.logo_url && <img src={business.logo_url} alt={business.name} />}
      <p className="eyebrow">
        {business.category}
        {business.area ? ` · ${business.area}` : ''}
        {business.city ? ` · ${business.city}` : ''}
        {business.is_verified ? ' · Verified' : ''}
      </p>
      <h1>{business.name}</h1>
      <p className="shop-description">
        {business.description || 'More about this business will be added soon.'}
      </p>
      <ServicePeople businessId={business.id} category={business.category} isOwner={isOwner} />
      {business.address && <p>{business.address}</p>}

      <div className="shop-engagement-bar" aria-label="Shop interactions">
        <button
          type="button"
          className={`shop-action-pill${recommended ? ' is-active' : ''}`}
          onClick={handleRecommend}
          aria-pressed={recommended}
        >
          {recommended ? '★ Recommended' : '☆ Recommend'}
        </button>
        {!isOwner && (
          <button
            type="button"
            className={`shop-action-pill${isBookmarked ? ' is-active' : ''}`}
            onClick={toggleBookmark}
            disabled={bookmarkPending}
            aria-pressed={isBookmarked}
          >
            {isBookmarked ? 'Saved' : 'Save shop'} ({bookmarkCount})
          </button>
        )}
        <button type="button" className="shop-action-pill" onClick={handleShare}>
          Share shop
        </button>
        {hasWebsite ? (
          <a
            className="button button-small"
            href={business.website_url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => trackWebsiteView(business.id, 'shop_detail', 'external_website')}
          >
            Visit website ↗
          </a>
        ) : (
          <Link className="button button-small" to={`/businesses/${business.id}/website`}>
            View shop website
          </Link>
        )}
        {business.phone && (
          <a
            className="shop-action-pill"
            href={`tel:${business.phone}`}
            onClick={() => trackShopInteraction(business.id, 'contact', { channel: 'phone' })}
          >
            Call shop
          </a>
        )}
        {business.email && (
          <a
            className="shop-action-pill"
            href={`mailto:${business.email}`}
            onClick={() => trackShopInteraction(business.id, 'contact', { channel: 'email' })}
          >
            Email shop
          </a>
        )}
      </div>

      {notice && (
        <p className="form-success shop-notice" role="status">
          {notice}{' '}
          {!localStorage.getItem('local-listing-token') && notice.includes('Sign in') && (
            <Link className="text-link" to="/login">Sign in</Link>
          )}
        </p>
      )}

      {supportsIndividualItems ? (
        <MarketInventory businessId={business.id} isOwner={isOwner} />
      ) : (
        <>
          <h2>Listings</h2>
          {requestError && <p className="form-error" role="alert">{requestError}</p>}
          {products.length === 0 && <p>No listings yet.</p>}
          <div className="directory-grid">
            {products.map((p) => {
              const isSelected = selectedProductId === p.id;
              return (
                <article
                  className={`directory-card product-interactive-card${isSelected ? ' is-selected' : ''}`}
                  key={p.id}
                >
                  <h3>{p.name}</h3>
                  <div className="item-hover-actions" aria-label="Item options">
                    <button type="button" className="item-hover-trigger" aria-label="Show item options">=</button>
                    <div className="item-hover-menu">
                      <button type="button" aria-label="Share item" title="Share"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V3m0 0L7 8m5-5 5 5M5 13v6h14v-6" /></svg></button>
                      <button type="button" aria-label="Chat about item" title="Chat"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H6l-3 2v-6.5A7.5 7.5 0 1 1 20 11.5Z" /><path d="M8 11h.01M12 11h.01M16 11h.01" /></svg></button>
                    </div>
                  </div>
                  <p>{p.description}</p>
                  <p><strong>৳{Number(p.price)}</strong> · Stock: {p.stock_quantity}</p>
                  <button
                    type="button"
                    className="category-tab"
                    onClick={() => inspectProduct(p)}
                    aria-expanded={isSelected}
                  >
                    {isSelected ? 'Viewing details ✓' : 'Inspect item'}
                  </button>
                  {isSelected && <ProductPhotoGallery businessId={business.id} product={p} />}
                  {!isOwner && (
                    <div className="product-request-controls">
                      <label>Quantity<input type="number" min="1" step="1" value={requestQuantities[p.id] || 1} onChange={(event) => setRequestQuantities((current) => ({ ...current, [p.id]: event.target.value }))} /></label>
                      <button type="button" className="button button-small" onClick={() => requestProduct(p)}>Request item</button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </>
      )}
      <div className="shop-footer-links">
        <Link className="text-link" to="/businesses">← Back to businesses</Link>
        <Link className="text-link" to="/trending">View trending virtual shops →</Link>
      </div>
    </section>
  );
}
