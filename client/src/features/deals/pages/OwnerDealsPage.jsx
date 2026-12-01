import { useEffect, useState } from 'react';
import { apiRequest } from '../../../api/http.js';

const emptyForm = { businessId: '', productId: '', kind: 'deal', title: '', description: '', discountPercent: '', originalPrice: '', salePrice: '', expiresAt: '' };

export default function OwnerDealsPage() {
  const [deals, setDeals] = useState([]);
  const [businesses, setBusinesses] = useState([]);
  const [products, setProducts] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [error, setError] = useState('');

  async function load() {
    const [mine, myDeals] = await Promise.all([apiRequest('/businesses/mine'), apiRequest('/deals/mine')]);
    setBusinesses(mine.data);
    setDeals(myDeals.data);
  }

  useEffect(() => { load().catch((requestError) => setError(requestError.message)); }, []);

  useEffect(() => {
    if (!form.businessId) { setProducts([]); return; }
    apiRequest(`/businesses/${form.businessId}/products`)
      .then(({ data }) => setProducts(data))
      .catch((requestError) => setError(requestError.message));
  }, [form.businessId]);

  async function submit(event) {
    event.preventDefault();
    setError('');
    try {
      const body = { ...form, productId: form.productId || null };
      if (editingId) await apiRequest(`/deals/${editingId}`, { method: 'PUT', body: JSON.stringify(body) });
      else await apiRequest('/deals', { method: 'POST', body: JSON.stringify(body) });
      setForm(emptyForm); setEditingId(null); await load();
    } catch (requestError) { setError(requestError.message); }
  }

  async function remove(id) {
    if (!window.confirm('Delete this deal or restock notice?')) return;
    try { await apiRequest(`/deals/${id}`, { method: 'DELETE' }); await load(); }
    catch (requestError) { setError(requestError.message); }
  }

  function edit(deal) {
    setEditingId(deal.id);
    setForm({
      businessId: deal.business_id,
      productId: deal.product_id || '',
      kind: deal.kind,
      title: deal.title,
      description: deal.description || '',
      discountPercent: deal.discount_percent ?? '',
      originalPrice: deal.original_price ?? '',
      salePrice: deal.sale_price ?? '',
      expiresAt: deal.expires_at ? new Date(deal.expires_at).toISOString().slice(0, 16) : '',
    });
  }

  return (
    <section className="page-section mal-page">
      <p className="eyebrow">Owner workspace</p>
      <h1>Manage deals & restocks</h1>
      {error && <p className="form-error" role="alert">{error}</p>}
      <form className="listing-form mal-form" onSubmit={submit}>
        <label>Business
          <select required value={form.businessId} onChange={(event) => setForm({ ...form, businessId: event.target.value, productId: '' })}>
            <option value="">Select business</option>
            {businesses.map((business) => <option key={business.id} value={business.id}>{business.name}</option>)}
          </select>
        </label>
        <label>Type
          <select value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value })}><option value="deal">Deal</option><option value="restock">Restock notice</option></select>
        </label>
        <label>Product {form.kind === 'restock' ? '(required)' : '(optional)'}
          <select value={form.productId} onChange={(event) => setForm({ ...form, productId: event.target.value })}><option value="">No product</option>{products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}</select>
        </label>
        <label>Title<input required maxLength="160" value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></label>
        <label className="field-wide">Description<textarea rows="4" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
        <label>Discount %<input type="number" min="0" max="100" step="0.01" value={form.discountPercent} onChange={(event) => setForm({ ...form, discountPercent: event.target.value })} /></label>
        <label>Original price<input type="number" min="0" step="0.01" value={form.originalPrice} onChange={(event) => setForm({ ...form, originalPrice: event.target.value })} /></label>
        <label>Sale price<input type="number" min="0" step="0.01" value={form.salePrice} onChange={(event) => setForm({ ...form, salePrice: event.target.value })} /></label>
        <label>Expires at<input type="datetime-local" value={form.expiresAt} onChange={(event) => setForm({ ...form, expiresAt: event.target.value })} /></label>
        <button className="button">{editingId ? 'Save changes' : 'Publish'}</button>
        {editingId && <button type="button" className="button button-secondary" onClick={() => { setEditingId(null); setForm(emptyForm); }}>Cancel</button>}
      </form>
      <div className="mal-card-grid">
        {deals.map((deal) => (
          <article className="mal-card" key={deal.id}>
            <p className="eyebrow">{deal.kind} · {deal.business_name}</p><h2>{deal.title}</h2>
            {deal.product_name && <p>{deal.product_name}</p>}
            <div className="mal-actions"><button className="button button-small" onClick={() => edit(deal)}>Edit</button><button className="button button-secondary button-small" onClick={() => remove(deal.id)}>Delete</button></div>
          </article>
        ))}
      </div>
    </section>
  );
}
