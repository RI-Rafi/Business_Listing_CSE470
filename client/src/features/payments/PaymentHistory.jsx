import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { apiRequest } from '../../api/http.js';
import PaymentSummary, { methodLabel, money, orderLabel, PaymentStatus } from './PaymentSummary.jsx';

function AdminTable({ rows }) {
  return <div className="payment-table" tabIndex={0} role="region" aria-label="Transactions">
    <table>
      <thead><tr>
        <th>Date</th><th>Item & shop</th><th>Customer</th><th>Method</th>
        <th>Status</th><th>Total</th><th>Reference</th>
      </tr></thead>
      <tbody>{rows.map(row => (
        <tr key={row.id}>
          <td>{new Date(row.created_at).toLocaleDateString('en-GB')}</td>
          <td><strong>{row.product_name}</strong><small>{row.business_name}</small></td>
          <td>{row.customer_name}</td><td>{methodLabel(row)}</td>
          <td><PaymentStatus payment={row} /><small>{orderLabel(row)}</small></td>
          <td><strong>{money(row.total)}</strong></td>
          <td><small>{row.gateway_tran_id || row.order_id}</small></td>
        </tr>
      ))}</tbody>
    </table>
  </div>;
}

function OrderCard({ row, business, onComplete }) {
  const pickup = row.fulfillment === 'pickup';
  const cash = row.method === 'cod';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function complete() {
    const confirmCash = cash ? ` Confirm you received ${money(row.total)} in cash.` : '';
    if (!window.confirm(`Mark this order as ${pickup ? 'picked up' : 'delivered'}?${confirmCash}`)) return;
    setBusy(true);
    try {
      await apiRequest(`/payments/${row.id}/delivered`, { method: 'PATCH' });
      onComplete({ ...row, order_status: 'delivered', status: cash ? 'paid' : row.status });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return <article className="payment-panel order-card">
    <div className="payment-actions">
      <div>
        <h2>{row.business_name}</h2>
        <small>{new Date(row.created_at).toLocaleString('en-GB')} · Order #{row.order_id.slice(0, 8)}</small>
      </div>
      <div className="order-badges"><strong>{orderLabel(row)}</strong><PaymentStatus payment={row} /></div>
    </div>
    <p>{row.items.map(item => `${item.quantity} × ${item.product_name}`).join(' · ')}</p>
    <div className="payment-actions">
      <span>{pickup ? 'Pickup' : 'Delivery'} · {methodLabel(row)}</span>
      <strong>{money(row.total)}</strong>
    </div>
    {business && <details>
      <summary>{row.customer_name} · Order details</summary>
      <p>{row.delivery_phone} · {pickup ? 'Pickup at shop' : row.delivery_address}</p>
      <PaymentSummary payment={row} />
    </details>}
    {error && <p role="alert" className="form-error">{error}</p>}
    {business && row.order_status === 'confirmed' &&
      <button className="button button-small" disabled={busy} onClick={complete}>
        {pickup ? 'Mark picked up' : 'Mark delivered'}{cash && ' & cash received'}
      </button>}
    {!business && <div className="order-links">
      <Link className="button button-small" to={`/payments/${row.id}/invoice`}>View invoice</Link>
      <Link className="text-link" to={`/businesses/${row.business_id}`}>View shop</Link>
    </div>}
  </article>;
}

export default function PaymentHistory({ admin = false, user }) {
  const [params] = useSearchParams();
  const business = !admin && params.get('view') === 'business';
  const shopPage = business && params.has('businessId');
  const businessPath = shopPage
    ? '/payments/business?businessId=' + encodeURIComponent(params.get('businessId'))
    : '/payments/business';
  const path = admin ? '/admin/transactions' : business ? businessPath : '/payments/mine';
  const [businesses, setBusinesses] = useState([]);
  const [filterId, setFilterId] = useState('');
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    setRows(null);
    setError('');
    apiRequest(path, { signal: controller.signal })
      .then(result => {
        if (controller.signal.aborted) return;
        setBusinesses(result.businesses || []);
        setRows(result.data);
      })
      .catch(err => { if (!controller.signal.aborted) setError(err.message); });
    return () => controller.abort();
  }, [path]);

  const shown = filterId ? rows?.filter(row => row.business_id === filterId) : rows;
  const shopName = shopPage ? businesses[0]?.name : businesses.find(shop => shop.id === filterId)?.name;
  function updateOrder(order) {
    setRows(current => current.map(row => row.id === order.id ? order : row));
  }

  return (
    <section className="payment-page payment-history">
      <Link className="text-link" to="/listings">← Profile</Link>
      <div className="payment-actions">
        <h1>{admin ? 'All transactions' : shopPage ? 'Business orders' : 'Order history'}</h1>
        {!shopPage && user.role === 'admin' && <Link className="category-tab" to={admin ? '/payments' : '/admin/transactions'}>
          {admin ? 'Order history' : 'Admin transactions'}
        </Link>}
      </div>
      {shopPage && shopName && <h2 className="order-shop-name">{shopName}</h2>}
      {!admin && !shopPage && <div className="payment-actions">
        <div className="order-tabs">
          <Link aria-current={!business ? 'page' : undefined} to="/payments">Personal orders</Link>
          <Link aria-current={business ? 'page' : undefined} to="/payments?view=business">Business orders</Link>
        </div>
        {business && <label className="order-filter">Filter by business
          <select value={filterId} onChange={event => setFilterId(event.target.value)}>
            <option value="">All businesses</option>
            {businesses.map(shop => <option key={shop.id} value={shop.id}>{shop.name}</option>)}
          </select>
        </label>}
      </div>}
      {error ? <p role="alert" className="form-error">{error}</p> : !shown ? <p>Loading orders…</p> :
        !shown.length ? (
          <div className="payment-panel">
            <h2>{admin ? 'No transactions yet' : business ? 'No orders received yet' : 'No personal orders yet'}</h2>
            {business && <p>Confirmed orders for {shopName || 'your shops'} will appear here.</p>}
            {!admin && !business && <p><Link className="text-link" to="/businesses">Browse businesses →</Link></p>}
          </div>
        ) : admin ? <AdminTable rows={shown} /> :
          shown.map(row => <OrderCard key={row.id} row={row} business={business} onComplete={updateOrder} />)}
    </section>
  );
}
