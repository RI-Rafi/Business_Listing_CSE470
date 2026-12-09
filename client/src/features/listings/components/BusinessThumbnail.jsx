import { useEffect, useRef, useState } from 'react';

export function useFilePreview(file) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!file) { setUrl(''); return; }
    const preview = URL.createObjectURL(file);
    setUrl(preview);
    return () => URL.revokeObjectURL(preview);
  }, [file]);
  return url;
}

export async function businessPayload(form) {
  const { thumbnailFile, ...payload } = form;
  if (thumbnailFile === undefined) return payload;
  if (thumbnailFile === null) return { ...payload, thumbnail: null };
  let bitmap;
  try {
    bitmap = await createImageBitmap(thumbnailFile);
    const scale = Math.min(480 / bitmap.width, 300 / bitmap.height, 1);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return { ...payload, thumbnail: canvas.toDataURL('image/webp', 0.85) };
  } catch {
    throw new Error('Choose a readable JPEG, PNG or WebP directory thumbnail.');
  } finally {
    bitmap?.close();
  }
}

export default function BusinessThumbnail({ file, saved, logo, onChange }) {
  const input = useRef(null);
  const preview = useFilePreview(file);
  const custom = file === undefined ? saved : preview;
  return (
    <fieldset className="business-thumbnail-field">
      <legend>Directory thumbnail</legend>
      <input hidden ref={input} aria-label="Directory thumbnail" type="file" accept="image/jpeg,image/png,image/webp" onChange={event => {
        const selected = event.target.files[0];
        if (selected) onChange(selected);
        event.target.value = '';
      }} />
      <div className="business-thumbnail-picker">
        {(custom || logo) && <img src={custom || logo} alt="Directory card preview" />}
        <div className="business-thumbnail-controls">
          <div className="business-thumbnail-actions">
            <button type="button" className="category-tab" onClick={() => input.current.click()}>Choose photo</button>
            {custom && <button type="button" className="remove-action" onClick={() => onChange(null)}>Remove thumbnail</button>}
          </div>
          <small role="status">{file?.name || 'JPEG, PNG or WebP'}</small>
        </div>
      </div>
    </fieldset>
  );
}
