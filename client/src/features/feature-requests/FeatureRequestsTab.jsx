import { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { apiRequest } from '../../api/http.js';
import './feature-requests.css';

export default function FeatureRequestsTab({ revision }) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    apiRequest('/admin/feature-requests/unread-count', { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setCount(result.count); })
      .catch(() => {}); // Preserve the last known count until reconnect or focus.
    return () => controller.abort();
  }, [revision]);

  return (
    <NavLink to="/feature-requests" className="feature-tab">
      Feature requests
      <span aria-live="polite">{count > 0 && <span className="feature-count" aria-label={`${count} unread`}>{count}</span>}</span>
    </NavLink>
  );
}
