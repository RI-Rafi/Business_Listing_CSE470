import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { apiRequest } from '../../../api/http.js';

export default function BusinessDetailPage() {
  const { businessId } = useParams();
  const [business, setBusiness] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    apiRequest(`/businesses/${businessId}`).then(({ business: value }) => setBusiness(value)).catch((e) => setError(e.message));
  }, [businessId]);
  if (error) return <section className="page-section"><p>{error}</p><Link to="/businesses">Back to businesses</Link></section>;
  if (!business) return <section className="page-section"><p>Loading shop…</p></section>;
  return <section className="shop-detail">{business.logo_url && <img src={business.logo_url} alt={business.name} />}<p className="eyebrow">{business.category}{business.city ? ` · ${business.city}` : ''}</p><h1>{business.name}</h1><p className="shop-description">{business.description || 'More about this business will be added soon.'}</p>{business.address && <p>{business.address}</p>}<Link className="text-link" to="/businesses">← Back to businesses</Link></section>;
}
