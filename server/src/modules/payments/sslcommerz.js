import { env } from '../../config/env.js';

// SSLCommerz v4, sandbox only. https://sandbox.sslcommerz.com/docs
const sandbox = 'https://sandbox.sslcommerz.com';
const credentials = {
  store_id: env.SSLCOMMERZ_STORE_ID,
  store_passwd: env.SSLCOMMERZ_STORE_PASSWORD,
};
const callbacks = env.SERVER_PUBLIC_URL.replace(/\/+$/, '') + '/api/payments';

// A local demo never creates a gateway session or a verified payment.
export function onlineMode() {
  if (env.SSLCOMMERZ_IS_SANDBOX !== 'true') return null;
  if (env.SSLCOMMERZ_STORE_ID && env.SSLCOMMERZ_STORE_PASSWORD &&
      URL.canParse(callbacks) && new URL(callbacks).protocol === 'https:') return 'sslcommerz';
  return env.NODE_ENV === 'production' ? null : 'demo';
}

export function onlineUnavailable(total) {
  const mode = onlineMode();
  if (!mode) return 'Online payments are unavailable until sandbox setup is complete.';
  if (mode === 'sslcommerz' && (Number(total) < 10 || Number(total) > 500000)) {
    return 'Online payments require a total between ৳10 and ৳500,000.';
  }
  return '';
}

async function request(url, options) {
  const response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error('SSLCommerz is unavailable.');
  return response.json();
}

async function openGateway(payment, callbackUrl, details) {
  const body = new URLSearchParams({
    ...credentials,
    tran_id: payment.gateway_tran_id, total_amount: payment.total, currency: payment.currency,
    success_url: callbackUrl + '/success', fail_url: callbackUrl + '/fail',
    cancel_url: callbackUrl + '/cancel', ipn_url: callbackUrl + '/ipn',
    ...details,
  });
  const result = await request(sandbox + '/gwprocess/v4/api.php', { method: 'POST', body });
  if (result.status !== 'SUCCESS' || new URL(result.GatewayPageURL).origin !== sandbox) {
    throw new Error('Could not start SSLCommerz checkout.');
  }
  return result.GatewayPageURL;
}

export function startPayment(payment, cart, delivery) {
  const name = payment.customer_name.slice(0, 50);
  const { address, city, postcode, phone } = delivery;
  const quantity = cart.items.reduce((sum, item) => sum + item.quantity, 0);
  return openGateway(payment, callbacks, {
    cus_name: name, cus_email: cart.email, cus_phone: phone,
    cus_add1: address.slice(0, 50), cus_add2: address.slice(50), cus_city: city,
    cus_postcode: postcode, cus_country: 'Bangladesh',
    shipping_method: 'Courier', num_of_item: quantity, emi_option: 0,
    ship_name: name, ship_add1: address.slice(0, 50), ship_add2: address.slice(50),
    ship_city: city, ship_postcode: postcode, ship_country: 'Bangladesh',
    product_name: cart.items.map(item => item.product_name).join(', ').slice(0, 255),
    product_category: cart.category.slice(0, 50),
    product_profile: 'physical-goods',
  });
}

// A sandbox checkout tests the owner's payment. It cannot disburse wages.
export function startSalaryPayment(payment, owner, billing) {
  return openGateway(payment, callbacks + '/salary', {
    cus_name: owner.full_name.slice(0, 50), cus_email: owner.email, cus_phone: billing.phone,
    cus_add1: billing.address.slice(0, 50), cus_add2: billing.address.slice(50),
    cus_city: billing.city, cus_postcode: billing.postcode, cus_country: 'Bangladesh',
    shipping_method: 'NO', num_of_item: 1, emi_option: 0,
    product_name: 'Salary simulation ' + payment.work_month,
    product_category: 'Services', product_profile: 'non-physical-goods',
  });
}

export function matchesPayment(result, payment, valId) {
  return ['VALID', 'VALIDATED'].includes(result.status)
    && result.val_id === valId
    && result.tran_id === payment.gateway_tran_id
    && result.currency === payment.currency
    && (!result.currency_type || result.currency_type === payment.currency)
    && ['string', 'number'].includes(typeof result.amount)
    && /^\d+(\.\d{1,2})?$/.test(String(result.amount))
    && Number(result.amount) === Number(payment.total)
    && Number(result.risk_level ?? 0) === 0;
}

export async function verifyPayment(payment, valId) {
  if (onlineMode() !== 'sslcommerz' || onlineUnavailable(payment.total)) return false;
  const params = new URLSearchParams({ ...credentials, val_id: valId, format: 'json' });
  const result = await request(sandbox + '/validator/api/validationserverAPI.php?' + params);
  return matchesPayment(result, payment, valId);
}
