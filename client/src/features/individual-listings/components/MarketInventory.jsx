
import { useEffect, useRef, useState } from 'react';
import { apiRequest } from '../../../api/http.js';
import ProductPhotoGallery, { InspectItemPhotos, ItemThumbnail } from '../../listings/components/ProductPhotoGallery.jsx';
import { trackShopInteraction } from '../../../api/analytics.js';
import ItemHoverMenu from '../../listings/components/ItemHoverMenu.jsx';
import { AddToCart } from '../../payments/Cart.jsx';

const blank = () => ({ name: '', price: '', quantity: '', unit: 'Per Item' });
export default function MarketInventory({
  businessId,
  isOwner,
  businessName = '',
  ownerId = '',
  ownerName = '',
}) {
  const [items, setItems] = useState([]); const [requests, setRequests] = useState([]);
  const [modal, setModal] = useState(false); const [mode, setMode] = useState('choose'); const [rows, setRows] = useState(Array.from({ length: 5 }, blank));
  const [query, setQuery] = useState(''); const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [scanMessage, setScanMessage] = useState('');
  const [customerQty, setCustomerQty] = useState({}); const [editingItem, setEditingItem] = useState(null);
  const [focusedRow, setFocusedRow] = useState(null);
  const videoRef = useRef(null); const streamRef = useRef(null); const scannerRef = useRef(false);
  const seenCodesRef = useRef(new Map());
  async function reload() {
    const { data } = await apiRequest(`/businesses/${businessId}/market-items`); setItems(data);
    if (isOwner) { const result = await apiRequest(`/businesses/${businessId}/market-requests`); setRequests(result.data); }
  }
  useEffect(() => { reload().catch((e) => setError(e.message)); return () => streamRef.current?.getTracks().forEach((track) => track.stop()); }, [businessId, isOwner]);
  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) return;
    const timer = window.setTimeout(() => {
      trackShopInteraction(businessId, 'inventory_search', { queryLength: trimmed.length });
    }, 900);
    return () => window.clearTimeout(timer);
  }, [businessId, query]);
  function updateRow(index, key, value) { setRows((current) => current.map((row, i) => i === index ? { ...row, [key]: value } : row)); }
  function addScannedName(name) {
    const clean = name.trim(); if (!clean) return;
    setRows((current) => { const existing = current.findIndex((r) => r.name.trim().toLowerCase() === clean.toLowerCase()); if (existing >= 0) return current.map((r, i) => i === existing ? { ...r, quantity: String((Number(r.quantity) || 0) + 1) } : r); const empty = current.findIndex((r) => !r.name.trim()); if (empty >= 0) return current.map((r, i) => i === empty ? { ...r, name: clean, quantity: '1' } : r); return [...current, { ...blank(), name: clean, quantity: '1' }]; });
  }
  async function startScan() {
    try {
      if (!('BarcodeDetector' in window)) { setScanMessage('Barcode scanning is unavailable in this browser. You can enter the product name manually.'); return; }
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }); streamRef.current = stream; videoRef.current.srcObject = stream; await videoRef.current.play();
      const detector = new window.BarcodeDetector({ formats: ['qr_code','ean_13','ean_8','upc_a','upc_e','code_128'] }); scannerRef.current = true;
      const scan = async () => { if (!scannerRef.current || !videoRef.current) return; const codes = await detector.detect(videoRef.current); if (codes.length) { const code=codes[0].rawValue; const last=seenCodesRef.current.get(code)||0; if(Date.now()-last>1800){addScannedName(code);seenCodesRef.current.set(code,Date.now());setScanMessage(`Scanned: ${code}`);} } if (scannerRef.current) requestAnimationFrame(scan); };
      requestAnimationFrame(scan);
    } catch (e) { setScanMessage(e.message || 'Could not access camera.'); }
  }
  function stopScan() { scannerRef.current = false; streamRef.current?.getTracks().forEach((track) => track.stop()); streamRef.current = null; }
  async function saveItems() {
    const filled = rows.filter((r) => r.name.trim()); if (!filled.length) { setError('Add at least one named item.'); return; }
    try { const { data } = await apiRequest(`/businesses/${businessId}/market-items/bulk`, { method:'POST', body:JSON.stringify({ items:filled.map((r)=>({name:r.name.trim(),price:Number(r.price),quantity:Number(r.quantity),unit:r.unit}))}) }); setItems(data); setModal(false); stopScan(); setRows(Array.from({length:5},blank)); setError(''); }
    catch(e){setError(e.message);}
  }
  async function saveEdit(event) { event.preventDefault(); try { const { item }=await apiRequest(`/businesses/${businessId}/market-items/${editingItem.id}`,{method:'PATCH',body:JSON.stringify({name:editingItem.name,price:editingItem.price,quantity:editingItem.stock_quantity,unit:editingItem.quantity_unit,removePhotoIds:editingItem.removedIds.join(','),thumbnail:editingItem.thumbnailChoice})});setItems((a)=>a.map((x)=>x.id===item.id?item:x));setEditingItem(null); }catch(e){setError(e.message);} }
  async function requestItem(item) {
    setError('');
    setNotice('');
    try {
      await apiRequest(`/businesses/${businessId}/market-items/${item.id}/requests`, {
        method: 'POST',
        body: JSON.stringify({ quantity: Number(customerQty[item.id] || 1) }),
      });
      setNotice('Request sent to the business owner.');
    } catch (e) { setError(e.message); }
  }
  async function decide(id,status) { try { await apiRequest(`/businesses/${businessId}/market-requests/${id}`,{method:'PATCH',body:JSON.stringify({status})}); await reload(); }catch(e){setError(e.message);} }
  const suggestions = items.slice(0,10);
  return <section className="market-inventory"><div className="market-inventory-heading"><div><p className="eyebrow">Market inventory</p><h2>Available items</h2></div><input aria-label="Search items" placeholder="Search items" value={query} onChange={(e)=>setQuery(e.target.value)}/>{isOwner&&<button className="button" onClick={()=>{setMode('choose');setModal(true);}}>List items</button>}</div>{error&&<p className="form-error">{error}</p>}{notice&&<p className="form-success" role="status">{notice}</p>}
    <div className="market-item-grid">
  {items
    .filter((item) => item.name.toLowerCase().includes(query.toLowerCase()))
    .map((item) => (
      <article className="market-item-card" key={item.id}>
        <ItemThumbnail businessId={businessId} product={item} />
        <div>
          <h3>{item.name}</h3>
          <p>৳{Number(item.price).toFixed(2)} <span>per {item.quantity_unit}</span></p>
          <small>{item.stock_quantity} {item.quantity_unit} available</small>
        </div>

        <ItemHoverMenu
          businessId={businessId}
          businessName={businessName}
          ownerId={ownerId}
          ownerName={ownerName}
          product={item}
          onShared={(msg) => setNotice(msg)}
        />

        <InspectItemPhotos key={item.updated_at || item.id} businessId={businessId} product={item} />

        {isOwner ? (
          <button className="category-tab" onClick={() => setEditingItem({ ...item, removedIds: [] })}>
            Edit item
          </button>
        ) : (
          <div className="request-controls">
            <input
              type="number"
              min="1"
              max={item.stock_quantity}
              aria-label={`Quantity for ${item.name}`}
              value={customerQty[item.id] || 1}
              onChange={(e) => setCustomerQty({ ...customerQty, [item.id]: e.target.value })}
            />
            <button
              className="button button-small"
              disabled={!item.stock_quantity}
              onClick={() => requestItem(item)}
            >
              Request
            </button>
            <AddToCart product={item} quantity={customerQty[item.id]} businessId={businessId} businessName={businessName} />
          </div>
        )}
      </article>

    ))}
</div>

    {isOwner && requests.length > 0 && (
      <section className="market-requests">
        <h3>Customer requests</h3>
        {requests.filter((r) => r.status === 'pending').map((r) => (
          <div key={r.id}>
            {r.name} — {r.quantity} requested
            <button className="category-tab" onClick={() => decide(r.id, 'provided')}>
              Provide
            </button>
            <button className="category-tab" onClick={() => decide(r.id, 'rejected')}>
              Decline
            </button>
          </div>
        ))}
      </section>
    )}

    {modal && (
      <div
        className="market-modal-backdrop"
        role="presentation"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) {
            stopScan();
            setModal(false);
          }
        }}
      >
        <section className="market-modal" role="dialog" aria-modal="true" aria-labelledby="manual-list-title">
          <button className="market-modal-close" onClick={() => {
            stopScan();
            setModal(false);
          }}>×</button>

          {mode === 'choose' ? (
            <>
              <h2 id="manual-list-title">Add market items</h2>
              <div className="market-mode-options">
                <button className="button" onClick={() => setMode('manual')}>Manual List</button>
                <button className="button button-secondary" onClick={() => setMode('qr')}>QR List</button>
              </div>
            </>
          ) : (
            <>
              <h2 id="manual-list-title">{mode === 'qr' ? 'Scan or add items' : 'Manual List'}</h2>

              {mode === 'qr' && (
                <div>
                  <video ref={videoRef} className="market-scanner" muted playsInline />
                  <button className="category-tab" onClick={startScan}>Enable camera and scan</button>
                  <button className="category-tab" onClick={stopScan}>Stop camera</button>
                  <p>{scanMessage}</p>
                  <p>Scanned codes are used as item names; duplicate scans increase quantity.</p>
                </div>
              )}

              <div className="market-table-head">
                <span>Item name</span>
                <span>Price (BDT)</span>
                <span>Quantity</span>
              </div>

              <div
                className="market-rows-scroll"
                onScroll={(e) => {
                  const el = e.currentTarget;
                  if (el.scrollTop + el.clientHeight >= el.scrollHeight - 8) {
                    setRows((a) => a.length < 100 ? [...a, ...Array.from({ length: 5 }, blank)] : a);
                  }
                }}
              >
                {rows.map((row, index) => (
                  <div className="market-input-row" key={index}>
                    <div className="market-name-wrap">
                      <input
                        placeholder="Item name"
                        value={row.name}
                        onFocus={() => setFocusedRow(index)}
                        onBlur={() => setTimeout(() => setFocusedRow((i) => i === index ? null : i), 120)}
                        onChange={(e) => updateRow(index, 'name', e.target.value)}
                      />
                      {focusedRow === index && !row.name && suggestions.length > 0 && (
                        <div className="market-suggestions">
                          {suggestions.slice(0, 4).map((s) => (
                            <button
                              type="button"
                              key={s.id}
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => {
                                setRows((a) => a.map((x, i) => i === index
                                  ? { ...x, name: s.name, price: String(s.price), quantity: '1', unit: s.quantity_unit }
                                  : x));
                                setFocusedRow(null);
                              }}
                            >
                              {s.name} · ৳{Number(s.price)} · {s.quantity_unit}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="market-price-input">
                      <span>৳</span>
                      <input
                        aria-label="Set price"
                        type="number"
                        min="0"
                        step=".01"
                        placeholder="Price"
                        value={row.price}
                        onChange={(e) => updateRow(index, 'price', e.target.value)}
                      />
                    </div>

                    <div className="market-quantity-input">
                      <input
                        aria-label="Set quantity"
                        type="number"
                        min="1"
                        placeholder="Qty"
                        value={row.quantity}
                        onChange={(e) => updateRow(index, 'quantity', e.target.value)}
                      />
                      <select value={row.unit} onChange={(e) => updateRow(index, 'unit', e.target.value)}>
                        <option>Per Item</option>
                        <option>Dozen</option>
                        <option>KG</option>
                      </select>
                    </div>
                  </div>
                ))}
              </div>

              <div className="market-modal-actions">
                <button className="button" onClick={saveItems}>Save items</button>
                <button className="category-tab" onClick={() => {
                  stopScan();
                  setModal(false);
                }}>Cancel</button>
              </div>
            </>
          )}
        </section>
      </div>
    )}

    {editingItem && (
      <div className="market-modal-backdrop">
        <form className="market-edit-card" onSubmit={saveEdit}>
          <h2>Edit item</h2>
          <label>
            Name
            <input value={editingItem.name} onChange={(e) => setEditingItem({ ...editingItem, name: e.target.value })} />
          </label>
          <label>
            Price
            <input type="number" min="0" step=".01" value={editingItem.price} onChange={(e) => setEditingItem({ ...editingItem, price: e.target.value })} />
          </label>
          <label>
            Quantity
            <input type="number" min="0" value={editingItem.stock_quantity} onChange={(e) => setEditingItem({ ...editingItem, stock_quantity: e.target.value })} />
          </label>
          <label>
            Unit
            <select value={editingItem.quantity_unit} onChange={(e) => setEditingItem({ ...editingItem, quantity_unit: e.target.value })}>
              <option>Per Item</option>
              <option>Dozen</option>
              <option>KG</option>
            </select>
          </label>
          <ProductPhotoGallery
            businessId={businessId}
            product={editingItem}
            removedIds={editingItem.removedIds}
            thumbnailChoice={editingItem.thumbnailChoice}
            onThumbnail={id => setEditingItem(current => ({ ...current, thumbnailChoice: id }))}
            onRemove={id => setEditingItem(current => ({
              ...current,
              thumbnailChoice: current.thumbnailChoice === id ? undefined : current.thumbnailChoice,
              removedIds: [...current.removedIds, id],
            }))}
          />
          <button className="button">Save</button>
          <button type="button" className="category-tab" onClick={() => setEditingItem(null)}>Cancel</button>
        </form>
      </div>
    )}

</section>;
}
