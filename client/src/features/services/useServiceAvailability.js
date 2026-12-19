import { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest } from '../../api/http.js';

export function isPendingBooking(person) {
  return person.status === 'booked' && !person.booking_accepted_at;
}

export function acceptanceSeconds(person, clock) {
  return Math.max(0, Math.ceil((Date.parse(person.booking_expires_at) - clock) / 1000));
}

// Both views use the same server deadlines. Recheck on expiry in case the
// provider accepted in another tab just before the deadline.
export default function useServiceAvailability(path, pollMs, onSettings) {
  const [people, setPeople] = useState([]);
  const [error, setError] = useState('');
  const [clock, setClock] = useState(Date.now);
  const offset = useRef(0);
  const active = useRef(null);
  const timer = useRef(null);

  const load = useCallback(async function refresh() {
    clearTimeout(timer.current);
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    let delay = pollMs;
    try {
      const result = await apiRequest(path, { signal: controller.signal });
      if (controller.signal.aborted) return;
      const now = result.serverTime ?? Date.now();
      offset.current = now - Date.now();
      setClock(now);
      setPeople(result.data);
      setError('');
      onSettings?.(result.settings);
      for (const person of result.data) {
        if (isPendingBooking(person) && person.booking_expires_at) {
          delay = Math.min(delay, Math.max(100, Date.parse(person.booking_expires_at) - now));
        }
      }
    } catch (err) {
      if (!controller.signal.aborted) setError(err.message);
    } finally {
      if (!controller.signal.aborted && !document.hidden) timer.current = setTimeout(refresh, delay);
    }
  }, [path, pollMs, onSettings]);

  const counting = people.some(person => person.status_until || isPendingBooking(person));
  useEffect(() => {
    if (!counting) return;
    const tick = setInterval(() => {
      if (!document.hidden) setClock(Date.now() + offset.current);
    }, 1000);
    return () => clearInterval(tick);
  }, [counting]);

  useEffect(() => {
    load();
    function visibilityChanged() {
      if (document.hidden) clearTimeout(timer.current);
      else load();
    }
    document.addEventListener('visibilitychange', visibilityChanged);
    return () => {
      clearTimeout(timer.current);
      active.current?.abort();
      document.removeEventListener('visibilitychange', visibilityChanged);
    };
  }, [load]);

  return { people, clock, load, loadError: error };
}
