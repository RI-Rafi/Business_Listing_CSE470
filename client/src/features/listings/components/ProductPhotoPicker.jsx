import { useRef, useState } from 'react';

export function productFormData(item, photos) {
  const data = new FormData();
  for (const [key, value] of Object.entries(item)) data.append(key, value);
  for (const photo of photos) data.append('photos', photo);
  return data;
}

export default function ProductPhotoPicker({ photos, onChange, savedCount = 0 }) {
  const input = useRef(null);
  const [error, setError] = useState('');
  const remaining = 3 - savedCount - photos.length;

  function addFiles(event) {
    const files = Array.from(event.target.files);
    event.target.value = '';
    if (files.length > remaining) {
      setError(`You can add ${remaining} more ${remaining === 1 ? 'photo' : 'photos'}.`);
      return;
    }
    if (files.some(file => !file.size || file.size > 8 * 1024 * 1024)) {
      setError('Choose nonempty photos of up to 8 MiB each.');
      return;
    }
    setError('');
    onChange([...photos, ...files]);
  }

  return (
    <div className="product-photo-picker">
      <input hidden type="file" ref={input} multiple accept="image/jpeg,image/png,image/webp" onChange={addFiles} />
      <button type="button" className="category-tab" disabled={!remaining} onClick={() => input.current.click()}>Add a photo</button>
      <small>{savedCount + photos.length} of 3 photos · JPEG, PNG or WebP · 8 MiB each</small>
      {photos.map((file, index) => (
        <div key={index}>
          {file.name}{' '}
          <button type="button" aria-label={`Remove ${file.name}`} onClick={() => {
            onChange(photos.filter((_, i) => i !== index));
            setError('');
          }}>Remove</button>
        </div>
      ))}
      {error && <p className="form-error" role="alert">{error}</p>}
    </div>
  );
}
