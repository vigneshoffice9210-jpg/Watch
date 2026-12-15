// Order side effects shared by the orders routes, the Razorpay webhook and the cleanup job.
import { q, one, deriveStockStatus } from './db.js';
import { getSettings } from './settings.js';
import { credsFrom, orderPayments } from './razorpay.js';

/** Called when an order is cancelled: returns stock and takes back the reward points it earned. */
export async function restock(orderId) {
  const order = await one('SELECT user_id, subtotal FROM orders WHERE id = ?', [orderId]);
  if (order?.user_id) {
    await q('UPDATE users SET points = GREATEST(0, points - ?) WHERE id = ?', [Math.floor(Number(order.subtotal) / 100), order.user_id]);
  }
  const items = await q('SELECT product_id, qty FROM order_items WHERE order_id = ? AND product_id IS NOT NULL', [orderId]);
  for (const i of items) {
    const p = await one('SELECT stock, stock_status FROM products WHERE id = ?', [i.product_id]);
    if (!p || p.stock_status === 'preorder') continue;
    const s = p.stock + i.qty;
    await q('UPDATE products SET stock = ?, stock_status = ? WHERE id = ?', [s, deriveStockStatus(s, p.stock_status), i.product_id]);
  }
}

/** Mark a Razorpay order paid. Safe to call more than once (checkout callback and webhook can both arrive). */
export async function markRazorpayPaid(orderId, paymentId) {
  await q("UPDATE orders SET payment_status = 'paid', razorpay_payment_id = ?, payment_ref = ? WHERE id = ? AND payment_status = 'pending'", [paymentId, paymentId, orderId]);
}

const HOLD_MINUTES = 30;

/**
 * Razorpay orders that were never paid hold stock. After HOLD_MINUTES, ask Razorpay
 * whether a payment was captured (in case the webhook was missed); if not, cancel and restock.
 */
export async function releaseUnpaidRazorpayOrders() {
  const stale = await q(`SELECT id, razorpay_order_id FROM orders WHERE payment_method = 'razorpay' AND payment_status = 'pending'
    AND status = 'placed' AND created_at < NOW() - INTERVAL ${HOLD_MINUTES} MINUTE LIMIT 50`);
  if (!stale.length) return;
  const creds = credsFrom(await getSettings());
  for (const o of stale) {
    try {
      if (o.razorpay_order_id && creds.keyId && creds.keySecret) {
        const { items = [] } = await orderPayments(creds, o.razorpay_order_id);
        const captured = items.find((p) => p.status === 'captured');
        if (captured) { await markRazorpayPaid(o.id, captured.id); continue; }
        if (items.some((p) => p.status === 'authorized')) continue; // capture still in progress
      }
      await restock(o.id);
      await q("UPDATE orders SET status = 'cancelled', notes = CONCAT_WS(' | ', notes, 'Auto-cancelled: online payment not completed') WHERE id = ? AND status = 'placed'", [o.id]);
    } catch (e) {
      console.error(`Could not check Razorpay order for #${o.id}:`, e.message);
    }
  }
}
