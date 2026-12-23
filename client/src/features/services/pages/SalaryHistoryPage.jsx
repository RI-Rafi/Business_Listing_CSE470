import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../../../api/http.js';
import { money } from '../../payments/PaymentSummary.jsx';
import { SalaryPaymentRow } from '../components/SalaryPayments.jsx';
import { monthLabel } from '../components/WorkMonths.jsx';

export default function SalaryHistoryPage() {
  const [payments, setPayments] = useState([]);
  const [businessId, setBusinessId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setError('');
    apiRequest('/payments/salary/mine', { signal })
      .then(({ data }) => {
        if (signal.aborted) return;
        setPayments(data);
        setBusinessId(id => data.some(p => p.business_id === id) ? id : '');
      })
      .catch(err => { if (!signal.aborted) setError(err.message); })
      .finally(() => { if (!signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [revision]);

  const businesses = new Map(payments.map(p => [p.business_id, p.business]));
  const visible = businessId ? payments.filter(p => p.business_id === businessId) : payments;
  const cash = visible.reduce((sum, p) => p.status === 'paid' ? sum + Math.round(Number(p.total) * 100) : sum, 0);

  return <section className="work-page salary-inbox">
    <div className="work-actions">
      <Link className="text-link" to="/listings">← Profile</Link>
      <Link className="text-link" to="/services/history">Service history</Link>
      <button className="category-tab" disabled={loading} onClick={() => setRevision(value => value + 1)}>Refresh</button>
    </div>
    <h1>Salary history</h1>
    {loading ? <p role="status">Loading your salary history…</p>
      : error ? <p className="form-error" role="alert">{error}</p>
      : !payments.length ? <div className="work-panel">
        <h2>No salary receipts yet</h2>
        <p>When a business records your cash salary or completes a simulation, your receipt will appear here.</p>
        <Link className="button button-small" to="/services">My Services</Link>
      </div> : <div className="work-panel">
        <div className="salary-summary">
          <div>
            <h2>Cash salary recorded</h2>
            <strong>{money(cash / 100)}</strong>
            <small>Simulated payments are excluded from this total.</small>
          </div>
          {businesses.size > 1 && <label className="order-filter">Business
            <select value={businessId} onChange={event => setBusinessId(event.target.value)}>
              <option value="">All businesses</option>
              {[...businesses].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>}
        </div>
        {visible.map(p => <SalaryPaymentRow key={p.id} payment={p} person={p}
          period={monthLabel(p.work_month)} showBusiness />)}
      </div>}
  </section>;
}
