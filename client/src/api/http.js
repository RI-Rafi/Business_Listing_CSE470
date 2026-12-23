export const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:5000/api';

export function shopImageUrl(value) {
  return value?.startsWith('/businesses/') ? API_URL + value : value;
}

// Only coalesce identical outstanding reads. Never retain completed responses,
// share cancellation between callers or reuse a read across a write.
const pending = new Map();
export function apiRequest(path, options = {}) {
  const token = localStorage.getItem('local-listing-token');
  const read = (options.method ?? 'GET').toUpperCase() === 'GET';
  if (!read) {
    pending.clear();
    return request(path, options, token).finally(() => pending.clear());
  }
  if (options.signal) {
    // A view may unmount immediately (including Strict Mode's effect check).
    // Let its cleanup run before starting an already cancelled request.
    return Promise.resolve().then(() => {
      options.signal.throwIfAborted();
      return request(path, options, token);
    });
  }
  if (Object.keys(options).length) return request(path, options, token);
  const key = JSON.stringify([token, path]);
  if (pending.has(key)) return pending.get(key);
  const result = request(path, options, token).finally(() => {
    if (pending.get(key) === result) pending.delete(key);
  });
  pending.set(key, result);
  return result;
}

async function request(path, options, token) {
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    cache: 'no-store',
    headers: {
      ...(options.body && !(options.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });

  const body = await response.json().catch(() => null);

  if (!response.ok) {
    const error = Object.assign(new Error(body?.message ?? 'The request could not be completed.'), { status: response.status });
    if (path === '/auth/login' && response.status === 401) error.recoveryTicket = body?.recoveryTicket;
    throw error;
  }

  return body;
}

