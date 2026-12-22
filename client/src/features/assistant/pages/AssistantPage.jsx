import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { apiRequest } from '../../../api/http.js';
import '../assistant.css';

const STARTERS = [
  { tag: 'Trending', label: 'Which shops are trending right now?' },
  { tag: 'Budget Search', label: 'Find groceries under ৳500' },
  { tag: 'Deals & Restocks', label: 'Are there any active deals today?' },
  { tag: 'Live Availability', label: 'Which hairdressers are available right now?' },
  { tag: 'Price Comparison', label: 'Compare items at Gulshan Fresh Mart vs Dhaka Daily Market' },
  { tag: 'Smart Reminder', label: 'Remind me to buy Rice 5kg from Gulshan Fresh Mart every 2 weeks at 10am' },
];

const QUICK_PROMPTS = [
  'Trending shops',
  'Groceries under ৳500',
  'Active deals today',
  'Available hairdressers',
];

const FREQUENCY_OPTIONS = [
  { value: 'daily', label: 'Every day' },
  { value: 'weekly', label: 'Every week' },
  { value: 'biweekly', label: 'Every 2 weeks' },
  { value: 'monthly', label: 'Every month' },
  { value: 'custom_days', label: 'Every N days' },
];

function SparkIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3l1.9 5.3L19.2 10l-5.3 1.9L12 17.2l-1.9-5.3L4.8 10l5.3-1.7L12 3z" />
      <path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16z" />
    </svg>
  );
}

function SendIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h14" />
      <path d="m13 6 6 6-6 6" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

function SidebarIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16" />
    </svg>
  );
}

function PencilIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 6h18" />
      <path d="M8 6V4h8v2" />
      <path d="M19 6l-1 14H6L5 6" />
    </svg>
  );
}

function modeLabel(mode) {
  if (mode === 'gemini') return 'Gemini Tool-Calling';
  if (mode === 'fallback') return 'Fallback Mode';
  return 'Live Listings Tools';
}

function mapStoredMessage(row) {
  return {
    id: row.id,
    role: row.role,
    content: row.content,
    mode: row.payload?.mode || null,
    toolsUsed: row.payload?.toolsUsed || [],
    matches: row.payload?.matches || [],
    reminderDraft: row.payload?.reminderDraft || null,
  };
}

function groupConversationsBySegment(conversations) {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 86_400_000;
  const startOfLast7Days = startOfToday - 7 * 86_400_000;

  const buckets = {
    Today: [],
    Yesterday: [],
    'Previous 7 days': [],
    Older: [],
  };

  for (const conv of conversations) {
    const ts = new Date(conv.updated_at || conv.created_at).getTime();
    if (ts >= startOfToday) buckets.Today.push(conv);
    else if (ts >= startOfYesterday) buckets.Yesterday.push(conv);
    else if (ts >= startOfLast7Days) buckets['Previous 7 days'].push(conv);
    else buckets.Older.push(conv);
  }

  return Object.entries(buckets)
    .filter(([, items]) => items.length > 0)
    .map(([label, items]) => ({ label, items }));
}

function FormattedReply({ text }) {
  const lines = String(text ?? '')
    .split(/\r?\n/)
    .map((line) => line.trimEnd());

  const blocks = [];
  let currentList = null;

  const flushList = () => {
    if (currentList) {
      blocks.push(currentList);
      currentList = null;
    }
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushList();
      continue;
    }
    const orderedMatch = trimmed.match(/^\d+\.\s+(.+)$/);
    const bulletMatch = trimmed.match(/^[-•*]\s+(.+)$/);

    if (orderedMatch) {
      if (!currentList || currentList.type !== 'ol') {
        flushList();
        currentList = { type: 'ol', items: [] };
      }
      currentList.items.push(orderedMatch[1]);
    } else if (bulletMatch) {
      if (!currentList || currentList.type !== 'ul') {
        flushList();
        currentList = { type: 'ul', items: [] };
      }
      currentList.items.push(bulletMatch[1]);
    } else {
      flushList();
      blocks.push({ type: 'p', text: trimmed });
    }
  }
  flushList();

  return (
    <div className="asst-copy">
      {blocks.map((block, index) => {
        if (block.type === 'ol') {
          return (
            <ol key={index}>
              {block.items.map((item, itemIdx) => <li key={itemIdx}>{item}</li>)}
            </ol>
          );
        }
        if (block.type === 'ul') {
          return (
            <ul key={index}>
              {block.items.map((item, itemIdx) => <li key={itemIdx}>{item}</li>)}
            </ul>
          );
        }
        return <p key={index}>{block.text}</p>;
      })}
    </div>
  );
}

function ReminderDraftCard({ draft, isSignedIn, onSaved }) {
  const location = useLocation();
  const [title, setTitle] = useState(draft.title || 'Recurring reminder');
  const [kind, setKind] = useState(draft.kind || 'good');
  const [frequency, setFrequency] = useState(draft.frequency || 'weekly');
  const [intervalDays, setIntervalDays] = useState(draft.intervalDays || 7);
  const [timeOfDay, setTimeOfDay] = useState(draft.timeOfDay || '09:00');
  const [note, setNote] = useState(draft.note || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [savedReminder, setSavedReminder] = useState(null);

  async function confirmSave(event) {
    event.preventDefault();
    setError('');
    setSaving(true);
    try {
      const { reminder } = await apiRequest('/reminders', {
        method: 'POST',
        body: JSON.stringify({
          businessId: draft.businessId || null,
          productId: draft.productId || null,
          title: title.trim(),
          kind,
          frequency,
          ...(frequency === 'custom_days' ? { intervalDays: Number(intervalDays) } : {}),
          timeOfDay,
          timezone: draft.timezone || 'Asia/Dhaka',
          note: note.trim(),
        }),
      });
      setSavedReminder(reminder);
      onSaved?.(reminder);
    } catch (err) {
      setError(err.message || 'Could not save reminder.');
    } finally {
      setSaving(false);
    }
  }

  if (savedReminder) {
    return (
      <div className="asst-draft is-saved">
        <p className="eyebrow">Reminder Scheduled</p>
        <strong>{savedReminder.title}</strong>
        <p>
          Next alert: {new Date(savedReminder.next_run_at).toLocaleString()}.{' '}
          <Link className="text-link" to="/reminders">Manage reminders →</Link>
        </p>
      </div>
    );
  }

  return (
    <form className="asst-draft" onSubmit={confirmSave}>
      <div className="asst-draft-head">
        <div>
          <p className="eyebrow">Confirm Reminder Draft</p>
          {(draft.productName || draft.businessName) && (
            <small>
              Linked to {[draft.productName, draft.businessName].filter(Boolean).join(' · ')}
            </small>
          )}
        </div>
        <span className="reminder-badge">Not saved yet</span>
      </div>

      <label>
        Title
        <input
          type="text"
          required
          minLength={2}
          maxLength={160}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>

      <div className="remind-form-row">
        <label>
          Type
          <select value={kind} onChange={(event) => setKind(event.target.value)}>
            <option value="good">Good</option>
            <option value="service">Service</option>
          </select>
        </label>
        <label>
          Repeats
          <select value={frequency} onChange={(event) => setFrequency(event.target.value)}>
            {FREQUENCY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </label>
        {frequency === 'custom_days' && (
          <label>
            Days
            <input
              type="number"
              min={1}
              max={365}
              required
              value={intervalDays}
              onChange={(event) => setIntervalDays(event.target.value)}
            />
          </label>
        )}
        <label>
          Time
          <input
            type="time"
            required
            value={timeOfDay}
            onChange={(event) => setTimeOfDay(event.target.value)}
          />
        </label>
      </div>

      <label>
        Note
        <input
          type="text"
          maxLength={500}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </label>

      {error && <p className="form-error" role="alert">{error}</p>}

      {isSignedIn ? (
        <button type="submit" className="button button-small" disabled={saving}>
          {saving ? 'Saving…' : 'Confirm & Save Reminder'}
        </button>
      ) : (
        <div className="asst-draft-signin">
          <span>Sign in to save this recurring reminder.</span>
          <Link className="button button-small" to="/login" state={{ from: location.pathname }}>
            Sign in
          </Link>
        </div>
      )}
    </form>
  );
}

function MatchCard({ match }) {
  const pillClass =
    match.type === 'deal'
      ? 'is-deal'
      : match.type === 'service_person'
        ? 'is-service'
        : match.type === 'business'
          ? 'is-shop'
          : '';
  const pillLabel =
    match.type === 'product'
      ? 'Item'
      : match.type === 'deal'
        ? (match.kind === 'restock' ? 'Restock' : 'Deal')
        : match.type === 'service_person'
          ? 'Service'
          : 'Shop';

  return (
    <article className="asst-entity-card">
      <div className="asst-entity-top">
        <span className={`asst-kind-pill ${pillClass}`}>{pillLabel}</span>
        {match.trendingScore !== null && match.trendingScore !== undefined && (
          <span className="asst-entity-stat">Score {match.trendingScore}</span>
        )}
        {match.status && (
          <span className={`asst-entity-stat${match.status === 'available' ? ' is-available' : ''}`}>
            {match.status}
          </span>
        )}
      </div>

      <h3 className="asst-entity-title">{match.title}</h3>
      {match.subtitle && <p className="asst-entity-sub">{match.subtitle}</p>}

      {match.type === 'product' && match.price !== null && (
        <p className="asst-entity-price">
          <strong>৳{match.price}</strong>
          <span className={`asst-stock-note ${match.stockQuantity > 0 ? 'is-in' : 'is-out'}`}>
            {match.stockQuantity > 0 ? `${match.stockQuantity} in stock` : 'Out of stock'}
          </span>
        </p>
      )}
      {match.type === 'deal' && (
        <p className="asst-entity-price">
          {match.salePrice !== null && <strong>৳{match.salePrice}</strong>}
          {match.discountPercent !== null && (
            <span className="asst-stock-note is-in">{match.discountPercent}% off</span>
          )}
        </p>
      )}
      {match.type === 'business' && match.price !== null && (
        <p className="asst-entity-price">
          <span className="asst-stock-note">From</span>
          <strong>৳{match.price}</strong>
        </p>
      )}

      <div className="asst-entity-footer">
        <Link to={match.link}>Open shop →</Link>
        {match.websiteLink && (
          <Link className="asst-link-muted" to={match.websiteLink}>Storefront</Link>
        )}
      </div>
    </article>
  );
}

export default function AssistantPage({ user }) {
  const isSignedIn = Boolean(user);
  const [searchParams, setSearchParams] = useSearchParams();
  const initialConvParam = searchParams.get('c') || null;

  const [status, setStatus] = useState(null);
  const [conversations, setConversations] = useState([]);
  const [activeConvId, setActiveConvId] = useState(initialConvParam);
  const [messages, setMessages] = useState([]);
  const [question, setQuestion] = useState('');
  const [sending, setSending] = useState(false);
  const [loadingList, setLoadingList] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [renamingId, setRenamingId] = useState(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [error, setError] = useState('');
  const endRef = useRef(null);
  const skipNextFetchRef = useRef(null);

  const segments = useMemo(() => groupConversationsBySegment(conversations), [conversations]);

  const setActiveConversation = useCallback((nextId) => {
    setActiveConvId(nextId || null);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextId) next.set('c', nextId);
        else next.delete('c');
        return next;
      },
      { replace: true },
    );
  }, [setSearchParams]);

  useEffect(() => {
    const controller = new AbortController();
    apiRequest('/assistant/status', { signal: controller.signal })
      .then((data) => setStatus(data))
      .catch(() => {});
    return () => controller.abort();
  }, []);

  // Load conversation list when signed in.
  useEffect(() => {
    if (!isSignedIn) {
      setConversations([]);
      setActiveConvId(null);
      setMessages([]);
      return undefined;
    }

    const controller = new AbortController();
    setLoadingList(true);
    apiRequest('/assistant/conversations', { signal: controller.signal })
      .then(({ data }) => {
        const list = data || [];
        setConversations(list);
        const paramId = searchParams.get('c');
        if (paramId && list.some((c) => c.id === paramId)) {
          setActiveConvId(paramId);
        } else if (paramId) {
          setActiveConversation(null);
        }
      })
      .catch((err) => {
        if (err.name !== 'AbortError') setError(err.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingList(false);
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSignedIn]);

  // Load messages for the selected conversation.
  useEffect(() => {
    if (!isSignedIn) return undefined;
    if (!activeConvId) {
      setMessages([]);
      return undefined;
    }
    if (skipNextFetchRef.current === activeConvId) {
      skipNextFetchRef.current = null;
      return undefined;
    }

    const controller = new AbortController();
    setLoadingHistory(true);
    setError('');
    apiRequest(`/assistant/conversations/${activeConvId}/messages`, { signal: controller.signal })
      .then(({ data }) => {
        setMessages((data || []).map(mapStoredMessage));
      })
      .catch((err) => {
        if (err.name === 'AbortError') return;
        if (err.status === 404) {
          setActiveConversation(null);
          setMessages([]);
        } else {
          setError(err.message || 'Could not load conversation.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingHistory(false);
      });
    return () => controller.abort();
  }, [isSignedIn, activeConvId, setActiveConversation]);

  useEffect(() => {
    if (messages.length || sending) {
      endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages.length, sending]);

  function startNewChat() {
    setError('');
    setRenamingId(null);
    setActiveConversation(null);
    setMessages([]);
    setSidebarOpen(false);
  }

  function openConversation(id) {
    setError('');
    setRenamingId(null);
    setActiveConversation(id);
    setSidebarOpen(false);
  }

  async function saveRename(event) {
    event?.preventDefault();
    const targetId = renamingId;
    const cleanTitle = renameDraft.trim();
    if (!targetId || !cleanTitle) {
      setRenamingId(null);
      return;
    }
    try {
      const { conversation } = await apiRequest(`/assistant/conversations/${targetId}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: cleanTitle }),
      });
      setConversations((current) =>
        current.map((item) => (item.id === targetId ? { ...item, ...conversation } : item)),
      );
    } catch (err) {
      setError(err.message || 'Could not rename conversation.');
    } finally {
      setRenamingId(null);
    }
  }

  async function handleDeleteConversation(id) {
    setError('');
    try {
      await apiRequest(`/assistant/conversations/${id}`, { method: 'DELETE' });
      setConversations((current) => current.filter((item) => item.id !== id));
      if (activeConvId === id) {
        setActiveConversation(null);
        setMessages([]);
      }
    } catch (err) {
      setError(err.message || 'Could not delete conversation.');
    }
  }

  async function askQuestion(rawText) {
    const text = String(rawText ?? question).trim();
    if (!text || sending) return;
    setError('');
    setQuestion('');

    const localUserId = `user-${Date.now()}`;
    const historyPayload = messages.slice(-8).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    setMessages((current) => [
      ...current,
      { id: localUserId, role: 'user', content: text },
    ]);
    setSending(true);

    try {
      const result = await apiRequest('/assistant/ask', {
        method: 'POST',
        body: JSON.stringify({
          question: text,
          ...(isSignedIn
            ? { conversationId: activeConvId || null }
            : { history: historyPayload }),
        }),
      });

      setMessages((current) => [
        ...current,
        {
          id: result.id || `assistant-${Date.now()}`,
          role: 'assistant',
          content: result.reply,
          mode: result.mode,
          toolsUsed: result.toolsUsed || [],
          matches: result.matches || [],
          reminderDraft: result.reminderDraft || null,
        },
      ]);

      if (isSignedIn && result.conversation) {
        const savedConv = result.conversation;
        if (!activeConvId) {
          skipNextFetchRef.current = savedConv.id;
          setActiveConversation(savedConv.id);
        }
        setConversations((current) => {
          const rest = current.filter((item) => item.id !== savedConv.id);
          return [
            {
              ...savedConv,
              message_count: (current.find((item) => item.id === savedConv.id)?.message_count || 0) + 2,
              last_message: String(result.reply || '').slice(0, 90),
            },
            ...rest,
          ];
        });
      }
    } catch (err) {
      setError(err.message || 'Could not reach the AI assistant.');
    } finally {
      setSending(false);
    }
  }

  return (
    <section className={`asst-page${isSignedIn ? ' has-sidebar' : ''}`}>
      <header className="asst-topbar">
        <div className="asst-identity">
          {isSignedIn && (
            <button
              type="button"
              className="asst-sidebar-toggle"
              aria-label="Toggle saved conversations"
              aria-expanded={sidebarOpen}
              onClick={() => setSidebarOpen((open) => !open)}
            >
              <SidebarIcon />
            </button>
          )}
          <span className="asst-logo-mark" aria-hidden="true">
            <SparkIcon />
          </span>
          <div className="asst-title-group">
            <h1>Local Listing AI</h1>
            <p>Answers grounded in live shops, inventory, deals, and staff availability.</p>
          </div>
        </div>

        <div className="asst-topbar-actions">
          <span className={`asst-status-pill${status?.llmEnabled ? ' is-live' : ''}`}>
            <span className="asst-status-dot" aria-hidden="true" />
            {status?.llmEnabled ? 'Gemini Tool-Calling' : 'Live Listings Tools'}
          </span>
          {isSignedIn ? (
            <>
              <Link className="asst-ghost-btn" to="/reminders">My Reminders</Link>
              <button type="button" className="asst-ghost-btn" onClick={startNewChat}>
                <PlusIcon />
                New chat
              </button>
            </>
          ) : (
            <Link className="asst-ghost-btn" to="/login" state={{ from: '/assistant' }}>
              Sign in to save chats
            </Link>
          )}
        </div>
      </header>

      <div className={`asst-workspace${isSignedIn ? ' is-grid' : ''}`}>
        {isSignedIn && (
          <>
            {sidebarOpen && (
              <div
                className="asst-sidebar-backdrop"
                aria-hidden="true"
                onClick={() => setSidebarOpen(false)}
              />
            )}
            <aside
              className={`asst-sidebar${sidebarOpen ? ' is-open' : ''}`}
              aria-label="Saved conversations"
            >
              <button type="button" className="asst-new-chat-btn" onClick={startNewChat}>
                <PlusIcon />
                <span>New conversation</span>
              </button>

              <div className="asst-sidebar-scroll">
                {loadingList && (
                  <p className="asst-sidebar-empty">Loading chats…</p>
                )}

                {!loadingList && segments.length === 0 && (
                  <p className="asst-sidebar-empty">
                    Your conversations will be saved here automatically by date.
                  </p>
                )}

                {segments.map((segment) => (
                  <div key={segment.label} className="asst-segment">
                    <h2 className="asst-segment-label">{segment.label}</h2>
                    <ul className="asst-segment-list">
                      {segment.items.map((conv) => {
                        const isActive = conv.id === activeConvId;
                        const isRenaming = renamingId === conv.id;
                        return (
                          <li key={conv.id} className={`asst-conv-item${isActive ? ' is-active' : ''}`}>
                            {isRenaming ? (
                              <form className="asst-rename-form" onSubmit={saveRename}>
                                <input
                                  type="text"
                                  autoFocus
                                  maxLength={120}
                                  value={renameDraft}
                                  aria-label="Rename conversation"
                                  onChange={(event) => setRenameDraft(event.target.value)}
                                  onBlur={saveRename}
                                  onKeyDown={(event) => {
                                    if (event.key === 'Escape') setRenamingId(null);
                                  }}
                                />
                              </form>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  className="asst-conv-select"
                                  onClick={() => openConversation(conv.id)}
                                  title={conv.title}
                                >
                                  <span className="asst-conv-title">{conv.title}</span>
                                </button>
                                <div className="asst-conv-actions">
                                  <button
                                    type="button"
                                    aria-label={`Rename ${conv.title}`}
                                    title="Rename"
                                    onClick={() => {
                                      setRenamingId(conv.id);
                                      setRenameDraft(conv.title);
                                    }}
                                  >
                                    <PencilIcon />
                                  </button>
                                  <button
                                    type="button"
                                    className="is-danger"
                                    aria-label={`Delete ${conv.title}`}
                                    title="Delete"
                                    onClick={() => handleDeleteConversation(conv.id)}
                                  >
                                    <TrashIcon />
                                  </button>
                                </div>
                              </>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            </aside>
          </>
        )}

        <div className="asst-shell">
          <div className="asst-thread" aria-live="polite">
            {loadingHistory && (
              <div className="asst-welcome">
                <p>Loading conversation…</p>
              </div>
            )}

            {!loadingHistory && messages.length === 0 && (
              <div className="asst-welcome">
                <span className="asst-welcome-badge">Live Directory Intelligence</span>
                <h2>What are you looking for today?</h2>
                <p>
                  Ask about products, price comparisons, active discounts, trending shops, or draft a
                  recurring reminder in plain English.
                </p>
                <div className="asst-starter-grid" aria-label="Suggested prompts">
                  {STARTERS.map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      className="asst-starter-card"
                      disabled={sending}
                      onClick={() => askQuestion(item.label)}
                    >
                      <span className="asst-starter-tag">{item.tag}</span>
                      <span className="asst-starter-text">{item.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((message) => (
              <div key={message.id} className={`asst-msg asst-msg-${message.role}`}>
                {message.role === 'user' ? (
                  <div className="asst-user-bubble">{message.content}</div>
                ) : (
                  <>
                    <span className="asst-avatar" aria-hidden="true">
                      <SparkIcon />
                    </span>
                    <div className="asst-assistant-body">
                      <div className="asst-assistant-meta">
                        <span className="asst-assistant-name">Local Listing AI</span>
                        {message.mode && (
                          <span
                            className={`asst-mode-tag${
                              message.mode === 'gemini'
                                ? ' is-gemini'
                                : message.mode === 'fallback'
                                  ? ' is-fallback'
                                  : ''
                            }`}
                          >
                            {modeLabel(message.mode)}
                          </span>
                        )}
                      </div>

                      <FormattedReply text={message.content} />

                      {message.matches?.length > 0 && (
                        <div className="asst-cards-grid">
                          {message.matches.map((match) => (
                            <MatchCard key={`${match.type}-${match.id}`} match={match} />
                          ))}
                        </div>
                      )}

                      {message.reminderDraft && (
                        <ReminderDraftCard
                          draft={message.reminderDraft}
                          isSignedIn={isSignedIn}
                        />
                      )}

                      {message.toolsUsed?.length > 0 && (
                        <div className="asst-sources" aria-label="Tools queried">
                          <span className="asst-sources-label">Sources:</span>
                          {message.toolsUsed.map((tool) => (
                            <span key={tool} className="asst-source-chip">{tool}</span>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            ))}

            {sending && (
              <div className="asst-msg asst-msg-assistant">
                <span className="asst-avatar" aria-hidden="true">
                  <SparkIcon />
                </span>
                <div className="asst-assistant-body">
                  <div className="asst-typing">
                    <span className="asst-dots" aria-hidden="true">
                      <span /><span /><span />
                    </span>
                    Checking live listings…
                  </div>
                </div>
              </div>
            )}

            <div ref={endRef} />
          </div>

          <div className="asst-composer-wrap">
            {error && <p className="form-error" role="alert">{error}</p>}

            {messages.length > 0 && (
              <div className="asst-quick-row" aria-label="Quick follow-ups">
                {QUICK_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    className="asst-quick-chip"
                    disabled={sending}
                    onClick={() => askQuestion(prompt)}
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            )}

            <form
              className="asst-composer"
              onSubmit={(event) => {
                event.preventDefault();
                askQuestion(question);
              }}
            >
              <input
                type="text"
                aria-label="Ask the AI assistant"
                placeholder="Ask about products, prices, deals, or say 'Remind me to...'"
                value={question}
                maxLength={1000}
                disabled={sending}
                onChange={(event) => setQuestion(event.target.value)}
              />
              <button
                type="submit"
                className="asst-send-btn"
                disabled={sending || !question.trim()}
              >
                <span>{sending ? 'Sending' : 'Ask'}</span>
                <SendIcon />
              </button>
            </form>

            <p className="asst-disclaimer">
              Grounded in real Local Listing database records · Reminders are saved only after you confirm.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
