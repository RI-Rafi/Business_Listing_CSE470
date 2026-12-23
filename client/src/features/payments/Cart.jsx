import { createContext, useContext, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

const CartContext = createContext(null);
export const useCart = () => useContext(CartContext);

// The cart is a shopping list for this browser and account. The API prices it again.
export function CartProvider({ user, children }) {
  const key = user && 'listing-cart-' + user.id;
  function readCart() {
    try {
      const saved = key && JSON.parse(localStorage.getItem(key));
      return Array.isArray(saved) ? saved : [];
    } catch { return []; }
  }
  const [items, setItems] = useState(readCart);
  useEffect(() => {
    function sync(event) { if (event.key === key) setItems(readCart()); }
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [key]);

  function save(next) {
    localStorage.setItem(key, JSON.stringify(next));
    setItems(next);
  }
  function setQuantity(id, quantity) {
    save(items.map(item => item.productId === id ? { ...item, quantity } : item));
  }
  function remove(id) {
    save(items.filter(item => item.productId !== id));
  }
  function removePurchased(lines) {
    // Another tab may have added items while the buyer was at the gateway.
    const ordered = new Map(lines.map(line => [line.product_id, line.quantity]));
    const remaining = readCart().map(item => ({
      ...item, quantity: item.quantity - (ordered.get(item.productId) || 0),
    }));
    save(remaining.filter(item => item.quantity > 0));
  }
  function add(item) {
    save([...items, item]);
  }

  return <CartContext.Provider value={{ items, add, setQuantity, remove, removePurchased, user }}>
    {children}
  </CartContext.Provider>;
}

export function CartLink() {
  const { items } = useCart();
  const count = items.reduce((n, item) => n + item.quantity, 0);
  return <Link className="cart-link" to="/cart" aria-label={`Cart, ${count} ${count === 1 ? 'item' : 'items'}`}>
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
      <path d="M2 3h3l3 13h11l3-10H6" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx="9" cy="20" r="1.2" /><circle cx="18" cy="20" r="1.2" />
    </svg>
    <span>Cart</span>{count > 0 && <b>{count}</b>}
  </Link>;
}

export function AddToCart({ product, quantity, businessId, businessName }) {
  const { items, add, user } = useCart();
  if (product.stock_quantity < 1 || Number(product.price) <= 0 || product.private_preview) return null;
  const style = 'button button-small add-to-cart';
  if (!user) return <Link className={style} to="/login" state={{ from: '/businesses/' + businessId }}>Sign in to add to cart</Link>;
  const line = items.find(item => item.productId === product.id);
  if (line) return <Link className={style} to="/cart">View cart · {line.quantity} added</Link>;
  const amount = Number(quantity || 1);
  const valid = Number.isInteger(amount) && amount > 0 && amount <= product.stock_quantity;
  return <button type="button" className={style} disabled={!valid} onClick={() => add({
    businessId, businessName, productId: product.id, name: product.name, price: product.price,
    stock: product.stock_quantity, quantity: amount, unit: product.quantity_unit,
  })}>{valid ? 'Add to cart' : `Select 1–${product.stock_quantity}`}</button>;
}
