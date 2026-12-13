import { useEffect, useState } from 'react';
import { apiRequest } from '../../api/http.js';

export default function useSubscriberCounts(enabled, userId) {
  const [counts, setCounts] = useState({});
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let pending = false;
    async function refresh() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const result = await apiRequest('/subscriptions/owner-counts', { signal: controller.signal });
        if (!controller.signal.aborted) setCounts(result.counts);
      } catch { /* Retry on the next refresh. */ }
      finally { pending = false; }
    }
    refresh();
    const timer = window.setInterval(refresh, 5000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [enabled, userId]);
  return counts;
}
