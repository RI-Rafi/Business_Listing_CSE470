import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { apiRequest } from '../../api/http.js';
import { useCart } from './Cart.jsx';
import PaymentSummary, { money } from './PaymentSummary.jsx';

export default function CheckoutPage({ user }) {
  const { businessId } = useParams();
  const { items: cart, removePurchased } = useCart();
  const items = useMemo(() => cart.filter(item => item.businessId === businessId)
    .map(({ productId, quantity }) => ({ productId, quantity })), [cart, businessId]);
  const navigate = useNavigate();
  const [online, setOnline] = useState(false);
  const [channel, setChannel] = useState('bKash');
  const [quote, setQuote] = useState(null);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const form = useRef(null);
  const dialog = useRef(null);
  const method = online ? quote?.onlineMode : 'cod';
  const ready = quote && (!online || (method && !quote.onlineUnavailable));

  useEffect(() => {
    if (!items.length) return;
    const controller = new AbortController();
    setError('');
    setQuote(null);
    apiRequest('/payments/quote', {
      method: 'POST', body: JSON.stringify({ items }), signal: controller.signal,
    }).then(data => {
      if (!controller.signal.aborted) setQuote(data);
    }).catch(err => { if (!controller.signal.aborted) setError(err.message); });
    return () => controller.abort();
  }, [items]);

  async function placeOrder(outcome) {
    if (!ready || submitting) return;
    const delivery = Object.fromEntries(new FormData(form.current));
    const demo = method === 'demo' ? { channel, outcome } : undefined;
    setSubmitting(true);
    setError('');
    try {
      const result = await apiRequest('/payments/checkout', {
        method: 'POST',
        body: JSON.stringify({ ...delivery, items, method, demo, expectedTotal: quote.total }),
      });
      if (result.gatewayUrl) {
        sessionStorage.setItem('listing-gateway-attempt', result.id);
        window.location.assign(result.gatewayUrl);
        return;
      }
      const retry = ['failed', 'cancelled'].includes(result.status);
      if (!retry) removePurchased(quote.items);
      navigate(`/payment/${retry ? result.status : 'success'}?id=${result.id}`, { replace: true });
    } catch (err) {
      dialog.current?.close();
      setError(err.message);
      setSubmitting(false);
    }
  }

  function submit(event) {
    event.preventDefault();
    if (method === 'demo') dialog.current.showModal();
    else placeOrder();
  }

  if (!items.length) return <section className="payment-page">
    <h1>No items to check out</h1><Link className="text-link" to="/cart">Return to cart</Link>
  </section>;

  return (
    <section className="payment-page">
      <Link className="text-link" to="/cart">← Edit cart</Link>
      <h1>Checkout</h1>
      <form ref={form} className="checkout-layout" onSubmit={submit}>
        <div className="payment-panel">
          <h2>Delivery details</h2>
          <p className="payment-muted">{user.fullName} · {user.email}</p>
          <div className="delivery-fields">
            <label>Phone number
              <input required name="phone" type="tel" autoComplete="tel" defaultValue={user.phone}
                maxLength="20" pattern="[+]?[0-9](?:[ \-]?[0-9]){6,14}" placeholder="01XXXXXXXXX"
                title="Enter a phone number with 7 to 15 digits." />
            </label>
            <label>Street address
              <input required name="address" autoComplete="street-address" minLength="3" maxLength="100" placeholder="House, road and area" />
            </label>
            <div>
              <label>City<input required name="city" autoComplete="address-level2" minLength="2" maxLength="50" /></label>
              <label>Postcode<input required name="postcode" autoComplete="postal-code" inputMode="numeric" pattern="[0-9]{4}" maxLength="4" placeholder="4 digits" /></label>
            </div>
          </div>
          <fieldset className="payment-methods">
            <legend>Payment method</legend>
            <label>
              <input type="radio" name="payment" checked={!online} onChange={() => setOnline(false)} />
              <span><strong>Cash on delivery</strong>
                <small>Pay when you receive your order.</small></span>
            </label>
            <label>
              <input type="radio" name="payment" checked={online} onChange={() => setOnline(true)} />
              <span><strong>SSLCommerz · Sandbox</strong>
                <small>{quote?.onlineUnavailable || (quote?.onlineMode === 'demo'
                  ? 'Local simulation · No money will move.' : 'Test bKash, Nagad, Visa or Mastercard through SSLCommerz.')}</small>
              </span>
            </label>
          </fieldset>
          {method === 'demo' && <div className="demo-methods">
            <strong>Choose a test payment method</strong>
            <div>{['bKash', 'Nagad', 'Visa', 'Mastercard'].map(name =>
              <button type="button" key={name} aria-pressed={channel === name} onClick={() => setChannel(name)}>{name}</button>
            )}</div>
            <small>Continue to simulate a successful, failed or cancelled payment. No card number or PIN is needed.</small>
          </div>}
        </div>
        <aside className="payment-panel checkout-summary">
          <h2>Order summary</h2>
          {quote && <strong>{quote.business_name}</strong>}
          <div aria-live="polite">
            {quote ? <PaymentSummary payment={quote} /> : !error && <p>Updating total…</p>}
            {error && <p className="form-error" role="alert">{error}</p>}
          </div>
          <button className="button" disabled={!ready || submitting}>
            {submitting ? 'Processing…' : !online ? 'Place order' : method === 'demo' ? 'Continue to demo' : 'Continue to SSLCommerz'}
          </button>
          <Link to="/cart" className="text-link">Edit quantities in cart</Link>
        </aside>
      </form>
      <dialog ref={dialog} className="payment-panel demo-dialog" aria-labelledby="demo-title"
        onCancel={event => { if (submitting) event.preventDefault(); }}>
        <p className="eyebrow">Local simulation</p>
        <h2 id="demo-title">{channel} · {quote && money(quote.total)}</h2>
        <p>No money will move. A successful demo places a test order with {quote?.business_name}, reduces stock and notifies the shop.</p>
        <div className="demo-actions">
          <button className="button" disabled={submitting || !ready} onClick={() => placeOrder('simulated')}>Simulate success</button>
          <button className="category-tab" disabled={submitting || !ready} onClick={() => placeOrder('failed')}>Simulate failure</button>
          <button className="category-tab" disabled={submitting || !ready} onClick={() => placeOrder('cancelled')}>Cancel payment</button>
          <button className="nav-signout" disabled={submitting} onClick={() => dialog.current.close()}>Back to checkout</button>
        </div>
      </dialog>
    </section>
  );
}
