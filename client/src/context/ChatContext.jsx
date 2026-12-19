import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { apiRequest } from '../api/http.js';

const ChatContext = createContext(null);

export function ChatProvider({ user, children }) {
  const [isOpen, setIsOpen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [viewMode, setViewMode] = useState('thread');
  const [activeTarget, setActiveTarget] = useState(null);
  const [conversations, setConversations] = useState([]);
  const [activeConversation, setActiveConversation] = useState(null);
  const [messages, setMessages] = useState([]);
  const [hasConversations, setHasConversations] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const activeConversationIdRef = useRef(null);

  useEffect(() => {
    activeConversationIdRef.current = activeConversation?.id || null;
  }, [activeConversation?.id]);

  const refreshUnreadAndList = useCallback(async ({ businessId = '', summaryOnly = false } = {}) => {
    const token = localStorage.getItem('local-listing-token');
    if (!user || !token) return [];
    try {
      const params = new URLSearchParams();
      if (businessId) params.set('businessId', businessId);
      const querySuffix = params.toString() ? `?${params.toString()}` : '';
      const [{ data }, unread] = await Promise.all([
        summaryOnly ? { data: [] } : apiRequest(`/chat/conversations${querySuffix}`),
        apiRequest('/chat/unread-count'),
      ]);
      if (token !== localStorage.getItem('local-listing-token')) return [];
      setHasConversations(Boolean(unread.hasConversations));
      if (!businessId && !summaryOnly) {
        setConversations(data);
      }
      setUnreadCount(Number(unread.count || 0));
      return data;
    } catch {
      return [];
    }
  }, [user]);

  useEffect(() => {
    if (!user) {
      setConversations([]);
      setActiveConversation(null);
      setMessages([]);
      setUnreadCount(0);
      setHasConversations(false);
      setError('');
      return;
    }
    refreshUnreadAndList({ summaryOnly: true });
  }, [user, refreshUnreadAndList]);

  useEffect(() => {
    if (!user) return;
    const refresh = () => {
      if (!document.hidden) refreshUnreadAndList({ summaryOnly: !isOpen || isMinimized || viewMode !== 'list' });
    };
    const timer = window.setInterval(refresh, 15_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [user, isOpen, isMinimized, viewMode, refreshUnreadAndList]);

  const loadConversationMessages = useCallback(async (conversationId, { silent = false } = {}) => {
    if (!conversationId || !localStorage.getItem('local-listing-token')) return;
    if (!silent) {
      setLoading(true);
      setError('');
    }
    try {
      const { conversation, messages: threadMessages } = await apiRequest(
        `/chat/conversations/${conversationId}/messages`,
      );
      if (activeConversationIdRef.current && activeConversationIdRef.current !== conversationId && silent) {
        return;
      }
      setActiveConversation(conversation);
      setMessages(threadMessages);
      if (!silent || conversation.unread_count > 0) refreshUnreadAndList({ summaryOnly: true });
    } catch (requestError) {
      if (!silent) setError(requestError.message);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [refreshUnreadAndList]);

  useEffect(() => {
    if (!user || !isOpen || isMinimized || viewMode !== 'thread' || !activeConversation?.id) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadConversationMessages(activeConversation.id, { silent: true });
      }
    }, 2500);
    return () => window.clearInterval(timer);
  }, [user, isOpen, isMinimized, viewMode, activeConversation?.id, loadConversationMessages]);

  const openOwnerInbox = useCallback(async (businessId, productId = null) => {
    setLoading(true);
    setError('');
    try {
      const { data } = await apiRequest(
        `/chat/conversations${businessId ? `?businessId=${encodeURIComponent(businessId)}` : ''}`,
      );
      setConversations(data);
      const matching = productId
        ? data.find((item) => String(item.product_id) === String(productId))
        : data[0];
      if (matching && data.length === 1) {
        setActiveConversation(matching);
        setViewMode('thread');
        await loadConversationMessages(matching.id, { silent: true });
      } else {
        setActiveConversation(null);
        setMessages([]);
        setViewMode('list');
      }
    } catch (requestError) {
      setError(requestError.message);
      setViewMode('list');
    } finally {
      setLoading(false);
    }
  }, [loadConversationMessages]);

  const openItemChat = useCallback(async (target) => {
    setActiveTarget(target);
    setIsOpen(true);
    setIsMinimized(false);
    setError('');

    if (!user || !localStorage.getItem('local-listing-token')) {
      setActiveConversation(null);
      setMessages([]);
      setViewMode('thread');
      return;
    }

    if (target?.ownerId && String(target.ownerId) === String(user.id)) {
      await openOwnerInbox(target.businessId, target.productId);
      return;
    }

    setLoading(true);
    setViewMode('thread');
    try {
      const { conversation, messages: threadMessages } = await apiRequest('/chat/conversations', {
        method: 'POST',
        body: JSON.stringify({
          businessId: target.businessId,
          productId: target.productId || null,
        }),
      });
      setActiveConversation(conversation);
      setMessages(threadMessages);
      refreshUnreadAndList({ summaryOnly: true });
    } catch (requestError) {
      if (requestError.message?.toLowerCase().includes('owners cannot start')) {
        await openOwnerInbox(target.businessId, target.productId);
      } else {
        setError(requestError.message);
      }
    } finally {
      setLoading(false);
    }
  }, [user, openOwnerInbox, refreshUnreadAndList]);

  const openInbox = useCallback(async () => {
    setIsOpen(true);
    setIsMinimized(false);
    setError('');
    if (!user) {
      setViewMode('thread');
      return;
    }
    setViewMode('list');
    setLoading(true);
    try {
      await refreshUnreadAndList();
    } finally {
      setLoading(false);
    }
  }, [user, refreshUnreadAndList]);

  const selectConversation = useCallback(async (conversation) => {
    setActiveConversation(conversation);
    setViewMode('thread');
    await loadConversationMessages(conversation.id);
  }, [loadConversationMessages]);

  const sendMessage = useCallback(async (rawBody) => {
    const trimmed = String(rawBody ?? '').trim();
    if (!trimmed || !activeConversation?.id) return false;
    setSending(true);
    setError('');
    try {
      const { message } = await apiRequest(
        `/chat/conversations/${activeConversation.id}/messages`,
        {
          method: 'POST',
          body: JSON.stringify({ body: trimmed }),
        },
      );
      setMessages((current) => [...current, message]);
      refreshUnreadAndList({ summaryOnly: true });
      return true;
    } catch (requestError) {
      setError(requestError.message);
      return false;
    } finally {
      setSending(false);
    }
  }, [activeConversation?.id, refreshUnreadAndList]);

  const closeChat = useCallback(() => {
    setIsOpen(false);
    setIsMinimized(false);
    setError('');
  }, []);

  const toggleMinimize = useCallback(() => {
    setIsMinimized((current) => !current);
  }, []);

  return (
    <ChatContext.Provider
      value={{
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
        hasConversations,
        loading,
        sending,
        error,
        openItemChat,
        openInbox,
        selectConversation,
        sendMessage,
        closeChat,
        toggleMinimize,
        refreshUnreadAndList,
      }}
    >
      {children}
    </ChatContext.Provider>
  );
}

export function useChat() {
  return useContext(ChatContext);
}
