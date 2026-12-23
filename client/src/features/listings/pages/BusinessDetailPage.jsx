import BusinessMapLink from '../../map-search/BusinessMapLink.jsx';
import ListingPhoto from '../../bookmarks/components/ListingPhoto.jsx';
import SubscribeButton from '../../subscriptions/SubscribeButton.jsx';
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
import { AddToCart } from '../../payments/Cart.jsx';
import ServicePeople from '../../services/components/ServicePeople.jsx';
import ProductPhotoGallery, { InspectItemButton, ItemThumbnail } from '../components/ProductPhotoGallery.jsx';
import ItemHoverMenu from '../components/ItemHoverMenu.jsx';
import ShopNotificationForm from '../../notifications/components/ShopNotificationForm.jsx';
import ShareBusinessButton from '../components/ShareBusinessButton.jsx';
import RequestFeature from '../../feature-requests/RequestFeature.jsx';
import AdminVerification from '../../verification/AdminVerification.jsx';
import VerificationStatus, { useVerificationUpdates } from '../../verification/VerificationStatus.jsx';
import ListedCategories from '../../listed-categories/ListedCategories.jsx';
import { splitCatalog } from '../../listed-categories/catalog.js';
import RemindMeModal from '../../reminders/components/RemindMeModal.jsx';

const RECOMMENDED_STORAGE_KEY = 'local-listing-recommended-shops';

function loadRecommendedIds() {
  try {
    return new Set(JSON.parse(localStorage.getItem(RECOMMENDED_STORAGE_KEY) || '[]'));
  } catch {
    return new Set();
  }
}

export default function BusinessDetailPage({ user }) {
  const { businessId } = useParams();
  return <VirtualShop key={businessId} businessId={businessId} user={user} />;
}

function VirtualShop({ businessId, user }) {
  const verificationRevision = useVerificationUpdates();
  const location = useLocation();
  const [business, setBusiness] = useState(null);
  const [products, setProducts] = useState([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const isOwner = Boolean(user && user.id === business?.owner_id);
  const [recommended, setRecommended] = useState(() => loadRecommendedIds().has(businessId));
  const [selectedProductId, setSelectedProductId] = useState(null);
  const [requestQuantities, setRequestQuantities] = useState({});
  const [requestError, setRequestError] = useState('');
  const [remindOpen, setRemindOpen] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setNotice('');
    setError('');
    setRecommended(loadRecommendedIds().has(businessId));

    apiRequest(`/businesses/${businessId}`, { signal })
      .then(({ business: value }) => {
        if (signal.aborted) return;
        setBusiness(value);

        const visitSource = location.state?.source || 'direct';
        trackShopVisit(value.id, visitSource);
      })
      .catch((e) => { if (!signal.aborted) setError(e.message); });

    apiRequest(`/businesses/${businessId}/products`, { signal })
      .then(({ data }) => { if (!signal.aborted) setProducts(data); })
      .catch(e => { if (!signal.aborted) setRequestError(e.message); });
    return () => controller.abort();
  }, [businessId, location.state, verificationRevision]);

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
  const { listed, inventory } = splitCatalog(business.category, products);

  return (
    <section className="shop-detail">
      <ListingPhoto key={business.id} business={business} showBookmark={!isOwner && business.status === 'active'} detail />
      <p className="eyebrow">
        {business.category}
        {business.area ? ` · ${business.area}` : ''}
        {business.city ? ` · ${business.city}` : ''}
      </p>
      <h1>{business.name}</h1>
      <div className="verification-actions">
        <VerificationStatus shop={business} />
        {business.status === 'pending' && <small>Private preview</small>}
        {isOwner && !business.is_verified && <Link className="text-link" to={`/verification/${business.id}`}>
          {business.verification_pending ? 'View progress' : 'Verify Business'}
        </Link>}
      </div>
      {user?.isMainAdmin && <AdminVerification business={business} onDecision={update => setBusiness(current => ({ ...current, ...update }))} />}
      <p className="shop-description">
        {business.description || 'More about this business will be added soon.'}
      </p>
      <ServicePeople businessId={business.id} category={business.category} isOwner={isOwner} />
      <div className="business-address"><span>{business.address}</span><BusinessMapLink business={business} /></div>

      {business.status !== 'pending' && <div className="shop-engagement-bar" aria-label="Shop interactions">
        <button
          type="button"
          className={`shop-action-pill${recommended ? ' is-active' : ''}`}
          onClick={handleRecommend}
          aria-pressed={recommended}
        >
          {recommended ? '★ Recommended' : '☆ Recommend'}
        </button>
        {!isOwner && <SubscribeButton key={business.id} business={business}
          onChange={value => setBusiness(current => ({ ...current, is_subscribed: value }))} />}
        <ShareBusinessButton
          businessId={business.id}
          businessName={business.name}
          onCopy={() => trackShopInteraction(business.id, 'share')}
          onEmail={() => trackShopInteraction(business.id, 'share', { channel: 'email' })}
        />
        <button
          type="button"
          className="shop-action-pill"
          onClick={() => setRemindOpen(true)}
        >
          Remind me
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
      </div>}

      {notice && (
        <p className="form-success shop-notice" role="status">
          {notice}{' '}
          {!localStorage.getItem('local-listing-token') && notice.includes('Sign in') && (
            <Link className="text-link" to="/login">Sign in</Link>
          )}
        </p>
      )}

      {business.status !== 'pending' && localStorage.getItem('local-listing-token') && (
        <ShopNotificationForm key={`${business.id}-${isOwner}`} businessId={business.id} isOwner={isOwner} />
      )}
      {supportsIndividualItems ? (
        <MarketInventory
          businessId={business.id}
          businessName={business.name}
          ownerId={business.owner_id}
          ownerName={business.owner_name}
          isOwner={isOwner}
        />
      ) : (
        <>
          <ListedCategories key={business.id} business={business} items={listed} onShared={setNotice} hash={location.hash} />
          {(!listed.length || inventory.length > 0) && <h2>Listings</h2>}
          {requestError && <p className="form-error" role="alert">{requestError}</p>}
          {products.length === 0 && <p>No listings yet.</p>}
          <div className="directory-grid">
            {inventory.map((p) => {
              const isSelected = selectedProductId === p.id;
              return (
                <article
                  className={`directory-card product-interactive-card${isSelected ? ' is-selected' : ''}`}
                  key={p.id}
                >
                  <ItemThumbnail businessId={business.id} product={p} />
                  <h3>{p.name}</h3>
                  <ItemHoverMenu
                    businessId={business.id}
                    businessName={business.name}
                    ownerId={business.owner_id}
                    ownerName={business.owner_name}
                    product={p}
                    onShared={(msg) => setNotice(msg)}
                  />
                  <p>{p.description}</p>
                  <p><strong>৳{Number(p.price)}</strong> · Stock: {p.stock_quantity}</p>
                  <InspectItemButton expanded={isSelected} onClick={() => inspectProduct(p)} />
                  {isSelected && <ProductPhotoGallery businessId={business.id} product={p} enableMagnifier />}
                  {!isOwner && business.status !== 'pending' && (
                    <div className="product-request-controls">
                      <label>Quantity<input type="number" min="1" step="1" value={requestQuantities[p.id] || 1} onChange={(event) => setRequestQuantities((current) => ({ ...current, [p.id]: event.target.value }))} /></label>
                      <button type="button" className="button button-small" onClick={() => requestProduct(p)}>Request item</button>
                      <AddToCart product={p} quantity={requestQuantities[p.id]} businessId={business.id} businessName={business.name} />
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </>
      )}
      <div className="shop-footer-links">
        {isOwner && business.status !== 'pending' && <RequestFeature key={business.id} business={business} />}
        <Link className="text-link" to="/businesses">← Back to businesses</Link>
        <Link className="text-link" to="/trending">View trending virtual shops →</Link>
      </div>
      <RemindMeModal
        open={remindOpen}
        onClose={() => setRemindOpen(false)}
        businessId={business.id}
        businessName={business.name}
        defaultKind={business.category?.trim().toLowerCase() === 'haircut' ? 'service' : 'good'}
        onCreated={(reminder) => setNotice(`Recurring reminder "${reminder.title}" saved.`)}
      />
    </section>
  );
}
