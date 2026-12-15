// Minimal Razorpay client over the REST API (no SDK needed).
// Docs: https://razorpay.com/docs/api/
import crypto from 'node:crypto';

const BASE = 'https://api.razorpay.com/v1';

export class RazorpayError extends Error {
  constructor(message, status) { super(message); this.status = status; this.name = 'RazorpayError'; }
}

export async function rzp(creds, path, { method = 'GET', body } = {}) {
  if (!creds?.keyId || !creds?.keySecret) throw new RazorpayError('Razorpay keys are not set.', 400);
  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers: {
        Authorization: `Basic ${Buffer.from(`${creds.keyId}:${creds.keySecret}`).toString('base64')}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new RazorpayError('Could not reach Razorpay. Check the internet connection and try again.', 502);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = res.status === 401 ? 'Razorpay rejected the API keys. Check the Key ID and Key Secret.' : (data.error?.description || `Razorpay request failed (${res.status}).`);
    throw new RazorpayError(msg, res.status === 401 ? 400 : 502);
  }
  return data;
}

export const credsFrom = (s) => ({ keyId: s.razorpay_key_id, keySecret: s.razorpay_key_secret });
export const modeOf = (keyId) => (String(keyId).startsWith('rzp_live_') ? 'live' : String(keyId).startsWith('rzp_test_') ? 'test' : null);

/** Amount in rupees -> paise (Razorpay works in the smallest currency unit). */
export const toPaise = (rupees) => Math.round(Number(rupees) * 100);

export function createOrder(creds, { amount, receipt, notes }) {
  return rzp(creds, '/orders', { method: 'POST', body: { amount: toPaise(amount), currency: 'INR', receipt, notes } });
}

export function orderPayments(creds, rzpOrderId) {
  return rzp(creds, `/orders/${encodeURIComponent(rzpOrderId)}/payments`);
}

export function refundPayment(creds, paymentId, notes) {
  return rzp(creds, `/payments/${encodeURIComponent(paymentId)}/refund`, { method: 'POST', body: { notes } });
}

/** Cheap authenticated call used by "Test connection". */
export function ping(creds) {
  return rzp(creds, '/orders?count=1');
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** Checkout signature: HMAC-SHA256(order_id + "|" + payment_id, key_secret). */
export function verifyPaymentSignature({ orderId, paymentId, signature, secret }) {
  if (!orderId || !paymentId || !signature || !secret) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
  return safeEqual(expected, signature);
}

/** Webhook signature: HMAC-SHA256(raw body, webhook_secret). */
export function verifyWebhookSignature(rawBody, signature, secret) {
  if (!signature || !secret) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  return safeEqual(expected, signature);
}
