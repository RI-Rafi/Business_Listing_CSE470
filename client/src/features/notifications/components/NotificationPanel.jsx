import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../../../api/http.js';
import NotificationItem from './NotificationItem.jsx';

export default function NotificationPanel({ open, onClose, onChanged }) {
  const [notifications, setNotifications] = useState([]);
  const [error, setError] = useState('');

  async function load() {
    try {
      const { data } = await apiRequest('/notifications');
      setNotifications(data);
      setError('');
      onChanged();
    } catch (requestError) { setError(requestError.message); }
  }

  useEffect(() => { if (open) load(); }, [open]);
  if (!open) return null;

  async function readAll() {
    await apiRequest('/notifications/read-all', { method: 'PATCH' });
    load();
  }

  async function clear() {
    await apiRequest('/notifications/clear', { method: 'PATCH' });
    load();
  }

  return (
    <aside className="notification-panel" aria-label="Notifications">
      <div className="notification-panel-heading">
        <h2>Notifications</h2>
        <button type="button" onClick={onClose} aria-label="Close notifications">×</button>
      </div>
      {error && <p className="form-error">{error}</p>}
      <div className="notification-toolbar">
        <button onClick={readAll}>Mark all read</button>
        <button onClick={clear}>Clear all</button>
        <Link to="/notifications/trash">Trash</Link>
      </div>
      <div className="notification-list">
        {notifications.map((item) => <NotificationItem key={item.id} notification={item} onChanged={load} />)}
        {!notifications.length && <p className="empty-notifications">You are all caught up.</p>}
      </div>
    </aside>
  );
}
