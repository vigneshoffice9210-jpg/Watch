// Loads Razorpay Checkout on demand and opens it for an order created by our API.
import { BRAND } from '../config';

let loader;
function loadCheckout() {
  if (window.Razorpay) return Promise.resolve();
  loader ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { loader = null; reject(new Error('Could not load Razorpay. Check your internet connection and try again.')); };
    document.body.appendChild(s);
  });
  return loader;
}

/**
 * Opens the Razorpay payment window.
 * Resolves with { razorpay_payment_id, razorpay_order_id, razorpay_signature } on success.
 * Rejects with err.dismissed = true if the customer closes the window.
 */
export async function payWithRazorpay({ keyId, orderId, amount, currency, prefill, orderNumber }) {
  await loadCheckout();
  return new Promise((resolve, reject) => {
    const rzp = new window.Razorpay({
      key: keyId,
      order_id: orderId,
      amount,
      currency,
      name: BRAND.shortName,
      description: `Order ${orderNumber}`,
      image: `${window.location.origin}/emblem.svg`,
      prefill,
      notes: { order_number: orderNumber },
      theme: { color: '#0a1f44' },
      handler: (response) => resolve(response),
      modal: {
        ondismiss: () => {
          const e = new Error('Payment was not completed.');
          e.dismissed = true;
          reject(e);
        },
      },
    });
    rzp.on('payment.failed', (resp) => {
      // Razorpay keeps the window open so the customer can retry; we only remember the reason.
      rzp.lastError = resp?.error?.description;
    });
    rzp.open();
  });
}
