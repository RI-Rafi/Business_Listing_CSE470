import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useChat } from '../../../context/ChatContext.jsx';
import timeAgo from '../../../utils/timeAgo.js';

export default function ShopChatWidget() {
  const chat = useChat();
  const location = useLocation();
  const [draft, setDraft] = useState('');
  const messagesEndRef = useRef(null);

  useEffect(() => {
    if (!chat?.isOpen || chat.isMinimized || chat.viewMode !== 'thread') return;
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chat?.messages?.length, chat?.isOpen, chat?.isMinimized, chat?.viewMode]);

  if (!chat) return null;

  const {
    user,
    isOpen,
    isMinimized,
    viewMode,
    setViewMode,
    activeTarget,
    conversations,
    activeConversation,
    messages,
    unreadCount,
    loading,
    sending,
    error,
    openInbox,
    selectConversation,
    sendMessage,
    closeChat,
    toggleMinimize,
    refreshUnreadAndList,
  } = chat;

  if (!isOpen) {
    if (!user || (!chat.hasConversations && conversations.length === 0 && unreadCount === 0)) {
      return null;
    }
    return (
      <button
        type="button"
        className="chat-dock-tab"
        onClick={openInbox}
        aria-label={unreadCount ? `Open item chats, ${unreadCount} unread` : 'Open item chats'}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H6l-3 2v-6.5A7.5 7.5 0 1 1 20 11.5Z" />
          <path d="M8 11h.01M12 11h.01M16 11h.01" />
        </svg>
        <span>Chats</span>
        {unreadCount > 0 && <strong className="chat-unread-badge">{unreadCount}</strong>}
      </button>
    );
  }

  const businessName = activeConversation?.business_name || activeTarget?.businessName || 'Virtual Shop';
  const productName = activeConversation?.product_name || activeTarget?.productName || '';
  const productPrice = activeConversation?.product_price ?? activeTarget?.productPrice;
  const isOwnerInThread = Boolean(
    user && activeConversation && String(activeConversation.owner_id) === String(user.id),
  );
  const partnerName = isOwnerInThread
    ? activeConversation?.customer_name || 'Customer'
    : activeConversation?.owner_name || activeTarget?.ownerName || 'Business owner';

  async function handleSubmit(event) {
    event.preventDefault();
    if (!draft.trim() || sending) return;
    const text = draft;
    setDraft('');
    const ok = await sendMessage(text);
    if (!ok) {
      setDraft(text);
    }
  }

  return (
    <aside
      className={`chat-side-tab${isMinimized ? ' is-minimized' : ''}`}
      aria-label="Virtual shop chat"
    >
      <header className="chat-tab-header">
        <div className="chat-tab-title-wrap">
          <p className="chat-tab-eyebrow">{businessName}</p>
          <h2>
            {viewMode === 'list'
              ? 'Item conversations'
              : user
                ? `Chat with ${partnerName}`
                : 'Shop item chat'}
          </h2>
          {user && viewMode === 'thread' && (
            <small className="chat-identity-line">
              You: <strong>{user.fullName}</strong>
              {isOwnerInThread ? ' (Owner)' : ''}
            </small>
          )}
        </div>

        <div className="chat-tab-controls">
          {user && (
            <button
              type="button"
              className="chat-tab-icon-btn"
              onClick={() => {
                if (viewMode === 'list' && activeConversation) {
                  setViewMode('thread');
                } else {
                  setViewMode('list');
                  refreshUnreadAndList();
                }
              }}
              title={viewMode === 'list' ? 'Back to current chat' : 'View all chats'}
            >
              {viewMode === 'list' && activeConversation ? 'Back' : `Chats${unreadCount > 0 ? ` (${unreadCount})` : ''}`}
            </button>
          )}
          <button
            type="button"
            className="chat-tab-icon-btn"
            onClick={toggleMinimize}
            aria-label={isMinimized ? 'Expand chat' : 'Minimize chat'}
            title={isMinimized ? 'Expand' : 'Minimize'}
          >
            {isMinimized ? '□' : '—'}
          </button>
          <button
            type="button"
            className="chat-tab-icon-btn"
            onClick={closeChat}
            aria-label="Close chat"
            title="Close"
          >
            ×
          </button>
        </div>
      </header>

      {!isMinimized && (
        <div className="chat-tab-body">
          {viewMode === 'thread' && productName && (
            <div className="chat-item-banner">
              <span>Discussing: <strong>{productName}</strong></span>
              {productPrice !== null && productPrice !== undefined && productPrice !== '' && (
                <strong>৳{Number(productPrice)}</strong>
              )}
            </div>
          )}

          {error && <p className="form-error chat-error" role="alert">{error}</p>}

          {!user ? (
            <div className="chat-auth-prompt">
              <p>
                Sign in with your account so <strong>{businessName}</strong>&apos;s owner sees your
                name and can reply to you about{' '}
                <strong>{productName || 'this listed item'}</strong>.
              </p>
              <div className="chat-auth-actions">
                <Link className="button button-small" to="/login" state={{ from: location.pathname }} onClick={closeChat}>
                  Sign in to chat
                </Link>
                <Link className="category-tab" to="/register" state={{ from: location.pathname }} onClick={closeChat}>
                  Create account
                </Link>
              </div>
            </div>
          ) : viewMode === 'list' ? (
            <div className="chat-thread-list">
              {loading && <p className="chat-status-text">Loading conversations…</p>}
              {!loading && conversations.length === 0 && (
                <p className="chat-status-text">
                  No item chats yet. Hover over the <code>=</code> button on any listed item and
                  click Chat to start one.
                </p>
              )}
              {conversations.map((conv) => {
                const convIsOwner = String(conv.owner_id) === String(user.id);
                const label = convIsOwner ? conv.customer_name || 'Customer' : conv.owner_name || conv.business_name;
                return (
                  <button
                    key={conv.id}
                    type="button"
                    className={`chat-thread-row${activeConversation?.id === conv.id ? ' is-selected' : ''}`}
                    onClick={() => selectConversation(conv)}
                  >
                    <div className="chat-thread-row-top">
                      <strong>{label}</strong>
                      {conv.unread_count > 0 && (
                        <span className="chat-unread-badge">{conv.unread_count}</span>
                      )}
                    </div>
                    <small className="chat-thread-meta">
                      {conv.business_name}
                      {conv.product_name ? ` · ${conv.product_name}` : ''}
                    </small>
                    <p className="chat-thread-preview">
                      {conv.last_message || 'No messages yet'}
                    </p>
                  </button>
                );
              })}
            </div>
          ) : (
            <>
              <div className="chat-messages-scroll">
                {loading && <p className="chat-status-text">Loading messages…</p>}
                {!loading && messages.length === 0 && (
                  <p className="chat-status-text">
                    Say hello as <strong>{user.fullName}</strong> to ask{' '}
                    <strong>{partnerName}</strong> about{' '}
                    <strong>{productName || 'this item'}</strong>.
                  </p>
                )}
                {messages.map((msg) => {
                  const isMine = String(msg.sender_id) === String(user.id);
                  return (
                    <article
                      key={msg.id}
                      className={`chat-bubble-row${isMine ? ' is-mine' : ' is-theirs'}`}
                    >
                      <div className="chat-bubble-meta">
                        <strong>{msg.sender_name || (isMine ? user.fullName : partnerName)}</strong>
                        <span>{msg.is_owner_sender ? 'Owner' : 'Customer'}</span>
                        <small>{timeAgo(msg.created_at)}</small>
                      </div>
                      <div className="chat-bubble">{msg.body}</div>
                    </article>
                  );
                })}
                <div ref={messagesEndRef} />
              </div>

              {activeConversation && (
                <form className="chat-compose-form" onSubmit={handleSubmit}>
                  <input
                    aria-label="Chat message"
                    placeholder={`Message as ${user.fullName}…`}
                    maxLength="2000"
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    disabled={sending}
                  />
                  <button className="button button-small" type="submit" disabled={sending || !draft.trim()}>
                    {sending ? '…' : 'Send'}
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      )}
    </aside>
  );
}
