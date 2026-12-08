import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { apiRequest } from '../../../api/http.js';
import { InspectItemPhotos, ItemThumbnail } from '../components/ProductPhotoGallery.jsx';
import { isSafeHttpUrl, trackShopInteraction, trackWebsiteView } from '../../../api/analytics.js';

export default function ShopWebsitePage() {
  const { businessId } = useParams();
  const [business, setBusiness] = useState(null);
  const [products, setProducts] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    setError('');
    apiRequest(`/businesses/${businessId}`)
      .then(({ business: value }) => {
        setBusiness(value);
        trackWebsiteView(value.id, 'shop_website', 'virtual_shop_website');
      })
      .catch((e) => setError(e.message));

    apiRequest(`/businesses/${businessId}/products`)
      .then(({ data }) => setProducts(data))
      .catch(() => {});
  }, [businessId]);

  if (error) {
    return (
      <section className="page-section">
        <p className="form-error">{error}</p>
        <Link className="text-link" to="/businesses">← Back to businesses</Link>
      </section>
    );
  }

  if (!business) {
    return <section className="page-section"><p>Loading storefront website…</p></section>;
  }

  const hasExternalWebsite = isSafeHttpUrl(business.website_url);

  return (
    <section className="shop-website-page">
      <div className="shop-website-banner">
        <div className="shop-website-top-bar">
          <Link className="text-link" to={`/businesses/${business.id}`}>← Back to virtual shop</Link>
          <Link className="text-link" to="/trending">Trending rankings →</Link>
        </div>

        <div className="shop-website-hero">
          {business.logo_url ? (
            <img className="shop-website-logo" src={business.logo_url} alt={business.name} />
          ) : (
            <span className="shop-website-avatar" aria-hidden="true">
              {business.name.slice(0, 1).toUpperCase()}
            </span>
          )}
          <div>
            <p className="eyebrow">
              Official Storefront · {business.category}
              {business.area ? ` · ${business.area}` : ''}
              {business.city ? ` · ${business.city}` : ''}
              {business.is_verified ? ' · Verified Business' : ''}
            </p>
            <h1>{business.name}</h1>
            <p className="shop-website-copy">
              {business.description || 'Welcome to our local storefront website on Local Listing.'}
            </p>
            <div className="shop-website-cta">
              <Link className="button button-small" to={`/businesses/${business.id}`}>
                Order / Interact in Shop
              </Link>
              {hasExternalWebsite && (
                <a
                  className="category-tab"
                  href={business.website_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => trackWebsiteView(business.id, 'shop_website', 'external_website')}
                >
                  Open external URL ↗
                </a>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="shop-website-body">
        <div className="shop-website-info-grid">
          <article className="shop-website-info-card">
            <p className="eyebrow">Location</p>
            <h3>Visit us</h3>
            <p>{business.address || [business.area, business.city].filter(Boolean).join(', ') || 'Local storefront'}</p>
          </article>
          <article className="shop-website-info-card">
            <p className="eyebrow">Contact</p>
            <h3>Reach out</h3>
            <p>
              {business.phone ? (
                <a
                  className="text-link"
                  href={`tel:${business.phone}`}
                  onClick={() => trackShopInteraction(business.id, 'contact', { channel: 'phone' }, 'shop_website')}
                >
                  {business.phone}
                </a>
              ) : (
                'Phone not listed'
              )}
            </p>
            {business.email && (
              <p>
                <a
                  className="text-link"
                  href={`mailto:${business.email}`}
                  onClick={() => trackShopInteraction(business.id, 'contact', { channel: 'email' }, 'shop_website')}
                >
                  {business.email}
                </a>
              </p>
            )}
          </article>
          <article className="shop-website-info-card">
            <p className="eyebrow">Catalog</p>
            <h3>Active offerings</h3>
            <p>{products.length} {products.length === 1 ? 'item' : 'items'} available</p>
          </article>
        </div>

        <section className="shop-website-catalog">
          <h2>Featured products &amp; services</h2>
          {products.length === 0 ? (
            <p className="trending-shop-desc">No items published in this storefront catalog yet.</p>
          ) : (
            <div className="directory-grid">
              {products.map((product) => (
                <article className="directory-card" key={product.id}>
                  <ItemThumbnail businessId={business.id} product={product} />
                  <div className="item-hover-actions" aria-label="Item options">
                    <button type="button" className="item-hover-trigger" aria-label="Show item options">=</button>
                    <div className="item-hover-menu">
                      <button type="button" aria-label="Share item" title="Share"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V3m0 0L7 8m5-5 5 5M5 13v6h14v-6" /></svg></button>
                      <button type="button" aria-label="Chat about item" title="Chat"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H6l-3 2v-6.5A7.5 7.5 0 1 1 20 11.5Z" /><path d="M8 11h.01M12 11h.01M16 11h.01" /></svg></button>
                    </div>
                  </div>
                  {product.category && <p className="eyebrow">{product.category}</p>}
                  <h3>{product.name}</h3>
                  {product.description && <p>{product.description}</p>}
                  <p>
                    <strong>৳{Number(product.price)}</strong> · Stock: {product.stock_quantity}
                  </p>
                  <InspectItemPhotos businessId={business.id} product={product} />
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </section>
  );
}
