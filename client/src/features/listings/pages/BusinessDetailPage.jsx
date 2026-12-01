
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { apiRequest } from '../../../api/http.js';
import MarketInventory from '../../individual-listings/components/MarketInventory.jsx';
import BookmarkButton from '../../bookmarks/components/BookmarkButton.jsx';

export default function BusinessDetailPage() {
  const { businessId } = useParams();
  const [business, setBusiness] = useState(null);
  const [products, setProducts] = useState([]);
  const [error, setError] = useState('');
  const [isOwner, setIsOwner] = useState(false);

  useEffect(() => {
    apiRequest(`/businesses/${businessId}`)
      .then(async ({ business: value }) => {
        setBusiness(value);

        try {
          const { data } = await apiRequest('/businesses/mine');
          setIsOwner(
            data.some((owned) => String(owned.id) === String(businessId))
          );
        } catch {}
      })
      .catch((e) => setError(e.message));

    apiRequest(`/businesses/${businessId}/products`)
      .then(({ data }) => setProducts(data))
      .catch(() => {});
  }, [businessId]);

  if (error) {
    return (
      <section className="page-section">
        <p>{error}</p>
        <Link to="/businesses">Back to businesses</Link>
      </section>
    );
  }

  if (!business) {
    return (
      <section className="page-section">
        <p>Loading shop…</p>
      </section>
    );
  }

  const supportsIndividualItems = [
    'market',
    'grocery',
    'groceries'
  ].includes(business.category?.trim().toLowerCase());

  return (
    <section className="shop-detail">
      {business.logo_url && (
        <img src={business.logo_url} alt={business.name} />
      )}

      <p className="eyebrow">
        {business.category}
        {business.area ? ` · ${business.area}` : ''}
        {business.city ? ` · ${business.city}` : ''}
      </p>

      <h1>{business.name}</h1>

      {!isOwner && <BookmarkButton businessId={business.id} />}

      <p className="shop-description">
        {business.description || 'More about this business will be added soon.'}
      </p>

      {business.address && <p>{business.address}</p>}

      {supportsIndividualItems ? (
        <MarketInventory businessId={business.id} isOwner={isOwner} />
      ) : (
        <>
          <h2>Listings</h2>

          {products.length === 0 && <p>No listings yet.</p>}

          <div className="directory-grid">
            {products.map((p) => (
              <article className="directory-card" key={p.id}>
                <h3>{p.name}</h3>
                <p>{p.description}</p>
                <p>
                  <strong>৳{Number(p.price)}</strong>
                  {' · '}
                  Stock: {p.stock_quantity}
                </p>
              </article>
            ))}
          </div>
        </>
      )}

      <Link className="text-link" to="/businesses">
        ← Back to businesses
      </Link>
    </section>
  );
}
