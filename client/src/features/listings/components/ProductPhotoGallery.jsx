import { useEffect, useRef, useState } from 'react';
import { API_URL, apiRequest } from '../../../api/http.js';
import SavedProductPhotos from './SavedProductPhotos.jsx';
import './product-photos.css';

export function ItemThumbnail({ businessId, product }) {
  const photo = product.thumbnail;
  if (!photo) return null;
  const url = `${API_URL}/businesses/${businessId}/products/${product.id}/photos/${photo.position}?id=${photo.id}&size=thumbnail`;
  return <img className="item-thumbnail" src={url} alt={product.name} loading="lazy" />;
}

export function InspectItemButton({ expanded, onClick }) {
  return (
    <button type="button" className="category-tab inspect-item-toggle" aria-expanded={expanded} onClick={onClick}>
      Inspect item
    </button>
  );
}

export function InspectItemPhotos({ businessId, product }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <InspectItemButton expanded={open} onClick={() => setOpen(!open)} />
      {open && <ProductPhotoGallery businessId={businessId} product={product} enableMagnifier />}
    </div>
  );
}

export default function ProductPhotoGallery({ businessId, product, removedIds = [], onRemove, thumbnailChoice, onThumbnail, enableMagnifier = false }) {
  const path = `/businesses/${businessId}/products/${product.id}/photos`;
  const [savedPhotos, setPhotos] = useState(null);
  const [error, setError] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [zoom, setZoom] = useState(null);
  const dialog = useRef(null);
  useEffect(() => {
    let active = true;
    apiRequest(path)
      .then(data => { if (active) setPhotos(data.photos); })
      .catch(err => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [path]);

  if (error) return <p className="form-error" role="alert">{error}</p>;
  if (!savedPhotos) return <p role="status">Loading photos…</p>;
  if (!savedPhotos.length) return onRemove ? null : <p>No photos for this item yet.</p>;
  const photos = savedPhotos.filter(photo => !removedIds.includes(photo.id));
  const index = Math.max(0, photos.findIndex(photo => photo.id === selectedId));
  const urlFor = photo => `${API_URL}${path}/${photo.position}?id=${photo.id}`;
  const src = photos.length ? urlFor(photos[index]) : '';
  const alt = `${product.name}, photo ${index + 1} of ${photos.length}`;

  function enlarge(photo) {
    setSelectedId(photo.id);
    setZoom(null);
    dialog.current.showModal();
  }

  function navigate(step) {
    setZoom(null);
    setSelectedId(photos[(index + step + photos.length) % photos.length].id);
  }

  function magnify(event) {
    if (event.pointerType === 'touch') return;
    const rect = event.currentTarget.getBoundingClientRect();
    setZoom({
      width: rect.width * 2.5,
      x: (event.clientX - rect.left) / rect.width * 100,
      y: (event.clientY - rect.top) / rect.height * 100,
    });
  }

  const selectedThumbnail = thumbnailChoice ?? (photos.some(photo => photo.id === product.thumbnail?.id) ? product.thumbnail.id : photos[0]?.id);
  const controls = (
    <div className="product-photo-controls">
      {photos.length > 1 && <button type="button" className="category-tab" aria-label="Previous photo" onClick={() => navigate(-1)}>←</button>}
      <span aria-live="polite">{index + 1} / {photos.length}</span>
      {photos.length > 1 && <button type="button" className="category-tab" aria-label="Next photo" onClick={() => navigate(1)}>→</button>}
      <a className="text-link" href={src + '&download=1'} download>Download photo</a>
    </div>
  );
  return (
    <section className="product-photo-gallery" aria-label={`Photos of ${product.name}`}>
      {onRemove ? (
        <SavedProductPhotos photos={photos} urlFor={urlFor} onEnlarge={enlarge} onRemove={onRemove}
          hasRemovals={removedIds.length > 0} thumbnailChoice={selectedThumbnail} onThumbnail={onThumbnail} />
      ) : (
        <>
          <button type="button" className={enableMagnifier ? 'photo-preview inspect-photo' : 'photo-preview'} aria-label={`Enlarge ${alt}`} onClick={() => enlarge(photos[index])}>
            <img loading="lazy" src={src} alt={alt} />
          </button>
          {controls}
        </>
      )}
      {photos.length > 0 && <dialog ref={dialog} aria-label={`Enlarged photos of ${product.name}`} className="photo-dialog"
        onClose={() => setZoom(null)} onKeyDown={event => {
          if (event.key === 'ArrowRight') navigate(1);
          if (event.key === 'ArrowLeft') navigate(-1);
        }}>
        <div className="photo-dialog-heading">
          <strong>{product.name}</strong>
          <button type="button" className="category-tab" onClick={() => dialog.current.close()}>Close</button>
        </div>
        <div className={enableMagnifier ? 'photo-viewer with-magnifier' : 'photo-viewer'}>
          <div className="photo-original">
            <img loading="lazy" src={src} alt={alt} onPointerMove={enableMagnifier ? magnify : undefined}
              onPointerLeave={enableMagnifier ? () => setZoom(null) : undefined} />
          </div>
          {enableMagnifier && <div className="photo-zoom-window" aria-hidden="true">
            {zoom ? <img src={src} alt="" style={{ width: zoom.width, transform: `translate(-${zoom.x}%, -${zoom.y}%)` }} />
              : <span>Hover over the photo to zoom</span>}
          </div>}
        </div>
        {controls}
      </dialog>}
    </section>
  );
}
