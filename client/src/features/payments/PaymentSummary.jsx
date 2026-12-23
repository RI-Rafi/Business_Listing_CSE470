import './payments.css';

export function money(amount) {
  return '৳' + Number(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function methodLabel(payment) {
  if (payment.custom_demo) return payment.demo_channel + ' · Demo amount';
  if (payment.method === 'cash') return 'Cash salary';
  if (payment.method === 'demo') return payment.demo_channel + ' · Local demo';
  if (payment.method === 'sslcommerz') return 'SSLCommerz · Sandbox';
  return payment.fulfillment === 'pickup' ? 'Cash on pickup' : 'Cash on delivery';
}

export function orderLabel(payment) {
  if (payment.order_status === 'delivered') return payment.fulfillment === 'pickup' ? 'Picked up' : 'Delivered';
  if (payment.order_status === 'pending') return payment.status === 'paid' ? 'Stock review' : 'Awaiting payment';
  return payment.order_status === 'cancelled' ? 'Cancelled' : 'Confirmed';
}

export function PaymentStatus({ payment }) {
  const due = payment.method === 'cod' && payment.status === 'pending';
  return <span className={`payment-status is-${payment.status}`}>{due ? 'Cash due' : payment.status}</span>;
}

export default function PaymentSummary({ payment }) {
  const rate = payment.rate?.toLocaleString('en-US', { style: 'percent', maximumFractionDigits: 2 });
  return (
    <div className="payment-summary">
      <div className="summary-items">
        {payment.items.map(item => (
          <div className="payment-line" key={item.product_id}>
            <strong>{item.product_name}</strong>
            <span>{item.quantity} × {money(item.unit_price)}</span>
          </div>
        ))}
      </div>
      <div className="payment-line"><span>Subtotal</span><span>{money(payment.subtotal)}</span></div>
      <div className="payment-line">
        <span>Service charge{rate && ` (${rate})`}</span>
        <span>{money(payment.service_charge)}</span>
      </div>
      <div className="payment-line">
        <span>{payment.fulfillment === 'pickup' ? 'Shop pickup' : 'Delivery fee'}</span>
        <span>{money(payment.delivery_fee)}</span>
      </div>
      <div className="payment-line payment-total"><strong>Total (BDT)</strong><strong>{money(payment.total)}</strong></div>
    </div>
  );
}
