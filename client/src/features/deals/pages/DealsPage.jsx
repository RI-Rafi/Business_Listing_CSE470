import { useEffect, useState } from 'react';
import { apiRequest } from '../../../api/http.js';

export default function DealsPage() {
  const [deals, setDeals] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    apiRequest('/deals')
      .then(({ data }) => setDeals(data))
      .catch((requestError) => setError(requestError.message));
  }, []);

  return (
    <section className="page-section mal-page">
      <p className="eyebrow">Dhaka offers</p>
      <h1>Deals & restocks</h1>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="mal-card-grid">
        {deals.map((deal) => (
          <article className="mal-card" key={deal.id}>
            <p className="eyebrow">{deal.kind} · {deal.business_name}</p>
            <h2>{deal.title}</h2>
            {deal.product_name && <p><strong>Product:</strong> {deal.product_name}</p>}
            <div className="rich-text" dangerouslySetInnerHTML={{ __html: deal.description }} />
            {deal.discount_percent !== null && <p><strong>{Number(deal.discount_percent)}% off</strong></p>}
            {deal.expires_at && <p>Ends {new Date(deal.expires_at).toLocaleString()}</p>}
          </article>
        ))}
      </div>
      {!deals.length && <p>No active deals or restocks right now.</p>}
    </section>
  );
}
