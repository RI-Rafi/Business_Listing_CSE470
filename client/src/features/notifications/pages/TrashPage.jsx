import { useEffect, useState } from 'react';
import { apiRequest } from '../../../api/http.js';
import timeAgo from '../../../utils/timeAgo.js';

export default function TrashPage() {
  const [items, setItems] = useState([]);
  const [error, setError] = useState('');

  async function load() {
    try { const { data } = await apiRequest('/notifications/trash'); setItems(data); }
    catch (requestError) { setError(requestError.message); }
  }
  useEffect(() => { load(); }, []);

  async function restore(id) {
    await apiRequest(`/notifications/${id}/restore`, { method: 'PATCH' }); load();
  }
  async function remove(id) {
    if (!window.confirm('Permanently delete this notification?')) return;
    await apiRequest(`/notifications/${id}`, { method: 'DELETE' }); load();
  }
  async function emptyTrash() {
    if (!window.confirm('Permanently delete everything in trash?')) return;
    await apiRequest('/notifications/trash', { method: 'DELETE' }); load();
  }

  return (
    <section className="page-section mal-page">
      <p className="eyebrow">Notification inbox</p>
      <h1>Trash</h1>
      {error && <p className="form-error">{error}</p>}
      {items.length > 0 && <button className="button button-secondary" onClick={emptyTrash}>Delete all trash</button>}
      <div className="notification-list">
        {items.map((item) => (
          <article className="notification-item" key={item.id}>
            <div><strong>{item.title}</strong><div className="rich-text" dangerouslySetInnerHTML={{ __html: item.message }} /><small>Deleted {timeAgo(item.deleted_at)}</small></div>
            <div className="notification-actions"><button onClick={() => restore(item.id)}>Restore</button><button onClick={() => remove(item.id)}>Delete permanently</button></div>
          </article>
        ))}
      </div>
      {!items.length && <p>Trash is empty.</p>}
    </section>
  );
}
