import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { apiRequest } from '../../api/http.js';
import { useCart } from './Cart.jsx';
import PaymentSummary, { methodLabel, orderLabel, PaymentStatus } from './PaymentSummary.jsx';

function resultTitle(payment) {
  if (payment.order_status === 'delivered') return orderLabel(payment);
  if (payment.status === 'simulated') return 'Demo order confirmed';
  if (payment.method === 'cod') return 'Order confirmed';
  if (payment.status === 'paid') return 'Payment successful';
  if (payment.status === 'failed') return 'Payment failed';
  if (payment.status === 'cancelled') return 'Payment cancelled';
  return 'Awaiting payment verification';
}

// The browser URL is never proof of payment. Load the buyer's stored record.
export default function PaymentDetail() {
  const { removePurchased } = useCart();
  const { id: invoiceId } = useParams();
  const [params] = useSearchParams();
  const id = invoiceId || params.get('id');
  const [payment, setPayment] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    apiRequest(`/payments/${encodeURIComponent(id)}/invoice`, { signal: controller.signal })
      .then(data => {
        if (controller.signal.aborted) return;
        if (sessionStorage.getItem('listing-gateway-attempt') === data.id && data.status === 'paid') {
          sessionStorage.removeItem('listing-gateway-attempt');
          removePurchased(data.items);
        }
        setPayment(data);
      })
      .catch(err => { if (!controller.signal.aborted) setError(err.message); });
    return () => controller.abort();
  }, [id]);

  if (!id || error) return (
    <section className="payment-page">
      <h1>Payment not verified</h1>
      <p role="alert">{error || 'Check your payment history before trying again.'}</p>
      <Link to="/payments" className="text-link">View payment history</Link>
    </section>
  );
  if (!payment) return <p className="payment-page" role="status">Loading payment…</p>;

  const retry = ['failed', 'cancelled'].includes(payment.status);
  return (
    <section className="payment-page payment-detail">
      <article className="payment-panel">
        <div className="payment-actions">
          <span className="eyebrow">Local Listing</span>
          <PaymentStatus payment={payment} />
        </div>
        <h1>{invoiceId ? 'Invoice' : resultTitle(payment)}</h1>
        <h2>{payment.business_name}</h2>
        <p className="payment-muted">{new Date(payment.created_at).toLocaleString('en-GB')} · {methodLabel(payment)} · {orderLabel(payment)}</p>
        <p className="payment-reference">Order {payment.order_id}</p>
        {invoiceId && <p className="payment-reference">Transaction {payment.id}</p>}
        {payment.method === 'cod' && <p>{payment.status === 'paid' ? 'Cash payment received.' : 'Pay in cash when you receive your order.'}</p>}
        {payment.method === 'demo' && <p className="form-success">Local simulation. No money was transferred.</p>}
        {payment.status === 'paid' && payment.order_status === 'pending' &&
          <p className="form-error">Your payment was received, but stock ran out. Contact the shop about delivery.</p>}
        {retry && <p>This order was cancelled. Return to your cart to try again.</p>}
        <PaymentSummary payment={payment} />
        <p><strong>{payment.fulfillment === 'pickup' ? 'Pickup by' : 'Delivery to'} {payment.customer_name}</strong>
          <br />{payment.delivery_address || payment.business_name}<br />{payment.delivery_phone}</p>
        <div className="payment-actions payment-controls">
          {invoiceId ? <button className="button" onClick={() => window.print()}>Print invoice</button>
            : <Link className="button" to={`/payments/${payment.id}/invoice`}>View invoice</Link>}
          {retry && <Link className="text-link" to="/cart">Return to cart</Link>}
          <Link className="text-link" to="/payments">Order history</Link>
          <Link className="text-link" to={`/businesses/${payment.business_id}`}>View shop</Link>
        </div>
      </article>
    </section>
  );
}
