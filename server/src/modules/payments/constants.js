export const SERVICE_CHARGE_RATE = 0.02;
export const DELIVERY_FEE = 60;

// Round the charge once per shop, in poisha, before adding the delivery fee.
export function calculateTotals(items) {
  const subtotal = items.reduce((sum, item) =>
    sum + Math.round(Number(item.unit_price) * 100) * item.quantity, 0);
  const charge = Math.round(subtotal * SERVICE_CHARGE_RATE);
  const delivery = DELIVERY_FEE * 100;
  const total = subtotal + charge + delivery;
  if (subtotal <= 0 || total > 999_999_999_999) {
    throw Object.assign(new Error('Choose a valid price and quantity.'), { status: 400 });
  }
  return {
    subtotal: (subtotal / 100).toFixed(2),
    service_charge: (charge / 100).toFixed(2),
    delivery_fee: (delivery / 100).toFixed(2),
    total: (total / 100).toFixed(2),
  };
}
