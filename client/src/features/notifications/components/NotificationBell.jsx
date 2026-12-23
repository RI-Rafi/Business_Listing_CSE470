import { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { API_URL, apiRequest } from '../../../api/http.js';
import NotificationPanel from './NotificationPanel.jsx';

export default function NotificationBell({ user, onFeatureChange }) {
  const [count, setCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [revision, setRevision] = useState(0);
  const socket = useRef(null);
  const refresh = useCallback(() => setRevision((value) => value + 1), []);

  useEffect(() => {
    const connection = io(new URL(API_URL, window.location.origin).origin, {
      transports: ['websocket'],
      auth: { token: localStorage.getItem('local-listing-token') },
      autoConnect: false,
    });
    socket.current = connection;
    connection.on('connect', refresh);
    connection.on('inbox-changed', refresh);
    connection.on('verification-changed', () => window.dispatchEvent(new Event('verification-changed')));
    connection.io.on('reconnect', () => window.dispatchEvent(new Event('verification-changed')));
    if (onFeatureChange) {
      connection.on('connect', onFeatureChange);
      connection.on('feature-requests-changed', onFeatureChange);
      window.addEventListener('focus', onFeatureChange);
    }
    function renew() {
      connection.auth = { token: localStorage.getItem('local-listing-token') };
      connection.disconnect().connect();
    }
    window.addEventListener('session-renewed', renew);
    connection.connect();
    return () => {
      window.removeEventListener('session-renewed', renew);
      if (onFeatureChange) window.removeEventListener('focus', onFeatureChange);
      connection.disconnect();
      socket.current = null;
    };
  }, [user.id, refresh, onFeatureChange]);

  useEffect(() => {
    const controller = new AbortController();
    apiRequest('/notifications/unread-count', { signal: controller.signal })
      .then(({ count: unread }) => { if (!controller.signal.aborted) setCount(unread); })
      .catch(() => {});
    return () => controller.abort();
  }, [revision, user.id]);

  function refreshIfOffline() {
    if (!socket.current?.connected) refresh();
  }

  return (
    <div className="notification-bell-wrap">
      <button className="notification-bell" type="button" aria-expanded={open} aria-label={`Notifications, ${count} unread`} onClick={() => {
        if (!open) refreshIfOffline();
        setOpen((value) => !value);
      }}>
        🔔 <span aria-live="polite">{count}</span>
      </button>
      {open && <NotificationPanel revision={revision} onClose={() => setOpen(false)} onChanged={refreshIfOffline} />}
    </div>
  );
}
