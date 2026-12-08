import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { apiRequest } from '../../../api/http.js';
import { InspectItemPhotos, ItemThumbnail } from '../components/ProductPhotoGallery.jsx';
import { isSafeHttpUrl, trackShopInteraction, trackWebsiteView } from '../../../api/analytics.js';
import ItemHoverMenu from '../components/ItemHoverMenu.jsx';

export default function ShopWebsitePage() {
  const { businessId } = useParams();
  const [business, setBusiness] = useState(null);
  const [products, setProducts] = useState([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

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
          {notice && <p className="form-success shop-notice" role="status">{notice}</p>}
          {products.length === 0 ? (
            <p className="trending-shop-desc">No items published in this storefront catalog yet.</p>
          ) : (
            <div className="directory-grid">
              {products.map((product) => (
                <article className="directory-card" key={product.id}>
                  <ItemThumbnail businessId={business.id} product={product} />
                  <ItemHoverMenu
                    businessId={business.id}
                    businessName={business.name}
                    ownerId={business.owner_id}
                    ownerName={business.owner_name}
                    product={product}
                    onShared={(msg) => setNotice(msg)}
                  />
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
