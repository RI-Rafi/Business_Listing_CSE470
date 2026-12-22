import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'react-router-dom';
import { apiRequest } from '../../../api/http.js';

const FREQUENCY_OPTIONS = [
  { value: 'daily', label: 'Every day' },
  { value: 'weekly', label: 'Every week' },
  { value: 'biweekly', label: 'Every 2 weeks' },
  { value: 'monthly', label: 'Every month' },
  { value: 'custom_days', label: 'Every N days' },
];

export default function RemindMeModal({
  open,
  onClose,
  businessId = null,
  businessName = '',
  productId = null,
  productName = '',
  defaultKind = 'good',
  onCreated,
}) {
  const location = useLocation();
  const isSignedIn = Boolean(localStorage.getItem('local-listing-token'));
  const defaultTitle = productName
    ? `${defaultKind === 'service' ? 'Book' : 'Restock'} ${productName}`
    : businessName
      ? `Check ${businessName}`
      : '';

  const [title, setTitle] = useState(defaultTitle);
  const [kind, setKind] = useState(defaultKind);
  const [frequency, setFrequency] = useState('weekly');
  const [intervalDays, setIntervalDays] = useState(10);
  const [timeOfDay, setTimeOfDay] = useState('09:00');
  const [timezone, setTimezone] = useState('Asia/Dhaka');
  const [endAt, setEndAt] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    if (!open) return;
    setTitle(defaultTitle);
    setKind(defaultKind);
    setFrequency('weekly');
    setIntervalDays(10);
    setTimeOfDay('09:00');
    setTimezone('Asia/Dhaka');
    setEndAt('');
    setNote('');
    setError('');
    setSuccess('');
  }, [open, defaultTitle, defaultKind]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setSuccess('');
    setSaving(true);
    try {
      const payload = {
        businessId: businessId || null,
        productId: productId || null,
        kind,
        title: title.trim(),
        note: note.trim(),
        frequency,
        ...(frequency === 'custom_days' ? { intervalDays: Number(intervalDays) } : {}),
        timeOfDay,
        timezone: timezone.trim() || 'Asia/Dhaka',
        ...(endAt ? { endAt: new Date(`${endAt}T23:59:59`).toISOString() } : {}),
      };
      const { reminder } = await apiRequest('/reminders', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setSuccess(`Reminder saved! Next alert: ${new Date(reminder.next_run_at).toLocaleString()}.`);
      onCreated?.(reminder);
    } catch (err) {
      setError(err.message || 'Could not save reminder.');
    } finally {
      setSaving(false);
    }
  }

  return createPortal(
    <div
      className="remind-modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
    >
      <div className="remind-modal" role="dialog" aria-modal="true" aria-labelledby="remind-modal-title">
        <button type="button" className="market-modal-close" aria-label="Close reminder dialog" onClick={onClose}>
          ×
        </button>
        <p className="eyebrow">Recurring Reminder</p>
        <h2 id="remind-modal-title">Remind me</h2>
        {(productName || businessName) && (
          <p className="remind-modal-target">
            {productName && <strong>{productName}</strong>}
            {productName && businessName ? ' · ' : ''}
            {businessName}
          </p>
        )}

        {!isSignedIn ? (
          <div className="remind-auth-prompt">
            <p>Sign in to schedule recurring reminders and receive live notifications.</p>
            <div className="remind-modal-actions">
              <Link className="button button-small" to="/login" state={{ from: location.pathname }}>
                Sign in
              </Link>
              <button type="button" className="category-tab" onClick={onClose}>
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <form className="remind-modal-form" onSubmit={handleSubmit}>
            <label>
              Reminder title
              <input
                type="text"
                required
                minLength={2}
                maxLength={160}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="e.g. Restock Rice 5kg"
              />
            </label>

            <div className="remind-form-row">
              <label>
                Type
                <select value={kind} onChange={(event) => setKind(event.target.value)}>
                  <option value="good">Good / Product</option>
                  <option value="service">Service</option>
                </select>
              </label>

              <label>
                Repeats
                <select value={frequency} onChange={(event) => setFrequency(event.target.value)}>
                  {FREQUENCY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </label>
            </div>

            <div className="remind-form-row">
              {frequency === 'custom_days' && (
                <label>
                  Every (days)
                  <input
                    type="number"
                    min={1}
                    max={365}
                    required
                    value={intervalDays}
                    onChange={(event) => setIntervalDays(event.target.value)}
                  />
                </label>
              )}

              <label>
                Time of day
                <input
                  type="time"
                  required
                  value={timeOfDay}
                  onChange={(event) => setTimeOfDay(event.target.value)}
                />
              </label>

              <label>
                End date (optional)
                <input
                  type="date"
                  value={endAt}
                  onChange={(event) => setEndAt(event.target.value)}
                />
              </label>
            </div>

            <label>
              Timezone
              <input
                type="text"
                maxLength={64}
                value={timezone}
                onChange={(event) => setTimezone(event.target.value)}
              />
            </label>

            <label>
              Note (optional)
              <textarea
                rows={2}
                maxLength={1000}
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="Anything to remember when this alert fires..."
              />
            </label>

            {error && <p className="form-error" role="alert">{error}</p>}
            {success && (
              <p className="form-success" role="status">
                {success}{' '}
                <Link className="text-link" to="/reminders" onClick={onClose}>Manage reminders</Link>
              </p>
            )}

            <div className="remind-modal-actions">
              <button type="submit" className="button button-small" disabled={saving}>
                {saving ? 'Saving…' : 'Save reminder'}
              </button>
              <button type="button" className="category-tab" onClick={onClose}>
                Close
              </button>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body,
  );
}
