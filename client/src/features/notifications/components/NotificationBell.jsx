import { useEffect, useState } from 'react';
import { apiRequest } from '../../../api/http.js';
import NotificationPanel from './NotificationPanel.jsx';

export default function NotificationBell({ user }) {
  const [count, setCount] = useState(0);
  const [open, setOpen] = useState(false);

  async function loadCount() {
    if (!user) return;
    try {
      const { count: value } = await apiRequest('/notifications/unread-count');
      setCount(value);
    } catch {}
  }

  useEffect(() => {
    loadCount();
    const timer = window.setInterval(loadCount, 30_000);
    return () => window.clearInterval(timer);
  }, [user]);

  return (
    <div className="notification-bell-wrap">
      <button className="notification-bell" type="button" aria-label={`Notifications, ${count} unread`} onClick={() => setOpen((value) => !value)}>
        Bell <span>{count}</span>
      </button>
      <NotificationPanel open={open} onClose={() => setOpen(false)} onChanged={loadCount} />
    </div>
  );
}
