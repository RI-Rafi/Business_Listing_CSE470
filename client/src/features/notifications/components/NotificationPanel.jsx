import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../../../api/http.js';
import NotificationItem from './NotificationItem.jsx';

export default function NotificationPanel({ revision, onClose, onChanged }) {
  const [notifications, setNotifications] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    apiRequest('/notifications', { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) { setNotifications(data); setError(''); }
      })
      .catch((e) => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [revision]);

  async function act(path, method = 'PATCH', decision) {
    setError('');
    try {
      await apiRequest(path, { method, body: decision ? JSON.stringify({ decision }) : undefined });
      onChanged();
    } catch (e) { setError(e.message); }
  }

  return (
    <aside className="notification-panel" aria-label="Notifications">
      <div className="notification-panel-heading">
        <h2>Notifications</h2>
        <button type="button" onClick={onClose} aria-label="Close notifications">×</button>
      </div>
      {error && <p className="form-error">{error}</p>}
      <div className="notification-toolbar">
        <button onClick={() => act('/notifications/read-all')}>Mark all read</button>
        <button onClick={() => act('/notifications/clear')}>Clear all</button>
        <Link to="/notifications/trash" onClick={onClose}>Trash</Link>
      </div>
      <div className="notification-list">
        {notifications?.map((item) => <NotificationItem key={item.id} notification={item} act={act} />)}
        {notifications === null && !error && <p>Loading notifications…</p>}
        {notifications?.length === 0 && <p className="empty-notifications">You are all caught up.</p>}
      </div>
    </aside>
  );
}
