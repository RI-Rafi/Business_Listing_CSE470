import timeAgo from '../../../utils/timeAgo.js';
import { Link } from 'react-router-dom';
export default function NotificationItem({ notification, act }) {
  const path = `/notifications/${notification.id}`;
  const actions = Array.isArray(notification.data?.actions)
    ? notification.data.actions
    : ['accept', 'decline'];

  return (
    <article className={`notification-item ${notification.read_at ? '' : 'notification-unread'}`}>
      <div className="notification-copy">
        {notification.data?.businessName && <small>{notification.data.businessName}</small>}
        <strong>{notification.title}</strong>
        <div className="notification-rich rich-text" dangerouslySetInnerHTML={{ __html: notification.message }} />
        <small>{timeAgo(notification.created_at)}</small>
      </div>
      <div className="notification-actions">
        {notification.type === 'service_booking' && notification.data?.businessId && <Link className="button button-small" to={`/services?businessId=${notification.data.businessId}`}>Open service page</Link>}
        {!notification.read_at && <button onClick={() => act(`${path}/read`)}>Mark read</button>}
        {!notification.response && (
          <>
            {actions.includes('accept') && <button onClick={() => act(`${path}/respond`, 'POST', 'accept')}>Accept</button>}
            {actions.includes('decline') && <button onClick={() => act(`${path}/respond`, 'POST', 'decline')}>Decline</button>}
          </>
        )}
        {notification.response && <small>Responded: {notification.response}</small>}
        <button onClick={() => act(`${path}/trash`)}>Trash</button>
      </div>
    </article>
  );
}
