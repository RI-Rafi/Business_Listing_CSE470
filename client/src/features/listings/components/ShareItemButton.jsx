import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export default function ShareItemButton({ businessId, item }) {
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const dialog = useRef(null);
  const input = useRef(null);
  const url = new URL(`/businesses/${businessId}/website#item-${item.id}`, window.location.origin).href;

  useEffect(() => {
    if (open) dialog.current.showModal();
  }, [open]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setNotice('Link copied.');
    } catch {
      input.current?.focus();
      input.current?.select();
      setNotice('Use your browser’s Copy command on the highlighted link.');
    }
  }

  return (
    <>
      <button type="button" aria-label="Share item" title="Share" onClick={() => { setNotice(''); setOpen(true); }}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V3m0 0L7 8m5-5 5 5M5 13v6h14v-6" /></svg>
      </button>
      {open && createPortal(
        <dialog ref={dialog} className="share-item-dialog" aria-label={`Share ${item.name}`} onClose={() => setOpen(false)}>
          <h2>Share {item.name}</h2>
          <label>Item link<input ref={input} value={url} readOnly onFocus={(event) => event.target.select()} /></label>
          <div className="share-item-actions">
            <button className="button button-small" type="button" onClick={copy}>Copy link</button>
            <a className="category-tab" href={`mailto:?subject=${encodeURIComponent(item.name)}&body=${encodeURIComponent(item.name + '\n' + url)}`}>Share by email</a>
            <button type="button" className="category-tab" onClick={() => dialog.current.close()}>Close</button>
          </div>
          {notice && <p role="status">{notice}</p>}
        </dialog>, document.body,
      )}
    </>
  );
}
