import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../../../api/http.js';

const FREQUENCY_OPTIONS = [
  { value: 'daily', label: 'Every day' },
  { value: 'weekly', label: 'Every week' },
  { value: 'biweekly', label: 'Every 2 weeks' },
  { value: 'monthly', label: 'Every month' },
  { value: 'custom_days', label: 'Every N days' },
];

function frequencyLabel(frequency, intervalDays) {
  if (frequency === 'daily') return 'Every day';
  if (frequency === 'weekly') return 'Every week';
  if (frequency === 'biweekly') return 'Every 2 weeks';
  if (frequency === 'monthly') return 'Every month';
  if (frequency === 'custom_days') {
    const days = Number(intervalDays) || 1;
    return days === 1 ? 'Every day' : `Every ${days} days`;
  }
  return frequency;
}

function emptyForm() {
  return {
    businessId: '',
    productId: '',
    kind: 'good',
    title: '',
    frequency: 'weekly',
    intervalDays: 10,
    timeOfDay: '09:00',
    timezone: 'Asia/Dhaka',
    endAt: '',
    note: '',
  };
}

export default function RemindersPage() {
  const [reminders, setReminders] = useState([]);
  const [businesses, setBusinesses] = useState([]);
  const [products, setProducts] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [editDraft, setEditDraft] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadData = useCallback(async (signal) => {
    setError('');
    try {
      const [remRes, optRes] = await Promise.all([
        apiRequest('/reminders', { signal }),
        apiRequest('/reminders/options', { signal }),
      ]);
      setReminders(remRes.data || []);
      setBusinesses(optRes.businesses || []);
      setProducts(optRes.products || []);
    } catch (err) {
      if (err.name !== 'AbortError') setError(err.message || 'Could not load reminders.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadData(controller.signal);
    return () => controller.abort();
  }, [loadData]);

  const filteredProducts = useMemo(() => {
    if (!form.businessId) return products;
    return products.filter((item) => item.business_id === form.businessId);
  }, [products, form.businessId]);

  async function handleCreate(event) {
    event.preventDefault();
    setError('');
    setNotice('');
    setSaving(true);
    try {
      const payload = {
        businessId: form.businessId || null,
        productId: form.productId || null,
        kind: form.kind,
        title: form.title.trim(),
        note: form.note.trim(),
        frequency: form.frequency,
        ...(form.frequency === 'custom_days' ? { intervalDays: Number(form.intervalDays) } : {}),
        timeOfDay: form.timeOfDay,
        timezone: form.timezone.trim() || 'Asia/Dhaka',
        ...(form.endAt ? { endAt: new Date(`${form.endAt}T23:59:59`).toISOString() } : {}),
      };
      const { reminder } = await apiRequest('/reminders', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setReminders((current) => [reminder, ...current]);
      setForm(emptyForm());
      setNotice(`Scheduled "${reminder.title}". Next notification: ${new Date(reminder.next_run_at).toLocaleString()}.`);
    } catch (err) {
      setError(err.message || 'Could not create reminder.');
    } finally {
      setSaving(false);
    }
  }

  async function patchReminder(id, patch, successText) {
    setError('');
    setNotice('');
    setBusyId(id);
    try {
      const { reminder } = await apiRequest(`/reminders/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setReminders((current) => current.map((item) => (item.id === id ? reminder : item)));
      if (successText) setNotice(successText);
      if (editingId === id) {
        setEditingId(null);
        setEditDraft(null);
      }
    } catch (err) {
      setError(err.message || 'Could not update reminder.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleTriggerTest(reminder) {
    setError('');
    setNotice('');
    setBusyId(reminder.id);
    try {
      await apiRequest(`/reminders/${reminder.id}/trigger`, { method: 'POST' });
      setNotice(`Test notification sent for "${reminder.title}". Check the notification bell above!`);
    } catch (err) {
      setError(err.message || 'Could not send test notification.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(reminder) {
    setError('');
    setNotice('');
    setBusyId(reminder.id);
    try {
      await apiRequest(`/reminders/${reminder.id}`, { method: 'DELETE' });
      setReminders((current) => current.filter((item) => item.id !== reminder.id));
      setNotice(`Deleted "${reminder.title}".`);
    } catch (err) {
      setError(err.message || 'Could not delete reminder.');
    } finally {
      setBusyId(null);
    }
  }

  function startEdit(reminder) {
    setEditingId(reminder.id);
    setEditDraft({
      title: reminder.title,
      kind: reminder.kind,
      frequency: reminder.frequency,
      intervalDays: reminder.interval_days || 7,
      timeOfDay: String(reminder.time_of_day || '09:00').slice(0, 5),
      timezone: reminder.timezone || 'Asia/Dhaka',
      endAt: reminder.end_at ? String(reminder.end_at).slice(0, 10) : '',
      note: reminder.note || '',
    });
  }

  function saveEdit(event) {
    event.preventDefault();
    if (!editingId || !editDraft) return;
    patchReminder(
      editingId,
      {
        title: editDraft.title.trim(),
        kind: editDraft.kind,
        frequency: editDraft.frequency,
        ...(editDraft.frequency === 'custom_days' ? { intervalDays: Number(editDraft.intervalDays) } : {}),
        timeOfDay: editDraft.timeOfDay,
        timezone: editDraft.timezone.trim() || 'Asia/Dhaka',
        endAt: editDraft.endAt ? new Date(`${editDraft.endAt}T23:59:59`).toISOString() : null,
        note: editDraft.note.trim(),
      },
      'Reminder updated.',
    );
  }

  const activeCount = reminders.filter((item) => item.is_active).length;

  return (
    <section className="reminders-page">
      <div className="reminders-header">
        <div>
          <p className="eyebrow">Scheduled Alerts</p>
          <h1>Recurring Reminders</h1>
          <p>
            Set repeating alerts for groceries, essentials, or services. Notifications arrive in your bell
            inbox with live price, stock, and deal updates.
          </p>
        </div>
        <div className="reminders-header-actions">
          <span className="reminder-stat-pill">{activeCount} active</span>
          <Link className="category-tab" to="/assistant">Ask AI Assistant →</Link>
        </div>
      </div>

      {error && <p className="form-error page-message" role="alert">{error}</p>}
      {notice && <p className="form-success page-message" role="status">{notice}</p>}

      <div className="reminders-layout">
        <form className="listing-form reminder-create-card" onSubmit={handleCreate}>
          <h2>New reminder</h2>

          <label>
            Title
            <input
              type="text"
              required
              minLength={2}
              maxLength={160}
              value={form.title}
              onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))}
              placeholder="e.g. Monthly haircut or Weekly rice restock"
            />
          </label>

          <label>
            Shop (optional)
            <select
              value={form.businessId}
              onChange={(event) => setForm((current) => ({
                ...current,
                businessId: event.target.value,
                productId: '',
              }))}
            >
              <option value="">Any / not linked</option>
              {businesses.map((biz) => (
                <option key={biz.id} value={biz.id}>
                  {biz.name} ({biz.area || biz.city || biz.category})
                </option>
              ))}
            </select>
          </label>

          <label>
            Product or service (optional)
            <select
              value={form.productId}
              onChange={(event) => {
                const productId = event.target.value;
                const matched = products.find((item) => item.id === productId);
                setForm((current) => ({
                  ...current,
                  productId,
                  businessId: matched ? matched.business_id : current.businessId,
                  title: current.title || (matched ? `${current.kind === 'service' ? 'Book' : 'Restock'} ${matched.name}` : ''),
                }));
              }}
            >
              <option value="">Whole shop / general</option>
              {filteredProducts.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} — ৳{Number(item.price)}
                </option>
              ))}
            </select>
          </label>

          <div className="remind-form-row">
            <label>
              Type
              <select
                value={form.kind}
                onChange={(event) => setForm((current) => ({ ...current, kind: event.target.value }))}
              >
                <option value="good">Good</option>
                <option value="service">Service</option>
              </select>
            </label>

            <label>
              Frequency
              <select
                value={form.frequency}
                onChange={(event) => setForm((current) => ({ ...current, frequency: event.target.value }))}
              >
                {FREQUENCY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="remind-form-row">
            {form.frequency === 'custom_days' && (
              <label>
                Interval (days)
                <input
                  type="number"
                  min={1}
                  max={365}
                  required
                  value={form.intervalDays}
                  onChange={(event) => setForm((current) => ({ ...current, intervalDays: event.target.value }))}
                />
              </label>
            )}

            <label>
              Time of day
              <input
                type="time"
                required
                value={form.timeOfDay}
                onChange={(event) => setForm((current) => ({ ...current, timeOfDay: event.target.value }))}
              />
            </label>

            <label>
              End date (optional)
              <input
                type="date"
                value={form.endAt}
                onChange={(event) => setForm((current) => ({ ...current, endAt: event.target.value }))}
              />
            </label>
          </div>

          <label>
            Timezone
            <input
              type="text"
              maxLength={64}
              value={form.timezone}
              onChange={(event) => setForm((current) => ({ ...current, timezone: event.target.value }))}
            />
          </label>

          <label>
            Note (optional)
            <textarea
              rows={2}
              maxLength={1000}
              value={form.note}
              onChange={(event) => setForm((current) => ({ ...current, note: event.target.value }))}
              placeholder="Quantity, preferred barber, or budget..."
            />
          </label>

          <button type="submit" className="button" disabled={saving}>
            {saving ? 'Saving…' : 'Create reminder'}
          </button>
        </form>

        <div className="reminders-list-wrap">
          <h2>Your reminders ({reminders.length})</h2>
          {loading ? (
            <p>Loading your reminders…</p>
          ) : reminders.length === 0 ? (
            <div className="reminder-empty">
              <p>No recurring reminders yet.</p>
              <p>
                Create one on the left, click the <strong>=</strong> menu on any shop item, or ask the{' '}
                <Link className="text-link" to="/assistant">AI Assistant</Link>.
              </p>
            </div>
          ) : (
            <div className="reminders-list">
              {reminders.map((reminder) => {
                const isEditing = editingId === reminder.id;
                const isBusy = busyId === reminder.id;
                return (
                  <article
                    key={reminder.id}
                    className={`reminder-card${reminder.is_active ? '' : ' is-paused'}`}
                  >
                    <div className="reminder-card-top">
                      <div>
                        <div className="reminder-badges">
                          <span className={`reminder-badge${reminder.is_active ? ' is-active' : ''}`}>
                            {reminder.is_active ? 'Active' : 'Paused'}
                          </span>
                          <span className="reminder-badge">
                            {reminder.kind === 'service' ? 'Service' : 'Good'}
                          </span>
                          <span className="reminder-badge">
                            {frequencyLabel(reminder.frequency, reminder.interval_days)}
                          </span>
                          {Number(reminder.active_deal_count) > 0 && (
                            <span className="reminder-badge is-deal">
                              {reminder.active_deal_count} active deal{reminder.active_deal_count > 1 ? 's' : ''}
                            </span>
                          )}
                        </div>
                        <h3>{reminder.title}</h3>
                      </div>
                      <small className="reminder-time">
                        {String(reminder.time_of_day || '').slice(0, 5)} ({reminder.timezone})
                      </small>
                    </div>

                    {(reminder.business_name || reminder.product_name) && (
                      <div className="reminder-live-info">
                        {reminder.product_name && <strong>{reminder.product_name}</strong>}
                        {reminder.product_name && reminder.business_name ? ' at ' : ''}
                        {reminder.business_id ? (
                          <Link className="text-link" to={`/businesses/${reminder.business_id}`}>
                            {reminder.business_name || 'View shop'}
                          </Link>
                        ) : (
                          reminder.business_name
                        )}
                        {reminder.product_price !== null && reminder.product_price !== undefined && (
                          <span>
                            {' · '}৳{Number(reminder.product_price)}
                            {reminder.product_is_active === false
                              ? ' (inactive)'
                              : ` · ${reminder.product_stock} in stock`}
                          </span>
                        )}
                      </div>
                    )}

                    {reminder.note && <p className="reminder-note">{reminder.note}</p>}

                    <div className="reminder-meta">
                      <span>
                        <strong>Next alert:</strong>{' '}
                        {new Date(reminder.next_run_at).toLocaleString()}
                      </span>
                      {reminder.last_sent_at && (
                        <span>
                          <strong>Last sent:</strong>{' '}
                          {new Date(reminder.last_sent_at).toLocaleString()}
                        </span>
                      )}
                      {reminder.end_at && (
                        <span>
                          <strong>Ends:</strong>{' '}
                          {new Date(reminder.end_at).toLocaleDateString()}
                        </span>
                      )}
                    </div>

                    {isEditing && editDraft ? (
                      <form className="reminder-edit-form" onSubmit={saveEdit}>
                        <label>
                          Title
                          <input
                            type="text"
                            required
                            value={editDraft.title}
                            onChange={(event) => setEditDraft((d) => ({ ...d, title: event.target.value }))}
                          />
                        </label>
                        <div className="remind-form-row">
                          <label>
                            Frequency
                            <select
                              value={editDraft.frequency}
                              onChange={(event) => setEditDraft((d) => ({ ...d, frequency: event.target.value }))}
                            >
                              {FREQUENCY_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>{opt.label}</option>
                              ))}
                            </select>
                          </label>
                          {editDraft.frequency === 'custom_days' && (
                            <label>
                              Days
                              <input
                                type="number"
                                min={1}
                                max={365}
                                required
                                value={editDraft.intervalDays}
                                onChange={(event) => setEditDraft((d) => ({ ...d, intervalDays: event.target.value }))}
                              />
                            </label>
                          )}
                          <label>
                            Time
                            <input
                              type="time"
                              required
                              value={editDraft.timeOfDay}
                              onChange={(event) => setEditDraft((d) => ({ ...d, timeOfDay: event.target.value }))}
                            />
                          </label>
                        </div>
                        <label>
                          Note
                          <textarea
                            rows={2}
                            value={editDraft.note}
                            onChange={(event) => setEditDraft((d) => ({ ...d, note: event.target.value }))}
                          />
                        </label>
                        <div className="reminder-actions">
                          <button type="submit" className="button button-small" disabled={isBusy}>
                            Save changes
                          </button>
                          <button
                            type="button"
                            className="category-tab"
                            onClick={() => { setEditingId(null); setEditDraft(null); }}
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    ) : (
                      <div className="reminder-actions">
                        <button
                          type="button"
                          className="button button-small"
                          disabled={isBusy}
                          onClick={() => handleTriggerTest(reminder)}
                        >
                          Send test now
                        </button>
                        <button
                          type="button"
                          className="category-tab"
                          disabled={isBusy}
                          onClick={() =>
                            patchReminder(
                              reminder.id,
                              { snoozeMinutes: 1440 },
                              `Snoozed "${reminder.title}" by 1 day.`,
                            )
                          }
                        >
                          Snooze 1 day
                        </button>
                        <button
                          type="button"
                          className="category-tab"
                          disabled={isBusy}
                          onClick={() =>
                            patchReminder(
                              reminder.id,
                              { isActive: !reminder.is_active },
                              reminder.is_active ? 'Reminder paused.' : 'Reminder resumed.',
                            )
                          }
                        >
                          {reminder.is_active ? 'Pause' : 'Resume'}
                        </button>
                        <button
                          type="button"
                          className="category-tab"
                          disabled={isBusy}
                          onClick={() => startEdit(reminder)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="remove-action"
                          disabled={isBusy}
                          onClick={() => handleDelete(reminder)}
                        >
                          Delete
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
