import { useState } from 'react';
import { apiRequest } from '../../../api/http.js';
import ProductPhotoPicker, { productFormData } from './ProductPhotoPicker.jsx';
import ProductPhotoGallery, { InspectItemPhotos, ItemThumbnail } from './ProductPhotoGallery.jsx';

export default function OwnerProductManager({ businessId }) {
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [products, setProducts] = useState([]);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(null);
  const [adding, setAdding] = useState(false);
  const [newPhotos, setNewPhotos] = useState([]);
  const [editPhotos, setEditPhotos] = useState([]);
  const [newThumbnail, setNewThumbnail] = useState(null);
  const [editThumbnail, setEditThumbnail] = useState(null);
  const [removedIds, setRemovedIds] = useState([]);
  const [saving, setSaving] = useState(false);
  const [newItem, setNewItem] = useState({ name: '', description: '', price: '', stockQuantity: '0', category: '' });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function toggleOpen() {
    const nextOpen = !open;
    setOpen(nextOpen);
    setError('');
    setNotice('');
    if (!nextOpen || loaded || loading) return;

    setLoading(true);
    try {
      const { data } = await apiRequest(`/businesses/${businessId}/products`);
      setProducts(data);
      setLoaded(true);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  async function startListing() {
    setOpen(true);
    setAdding(true);
    setEditingId(null);
    setForm(null);
    setError('');
    setNotice('');
    if (loaded || loading) return;

    setLoading(true);
    try {
      const { data } = await apiRequest(`/businesses/${businessId}/products`);
      setProducts(data);
      setLoaded(true);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  function startEdit(product) {
    setRemovedIds([]);
    setEditThumbnail(null);
    setEditPhotos([]);
    setAdding(false);
    setEditingId(product.id);
    setForm({
      name: product.name,
      description: product.description || '',
      price: String(product.price),
      stockQuantity: String(product.stock_quantity),
      category: product.category || '',
    });
    setError('');
    setNotice('');
  }

  async function saveNewItem(event) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const { product } = await apiRequest(`/businesses/${businessId}/products`, {
        method: 'POST',
        body: productFormData(newItem, newPhotos, newThumbnail),
      });
      setProducts((current) => [product, ...current]);
      setNewItem({ name: '', description: '', price: '', stockQuantity: '0', category: '' });
      setAdding(false);
      setNewPhotos([]);
      setNewThumbnail(null);
      setNotice('Item listed.');
    } catch (requestError) {
      setError(requestError.message);
    } finally { setSaving(false); }
  }

  async function saveEdit(event) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const { product } = await apiRequest(`/businesses/${businessId}/products/${editingId}`, {
        method: 'PUT',
        body: productFormData({ ...form, removePhotoIds: removedIds.join(',') }, editPhotos, editThumbnail),
      });
      setProducts((current) => current.map((item) => item.id === product.id ? product : item));
      setEditingId(null);
      setForm(null);
      setNotice('Item updated.');
    } catch (requestError) {
      setError(requestError.message);
    } finally { setSaving(false); }
  }

  return (
    <section className="owner-product-manager">
      <div className="owner-product-actions">
        <button type="button" className="button button-small" onClick={startListing}>List an item</button>
        <button type="button" className="category-tab" aria-expanded={open} onClick={toggleOpen}>
          {open ? 'Hide items' : 'Manage items'}
        </button>
      </div>
      {open && (
        <div className="owner-product-list">
          {error && <p className="form-error" role="alert">{error}</p>}
          {notice && <p className="form-success" role="status">{notice}</p>}
          {loading && <p>Loading items…</p>}
          {!loading && loaded && products.length === 0 && <p>No listed items for this business yet.</p>}
          {!loading && adding && (
            <form className="owner-product-edit" onSubmit={saveNewItem}>
              <h4>List a new item</h4>
              <label>Item name<input required minLength="2" maxLength="160" value={newItem.name} onChange={(event) => setNewItem({ ...newItem, name: event.target.value })} /></label>
              <label>Description<textarea maxLength="2000" value={newItem.description} onChange={(event) => setNewItem({ ...newItem, description: event.target.value })} /></label>
              <label>Price (BDT)<input required type="number" min="0" step="0.01" value={newItem.price} onChange={(event) => setNewItem({ ...newItem, price: event.target.value })} /></label>
              <label>Quantity<input required type="number" min="0" step="1" value={newItem.stockQuantity} onChange={(event) => setNewItem({ ...newItem, stockQuantity: event.target.value })} /></label>
              <label>Category<input maxLength="100" value={newItem.category} onChange={(event) => setNewItem({ ...newItem, category: event.target.value })} /></label>
              <ProductPhotoPicker photos={newPhotos} thumbnailChoice={newThumbnail} onThumbnail={setNewThumbnail} onChange={setNewPhotos} />
              <button className="button button-small" disabled={saving}>{saving ? 'Saving…' : 'Save item'}</button>
              <button type="button" className="category-tab" onClick={() => setAdding(false)}>Cancel</button>
            </form>
          )}
          {products.map((product) => (
            <article className="owner-product-row" key={product.id}>
              {editingId === product.id ? (
                <form className="owner-product-edit" onSubmit={saveEdit}>
                  <label>Item name<input required minLength="2" maxLength="160" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
                  <label>Description<textarea maxLength="2000" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
                  <label>Price (BDT)<input required type="number" min="0" step="0.01" value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} /></label>
                  <label>Quantity<input required type="number" min="0" step="1" value={form.stockQuantity} onChange={(event) => setForm({ ...form, stockQuantity: event.target.value })} /></label>
                  <label>Category<input maxLength="100" value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })} /></label>
                  <ProductPhotoGallery businessId={businessId} product={product} removedIds={removedIds}
                    thumbnailChoice={editThumbnail} onThumbnail={setEditThumbnail}
                    onRemove={id => {
                      setRemovedIds(current => [...current, id]);
                      if (editThumbnail === id) setEditThumbnail(null);
                    }} />
                  <ProductPhotoPicker photos={editPhotos} thumbnailChoice={editThumbnail} onThumbnail={setEditThumbnail} onChange={setEditPhotos} savedCount={Math.max(0, product.photo_count - removedIds.length)} />
                  <button className="button button-small" disabled={saving}>{saving ? 'Saving…' : 'Save item'}</button>
                  <button type="button" className="category-tab" onClick={() => { setEditingId(null); setForm(null); }}>Cancel</button>
                </form>
              ) : (
                <div className="owner-product-summary">
                  <div className="owner-product-heading">
                    <button type="button" className="category-tab" onClick={() => startEdit(product)}>Edit item</button>
                    <h4>{product.name}</h4>
                  </div>
                  <ItemThumbnail businessId={businessId} product={product} />
                  <div>
                    <p>৳{Number(product.price).toFixed(2)} · Stock: {product.stock_quantity}</p>
                    {product.description && <p>{product.description}</p>}
                  </div>
                  <InspectItemPhotos businessId={businessId} product={product} />
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
