import { useEffect, useState } from 'react';
import { apiRequest } from '../../../api/http.js';
import ProductPhotoPicker, { productFormData } from './ProductPhotoPicker.jsx';
import ProductPhotoGallery, { InspectItemPhotos, ItemThumbnail } from './ProductPhotoGallery.jsx';

const emptyItem = { name: '', description: '', price: '', stockQuantity: '0', category: '' };

export default function OwnerProductManager({ businessId }) {
  const [panel, setPanel] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [products, setProducts] = useState([]);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(null);
  const [newPhotos, setNewPhotos] = useState([]);
  const [editPhotos, setEditPhotos] = useState([]);
  const [newThumbnail, setNewThumbnail] = useState(null);
  const [editThumbnail, setEditThumbnail] = useState(null);
  const [removedIds, setRemovedIds] = useState([]);
  const [saving, setSaving] = useState(false);
  const [newItem, setNewItem] = useState(emptyItem);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (panel !== 'manage' || loaded) return;
    const controller = new AbortController();
    apiRequest(`/businesses/${businessId}/products`, { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        setProducts(data);
        setLoaded(true);
      })
      .catch((requestError) => {
        if (!controller.signal.aborted) setError(requestError.message);
      });
    return () => controller.abort();
  }, [businessId, panel, loaded]);

  function showPanel(nextPanel) {
    setPanel(nextPanel);
    setError('');
    setNotice('');
  }

  function startListing() {
    showPanel('add');
    setEditingId(null);
    setForm(null);
  }

  function closeNewItem() {
    showPanel(null);
    setNewItem(emptyItem);
    setNewPhotos([]);
    setNewThumbnail(null);
  }

  function startEdit(product) {
    setRemovedIds([]);
    setEditThumbnail(null);
    setEditPhotos([]);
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
      if (loaded) setProducts((current) => [product, ...current]);
      closeNewItem();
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
        <button type="button" className="button button-small" disabled={saving} aria-expanded={panel === 'add'} aria-controls={`new-item-${businessId}`} onClick={startListing}>List an item</button>
        <button type="button" className="category-tab manage-items-toggle" disabled={saving} aria-expanded={panel === 'manage'} aria-controls={`owner-items-${businessId}`} onClick={() => showPanel(panel === 'manage' ? null : 'manage')}>
          Manage items
        </button>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="form-success" role="status">{notice}</p>}
      <div id={`new-item-${businessId}`} hidden={panel !== 'add'}>
        {panel === 'add' && (
          <form className="owner-product-edit" onSubmit={saveNewItem}>
            <h4>List a new item</h4>
            <label>Item name<input required minLength="2" maxLength="160" value={newItem.name} onChange={(event) => setNewItem({ ...newItem, name: event.target.value })} /></label>
            <label>Description<textarea maxLength="2000" value={newItem.description} onChange={(event) => setNewItem({ ...newItem, description: event.target.value })} /></label>
            <label>Price (BDT)<input required type="number" min="0" step="0.01" value={newItem.price} onChange={(event) => setNewItem({ ...newItem, price: event.target.value })} /></label>
            <label>Quantity<input required type="number" min="0" step="1" value={newItem.stockQuantity} onChange={(event) => setNewItem({ ...newItem, stockQuantity: event.target.value })} /></label>
            <label>Category<input maxLength="100" value={newItem.category} onChange={(event) => setNewItem({ ...newItem, category: event.target.value })} /></label>
            <ProductPhotoPicker photos={newPhotos} thumbnailChoice={newThumbnail} onThumbnail={setNewThumbnail} onChange={setNewPhotos} />
            <div className="owner-item-form-actions">
              <button className="button button-small" disabled={saving}>{saving ? 'Saving…' : 'Save item'}</button>
              <button type="button" className="category-tab" disabled={saving} onClick={closeNewItem}>Cancel</button>
            </div>
          </form>
        )}
      </div>
      <div id={`owner-items-${businessId}`} hidden={panel !== 'manage'}>
        {panel === 'manage' && <div className="owner-product-list">
          {!loaded && !error && <p>Loading items…</p>}
          {loaded && products.length === 0 && <p>No listed items for this business yet.</p>}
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
                  <div className="owner-item-form-actions">
                    <button className="button button-small" disabled={saving}>{saving ? 'Saving…' : 'Save item'}</button>
                    <button type="button" className="category-tab" onClick={() => { setEditingId(null); setForm(null); }}>Cancel</button>
                  </div>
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
        </div>}
      </div>
    </section>
  );
}
