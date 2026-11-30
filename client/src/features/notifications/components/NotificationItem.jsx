import timeAgo from '../../../utils/timeAgo.js';
import { apiRequest } from '../../../api/http.js';

export default function NotificationItem({ notification, onChanged }) {
  async function act(method, path, decision) {
    await apiRequest(path, { method, body: decision ? JSON.stringify({ decision }) : undefined });
    onChanged();
  }

  return (
    <article className={`notification-item ${notification.read_at ? '' : 'notification-unread'}`}>
      <div className="notification-copy">
        <strong>{notification.title}</strong>
        <div className="notification-rich rich-text" dangerouslySetInnerHTML={{ __html: notification.message }} />
        <small>{timeAgo(notification.created_at)}</small>
      </div>
      <div className="notification-actions">
        {!notification.read_at && <button onClick={() => act('PATCH', `/notifications/${notification.id}/read`)}>Mark read</button>}
        {!notification.response && notification.data?.actions && (
          <>
            {notification.data.actions.includes('accept') && <button onClick={() => act('POST', `/notifications/${notification.id}/respond`, 'accept')}>Accept</button>}
            {notification.data.actions.includes('decline') && <button onClick={() => act('POST', `/notifications/${notification.id}/respond`, 'decline')}>Decline</button>}
          </>
        )}
        {notification.response && <small>Responded: {notification.response}</small>}
        <button onClick={() => act('PATCH', `/notifications/${notification.id}/trash`)}>Trash</button>
      </div>
    </article>
  );
}
