import { useEffect, useRef, useState } from 'react';

function Preview({ file, remove }) {
  const [src, setSrc] = useState();
  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return <div className="proof-preview">
    <img src={src} alt={file.name} />
    <button type="button" className="remove-action" onClick={remove}>Remove</button>
  </div>;
}

export default function PhotoField({ label, files, onChange, limit }) {
  const input = useRef(null);
  const camera = useRef(null);
  const video = useRef(null);
  const stream = useRef(null);
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  function stop() {
    stream.current?.getTracks().forEach(track => track.stop());
    stream.current = null;
  }
  useEffect(() => stop, []);

  function add(next) {
    setError('');
    if (next.length + files.length > limit) return setError(`Select up to ${limit} photos in total.`);
    if (next.some(file => !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || !file.size || file.size > 8388608)) {
      return setError('Choose a JPEG, PNG or WebP photo up to 8 MB.');
    }
    onChange([...files, ...next]);
  }

  async function openCamera() {
    setError('');
    setReady(false);
    camera.current.showModal();
    try {
      const feed = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 } },
      });
      if (!camera.current?.open) return feed.getTracks().forEach(track => track.stop());
      stream.current = feed;
      video.current.srcObject = feed;
    } catch {
      camera.current?.close();
      setError('Camera unavailable. Allow camera access or upload a photo from your device.');
    }
  }
  function capture() {
    const canvas = document.createElement('canvas');
    canvas.width = video.current.videoWidth;
    canvas.height = video.current.videoHeight;
    canvas.getContext('2d').drawImage(video.current, 0, 0);
    canvas.toBlob(blob => {
      if (blob) add([new File([blob], 'camera.jpg', { type: 'image/jpeg' })]);
      else setError('Could not capture a photo. Please retry.');
    }, 'image/jpeg', .92);
    camera.current.close();
  }

  return <div className="proof-field">
    <div className="verification-actions">
      {files.map((file, index) => <Preview key={index} file={file}
        remove={() => onChange(files.filter((_, i) => i !== index))} />)}
    </div>
    {files.length < limit && <div className="verification-actions">
      <button type="button" className="category-tab" onClick={openCamera}>Take a photo</button>
      <button type="button" className="category-tab" onClick={() => input.current.click()}>Upload from device</button>
      <input hidden ref={input} type="file" aria-label={label} accept="image/jpeg,image/png,image/webp"
        multiple={limit > 1} onChange={e => { add(Array.from(e.target.files)); e.target.value = ''; }} />
    </div>}
    {error && <p role="alert" className="form-error">{error}</p>}
    <dialog className="verification-modal" aria-label={`Photograph ${label}`} ref={camera} onClose={stop}>
      <video autoPlay muted playsInline ref={video} onLoadedData={() => setReady(true)} />
      <div className="verification-actions">
        <button type="button" className="category-tab" onClick={() => camera.current.close()}>Cancel</button>
        <button type="button" className="button" disabled={!ready} onClick={capture}>Capture photo</button>
      </div>
    </dialog>
  </div>;
}
