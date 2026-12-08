import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export default function ShareBusinessButton({ businessId, businessName, onCopy, onEmail }) {
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const dialog = useRef(null);
  const input = useRef(null);
  const url = new URL(`/businesses/${businessId}`, window.location.origin).href;

  useEffect(() => {
    if (open) dialog.current.showModal();
  }, [open]);

  async function copy() {
    onCopy();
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
      <button type="button" className="shop-action-pill" onClick={() => { setNotice(''); setOpen(true); }}>
        Share shop
      </button>
      {open && createPortal(
        <dialog ref={dialog} className="share-item-dialog" aria-label={`Share ${businessName}`} onClose={() => setOpen(false)}>
          <h2>Share {businessName}</h2>
          <label>Business profile link<input ref={input} value={url} readOnly onFocus={(event) => event.target.select()} /></label>
          <div className="share-item-actions">
            <button className="button button-small" type="button" onClick={copy}>Copy link</button>
            <a
              className="category-tab"
              href={`mailto:?subject=${encodeURIComponent(`Check out ${businessName}`)}&body=${encodeURIComponent(`${businessName}\n${url}`)}`}
              onClick={onEmail}
            >
              Share by email
            </a>
            <button type="button" className="category-tab" onClick={() => dialog.current.close()}>Close</button>
          </div>
          {notice && <p role="status">{notice}</p>}
        </dialog>, document.body,
      )}
    </>
  );
}
