import { useState } from 'react';
import { useChat } from '../../../context/ChatContext.jsx';
import { trackShopInteraction } from '../../../api/analytics.js';
import RemindMeModal from '../../reminders/components/RemindMeModal.jsx';

export default function ItemHoverMenu({
  businessId,
  businessName = '',
  ownerId = '',
  ownerName = '',
  product,
  onShared,
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [remindOpen, setRemindOpen] = useState(false);
  const chat = useChat();

  async function handleShare() {
    setMenuOpen(false);
    trackShopInteraction(businessId, 'share', { productId: product.id });
    const shareUrl = `${window.location.origin}/businesses/${businessId}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        onShared?.(`Link for ${product.name} copied to clipboard.`);
      } else {
        onShared?.(`Shared ${product.name}.`);
      }
    } catch {
      onShared?.(`Shared ${product.name}.`);
    }
  }

  function handleChat() {
    setMenuOpen(false);
    chat?.openItemChat({
      businessId,
      businessName,
      ownerId,
      ownerName,
      productId: product.id,
      productName: product.name,
      productPrice: product.price,
    });
  }

  function handleRemind() {
    setMenuOpen(false);
    setRemindOpen(true);
  }

  return (
    <>
      <div
        className={`item-hover-actions${menuOpen ? ' is-open' : ''}`}
        aria-label="Item options"
        onMouseLeave={() => setMenuOpen(false)}
      >
        <button
          type="button"
          className="item-hover-trigger"
          aria-label="Show item options"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((current) => !current)}
        >
          =
        </button>
        <div className="item-hover-menu">
          <button
            type="button"
            aria-label="Share item"
            title="Share item"
            onClick={handleShare}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 16V3m0 0L7 8m5-5 5 5M5 13v6h14v-6" />
            </svg>
          </button>
          <button
            type="button"
            aria-label="Chat about item"
            title="Chat with owner"
            onClick={handleChat}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H6l-3 2v-6.5A7.5 7.5 0 1 1 20 11.5Z" />
              <path d="M8 11h.01M12 11h.01M16 11h.01" />
            </svg>
          </button>
          <button
            type="button"
            aria-label="Remind me about item"
            title="Set recurring reminder"
            onClick={handleRemind}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="13" r="8" />
              <path d="M12 9v4l2.5 1.5M5 3 2 6m20 0-3-3" />
            </svg>
          </button>
        </div>
      </div>
      <RemindMeModal
        open={remindOpen}
        onClose={() => setRemindOpen(false)}
        businessId={businessId}
        businessName={businessName}
        productId={product.id}
        productName={product.name}
        defaultKind={Number(product.stock_quantity) === 0 ? 'service' : 'good'}
        onCreated={(reminder) => onShared?.(`Reminder "${reminder.title}" saved.`)}
      />
    </>
  );
}
