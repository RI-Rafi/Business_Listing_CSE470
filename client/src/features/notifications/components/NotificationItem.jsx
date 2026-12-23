import timeAgo from '../../../utils/timeAgo.js';
import { Link } from 'react-router-dom';
export default function NotificationItem({ notification, act, onClose }) {
  const path = `/notifications/${notification.id}`;

  return (
    <article className={`notification-item ${notification.read_at ? '' : 'notification-unread'}`}>
      <div className="notification-copy">
        {notification.data?.businessName && <small>{notification.data.businessName}</small>}
        <strong>{notification.title}</strong>
        <div className="notification-rich rich-text" dangerouslySetInnerHTML={{ __html: notification.message }} />
        {notification.data?.startsAt && <small>Starts {new Date(notification.data.startsAt).toLocaleString()}</small>}
        <small>{timeAgo(notification.created_at)}</small>
      </div>
      <div className="notification-actions">
        {notification.type === 'shop_order' && (
          <Link onClick={onClose} to={notification.data?.businessId
            ? `/payments?view=business&businessId=${notification.data.businessId}`
            : '/payments?view=business'}>Business orders</Link>
        )}
        {notification.type === 'salary_payment' && (
          <Link onClick={onClose} to={`/services/history?month=${notification.data.month}#salary-${notification.data.businessId}`}>View salary receipt</Link>
        )}
        {notification.type === 'payment' && notification.data?.paymentId && (
          <Link onClick={onClose} to={`/payments/${notification.data.paymentId}/invoice`}>View invoice</Link>
        )}
        {notification.type === 'business_verification' && notification.data?.businessId && (
          <Link onClick={onClose} to={notification.data.action === 'verify'
            ? `/businesses/${notification.data.businessId}` : `/verification/${notification.data.businessId}`}>
            {notification.data.action === 'verify' ? 'View shop' : 'Verify business'}
          </Link>
        )}
        {!notification.response && ['item_request', 'feature_request', 'service_person_invitation'].includes(notification.type) &&
          <Link to={`/requests/${notification.id}`} onClick={onClose}>Review request</Link>}
        {notification.type === 'service_booking' && notification.data?.businessId && <Link className="button button-small" to={`/services?businessId=${notification.data.businessId}`}>Open service page</Link>}
        {notification.type === 'reminder' && notification.data?.businessId && (
          <Link onClick={onClose} to={`/businesses/${notification.data.businessId}`}>Open shop</Link>
        )}
        {notification.type === 'reminder' && (
          <Link onClick={onClose} to="/reminders">Manage reminders</Link>
        )}
        {!notification.read_at && <button onClick={() => act(`${path}/read`)}>Mark read</button>}
        {notification.response && <small>Responded: {notification.response}</small>}
        <button onClick={() => act(`${path}/trash`)}>Trash</button>
      </div>
    </article>
  );
}
