import { useEffect, useState } from 'react';
import { apiRequest } from '../../api/http.js';

function NewPasswords() {
  return <>
    <label>New password
      <input type="password" name="password" autoComplete="new-password" minLength={8} maxLength={128} required />
      <small>Use at least 8 characters.</small>
    </label>
    <label>Re-enter new password
      <input type="password" name="confirmPassword" autoComplete="new-password" minLength={8} maxLength={128} required />
    </label>
  </>;
}

function readPasswords(form) {
  const fields = Object.fromEntries(new FormData(form));
  if (fields.password !== fields.confirmPassword) throw new Error('The passwords do not match.');
  if (new TextEncoder().encode(fields.password).length > 72) throw new Error('Use a shorter password (up to 72 bytes).');
  return fields;
}

export function ForgotPassword({ email, ticket, onBack }) {
  const [sent, setSent] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!seconds) return undefined;
    const timer = setTimeout(() => setSeconds(seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [seconds]);

  async function send() {
    setBusy(true);
    setError('');
    try {
      await apiRequest('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ ticket }) });
      setSent(true);
      setSeconds(60);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function submit(event) {
    event.preventDefault();
    if (!sent) return send();
    setError('');
    setBusy(true);
    try {
      const fields = readPasswords(event.currentTarget);
      await apiRequest('/auth/reset-password', { method: 'POST', body: JSON.stringify({ ticket, ...fields }) });
      onBack(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return <form className="auth-card recovery-card" onSubmit={submit}>
    <div>
      <p className="eyebrow">Account recovery</p>
      <h2>{sent ? 'Reset your password' : 'Forgot password?'}</h2>
    </div>
    <p role="status">{sent ? 'If this account is active, check your inbox for a six-digit code. It expires in 10 minutes.' : 'We’ll send a one-time code only to your sign-in email.'}
      <strong className="recovery-address">{email}</strong>
    </p>
    {sent && <>
      <label>Email code
        <input autoFocus name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} placeholder="000000" required />
      </label>
      <NewPasswords />
    </>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <button className="button auth-submit" disabled={busy}>{busy ? 'Please wait…' : sent ? 'Reset password' : 'Send code'}</button>
    <div className="password-actions">
      <button type="button" className="password-link" disabled={busy} onClick={() => onBack(false)}>Back to sign in</button>
      {sent && <button type="button" className="password-link" disabled={busy || seconds > 0} onClick={send}>
        {seconds ? `Resend in ${seconds}s` : 'Resend code'}
      </button>}
    </div>
  </form>;
}

export function ProfilePassword() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setSaved(false);
    setError('');
    try {
      const fields = readPasswords(form);
      const current = localStorage.getItem('local-listing-token');
      const result = await apiRequest('/auth/change-password', { method: 'POST', body: JSON.stringify(fields) });
      if (current !== localStorage.getItem('local-listing-token')) return;
      localStorage.setItem('local-listing-token', result.token);
      window.dispatchEvent(new Event('session-renewed'));
      form.reset();
      setSaved(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return <form className="profile-edit-form profile-password" onSubmit={submit} onInput={() => setSaved(false)}>
    <div><h3>Change password</h3><small>Other sessions will be signed out.</small></div>
    <NewPasswords />
    <button className="button button-small" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</button>
    {error && <p className="form-error" role="alert">{error}</p>}
    {saved && <p className="form-success" role="status">Password updated. You’re still signed in here.</p>}
  </form>;
}
