import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useCart } from './Cart.jsx';
import { money } from './PaymentSummary.jsx';

export default function CartPage() {
  const { items, setQuantity, remove } = useCart();
  const [emptyInput, setEmptyInput] = useState(null);
  const shops = [...new Set(items.map(item => item.businessId))];

  return <section className="payment-page">
    <div className="payment-actions">
      <h1>Your cart</h1>
      <Link className="text-link" to="/businesses">Continue shopping →</Link>
    </div>
    {!shops.length && <div className="payment-panel">
      <h2>Your cart is empty</h2>
      <p>Add products from a shop to get started.</p>
      <Link className="button button-small" to="/businesses">Browse businesses</Link>
    </div>}
    {shops.length > 1 && <p>Check out each shop separately. The other items stay in your cart.</p>}
    {shops.map(id => {
      const lines = items.filter(item => item.businessId === id);
      const subtotal = lines.reduce((sum, item) => sum + Math.round(item.price * 100) * item.quantity, 0);
      return <article key={id} className="payment-panel cart-shop">
        <div className="payment-actions">
          <h2>{lines[0].businessName}</h2>
          <Link className="text-link" to={`/businesses/${id}`}>Add more items</Link>
        </div>
        {lines.map(({ productId, name, price, quantity, stock, unit }) => (
          <div key={productId} className="cart-line">
            <div><strong>{name}</strong><small>{money(price)} · {unit || 'Per item'}</small></div>
            <div className="cart-stepper">
              <button aria-label={`Decrease ${name}`} disabled={quantity <= 1} onClick={() => setQuantity(productId, quantity - 1)}>−</button>
              <input type="number" min="1" max={stock} value={emptyInput === productId ? '' : quantity}
                aria-label={`Quantity for ${name}`} onBlur={() => setEmptyInput(null)}
                onChange={event => {
                  setEmptyInput(event.target.value === '' ? productId : null);
                  const next = event.target.valueAsNumber;
                  if (Number.isInteger(next) && next >= 1 && next <= stock) setQuantity(productId, next);
                }} />
              <button aria-label={`Increase ${name}`} disabled={quantity >= stock} onClick={() => setQuantity(productId, quantity + 1)}>+</button>
            </div>
            <strong>{money(price * quantity)}</strong>
            <button className="remove-action" onClick={() => remove(productId)} aria-label={`Remove ${name}`}>Remove</button>
          </div>
        ))}
        <div className="payment-actions">
          <div><strong>Subtotal · {money(subtotal / 100)}</strong>
            <small>Review current prices, delivery and service charge at checkout.</small>
          </div>
          <Link className="button" to={`/cart/${id}/checkout`}>Checkout →</Link>
        </div>
      </article>;
    })}
  </section>;
}
