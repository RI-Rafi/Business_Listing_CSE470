import { useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../../../api/http.js';
import { ForgotPassword } from '../PasswordForms.jsx';

export default function AuthPage({ onAuthenticated, register = false }) {
  const [form, setForm] = useState({ fullName: '', email: '', password: '', phone: '', avatarUrl: '' });
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [ticket, setTicket] = useState('');
  const [recovering, setRecovering] = useState(false);
  const [notice, setNotice] = useState('');

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setNotice('');
    setTicket('');
    setSubmitting(true);
    try {
      const result = await apiRequest(`/auth/${register ? 'register' : 'login'}`, {
        method: 'POST',
        body: JSON.stringify(form),
      });
      localStorage.setItem('local-listing-token', result.token);
      onAuthenticated(result.user);
    } catch (requestError) {
      setError(requestError.message);
      if (!register && requestError.recoveryTicket) setTicket(requestError.recoveryTicket);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="auth-wrap">
      <div className="auth-intro">
        <p className="eyebrow">Your neighborhood, on the map</p>
        <h1>{register ? 'Bring your business to your community.' : 'Welcome back to Local Listing.'}</h1>
        <p>Sign in to manage your shop and share products with nearby customers.</p>
      </div>
      {recovering ? <ForgotPassword email={form.email.trim()} ticket={ticket} onBack={(changed) => {
        setRecovering(false);
        setError('');
        if (changed) {
          setNotice('Password reset. Sign in with your new password.');
          setTicket('');
        }
      }} /> : <form className="auth-card" onSubmit={handleSubmit}>
        <div>
          <p className="eyebrow">Business owner access</p>
          <h2>{register ? 'Create your account' : 'Sign in'}</h2>
        </div>
        {register && <label>Full name<input autoComplete="name" required minLength="2" maxLength="120" value={form.fullName} onChange={(event) => setForm({ ...form, fullName: event.target.value })} /></label>}
        {register && <label>Phone number<input type="tel" autoComplete="tel" maxLength="30" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} /></label>}
        {register && <label>Profile photo URL<input type="url" value={form.avatarUrl} onChange={(event) => setForm({ ...form, avatarUrl: event.target.value })} /></label>}
        {notice && <p className="form-success" role="status">{notice}</p>}
        <label>Email address<input type="email" autoComplete="email" required maxLength="255" value={form.email} disabled={submitting} onChange={(event) => {
          setTicket(''); setNotice(''); setError('');
          setForm({ ...form, email: event.target.value });
        }} /></label>
        <label>Password<input type="password" autoComplete={register ? 'new-password' : 'current-password'} minLength={register ? 8 : 1} maxLength="128" required value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} />{register && <small>Use at least 8 characters.</small>}</label>
        {!register && ticket && <button type="button" className="password-link" onClick={() => {
          setForm({ ...form, password: '' });
          setRecovering(true);
        }}>Forgot password?</button>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="button auth-submit" disabled={submitting}>{submitting ? 'Please wait…' : register ? 'Create account' : 'Sign in to your listings'}</button>
        <p className="auth-switch">{register ? 'Already have an account?' : 'New to Local Listing?'} <Link to={register ? '/login' : '/register'}>{register ? 'Sign in' : 'Create an account'}</Link></p>
      </form>}
    </section>
  );
}
