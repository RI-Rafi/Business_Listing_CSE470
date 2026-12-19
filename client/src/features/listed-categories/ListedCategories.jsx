import { useRef, useState } from 'react';
import { trackShopInteraction } from '../../api/analytics.js';
import ItemHoverMenu from '../listings/components/ItemHoverMenu.jsx';
import ProductPhotoGallery, { ItemThumbnail } from '../listings/components/ProductPhotoGallery.jsx';
import { descriptionPreview } from './catalog.js';
import './listed-categories.css';

export default function ListedCategories({ business, items, onShared, hash }) {
  const [selected, setSelected] = useState(null);
  const dialog = useRef(null);
  if (!items.length) return null;

  function inspect(product) {
    setSelected(product);
    dialog.current.showModal();
    dialog.current.scrollTop = 0;
    trackShopInteraction(business.id, 'product_inspect', { productId: product.id });
  }

  return (
    <section className="listed-categories" aria-label="Listed Categories">
      <h2>Listed Categories</h2>
      <div className="directory-grid">
        {items.map(product => (
          <article key={product.id} className="directory-card listed-card" id={`item-${product.id}`}
            aria-current={hash === `#item-${product.id}` ? 'location' : undefined}>
            <ItemHoverMenu businessId={business.id} businessName={business.name} ownerId={business.owner_id}
              ownerName={business.owner_name} product={product} onShared={onShared} />
            <ItemThumbnail businessId={business.id} product={product} />
            <span className="listed-label">{product.category?.trim() || 'Haircut'}</span>
            <h3>{product.name}</h3>
            {product.description && <p>{descriptionPreview(product.description)}</p>}
            <div className="listed-card-footer">
              <strong>৳{Number(product.price)}</strong>
              <button type="button" className="category-tab" aria-haspopup="dialog" onClick={() => inspect(product)}>Inspect item</button>
            </div>
          </article>
        ))}
      </div>
      <dialog className="listed-inspector" ref={dialog} aria-labelledby="listed-title" onClose={() => setSelected(null)}>
        <div className="listed-inspector-top">
          <span className="listed-label">{selected?.category?.trim() || 'Haircut'}</span>
          <button type="button" className="category-tab" onClick={() => dialog.current.close()}>Close</button>
        </div>
        {selected && <div className="listed-details">
          {selected.photo_count > 0 && <ProductPhotoGallery key={selected.id} businessId={business.id} product={selected} enableMagnifier />}
          <div>
            <h2 id="listed-title">{selected.name}</h2>
            <strong>৳{Number(selected.price)}</strong>
            {selected.description && <p>{selected.description}</p>}
          </div>
        </div>}
      </dialog>
    </section>
  );
}
