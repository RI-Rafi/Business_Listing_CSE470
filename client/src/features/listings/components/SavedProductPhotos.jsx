export default function SavedProductPhotos({ photos, urlFor, onEnlarge, onRemove, hasRemovals }) {
  return (
    <fieldset className="saved-product-photos">
      <legend>Saved photos</legend>
      <div className="saved-photo-list">
        {photos.map(photo => (
          <div className="saved-photo" key={photo.id}>
            <button type="button" className="photo-preview" aria-label={`Enlarge photo ${photo.position}`}
              onClick={() => onEnlarge(photo)}>
              <img alt={`Item photo ${photo.position}`} src={urlFor(photo)} />
            </button>
            <button type="button" className="category-tab" aria-label={`Remove photo ${photo.position}`}
              onClick={() => onRemove(photo.id)}>Remove</button>
          </div>
        ))}
      </div>
      {hasRemovals && <small role="status">Save your changes to remove the selected photos.</small>}
    </fieldset>
  );
}
