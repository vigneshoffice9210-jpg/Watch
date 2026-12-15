import { Router } from 'express';
import { q, one } from '../db.js';
import { requireAdmin } from '../middleware/auth.js';
import { getSettings, isOn, publicPaymentSettings, saveSettings } from '../settings.js';
import { modeOf, ping, verifyWebhookSignature } from '../razorpay.js';
import { markRazorpayPaid } from '../orderOps.js';

const r = Router();

const hint = (secret) => (secret ? `••••${String(secret).slice(-4)}` : '');

/** Admin view of the settings. Secrets are never sent back, only whether they are set. */
function adminView(s) {
  return {
    cod: { enabled: isOn(s.cod_enabled) },
    upi: { enabled: isOn(s.upi_enabled), id: s.upi_id || '' },
    razorpay: {
      enabled: isOn(s.razorpay_enabled),
      keyId: s.razorpay_key_id || '',
      hasKeySecret: !!s.razorpay_key_secret,
      keySecretHint: hint(s.razorpay_key_secret),
      hasWebhookSecret: !!s.razorpay_webhook_secret,
      mode: modeOf(s.razorpay_key_id),
      ready: publicPaymentSettings(s).razorpay.enabled,
    },
  };
}

/** GET /api/settings/payments — which payment options checkout should show. */
r.get('/settings/payments', async (_req, res, next) => {
  try { res.json(publicPaymentSettings(await getSettings())); } catch (e) { next(e); }
});

r.get('/admin/settings/payments', requireAdmin, async (_req, res, next) => {
  try { res.json(adminView(await getSettings())); } catch (e) { next(e); }
});

r.put('/admin/settings/payments', requireAdmin, async (req, res, next) => {
  try {
    const b = req.body || {};
    const current = await getSettings();
    const next_ = {};
    if (b.cod) next_.cod_enabled = b.cod.enabled ? '1' : '0';
    if (b.upi) {
      const id = String(b.upi.id ?? current.upi_id).trim();
      if (b.upi.enabled && !/^[\w.-]{2,256}@[a-zA-Z]{2,64}$/.test(id)) return res.status(400).json({ error: 'Enter a valid UPI ID, for example yourshop@okicici.' });
      next_.upi_enabled = b.upi.enabled ? '1' : '0';
      next_.upi_id = id;
    }
    if (b.razorpay) {
      const keyId = String(b.razorpay.keyId ?? current.razorpay_key_id).trim();
      if (keyId && !/^rzp_(test|live)_[A-Za-z0-9]+$/.test(keyId)) return res.status(400).json({ error: 'The Key ID should start with rzp_test_ or rzp_live_.' });
      next_.razorpay_key_id = keyId;
      // Empty secret fields mean "keep the saved one".
      if (b.razorpay.keySecret) next_.razorpay_key_secret = String(b.razorpay.keySecret).trim();
      if (b.razorpay.webhookSecret) next_.razorpay_webhook_secret = String(b.razorpay.webhookSecret).trim();
      if (b.razorpay.clearWebhookSecret) next_.razorpay_webhook_secret = '';
      const secret = next_.razorpay_key_secret ?? current.razorpay_key_secret;
      if (b.razorpay.enabled && (!keyId || !secret)) return res.status(400).json({ error: 'Add your Razorpay Key ID and Key Secret before turning online payments on.' });
      next_.razorpay_enabled = b.razorpay.enabled ? '1' : '0';
    }
    const merged = { ...current, ...next_ };
    if (!isOn(merged.cod_enabled) && !(isOn(merged.upi_enabled) && merged.upi_id) && !publicPaymentSettings(merged).razorpay.enabled) {
      return res.status(400).json({ error: 'Keep at least one payment method on, or customers will not be able to check out.' });
    }
    await saveSettings(next_);
    res.json(adminView(await getSettings()));
  } catch (e) { next(e); }
});

/** POST /api/admin/settings/payments/test — checks keys with Razorpay. Uses the typed keys, or the saved ones. */
r.post('/admin/settings/payments/test', requireAdmin, async (req, res) => {
  const s = await getSettings();
  const keyId = String(req.body?.keyId || s.razorpay_key_id || '').trim();
  const keySecret = String(req.body?.keySecret || s.razorpay_key_secret || '').trim();
  if (!keyId || !keySecret) return res.status(400).json({ ok: false, error: 'Enter the Key ID and Key Secret first.' });
  try {
    await ping({ keyId, keySecret });
    res.json({ ok: true, mode: modeOf(keyId), message: `Connected to Razorpay (${modeOf(keyId) === 'live' ? 'live' : 'test'} mode).` });
  } catch (e) {
    res.status(e.status || 502).json({ ok: false, error: e.message });
  }
});

/** GET /api/admin/payments — online payments with totals. */
r.get('/admin/payments', requireAdmin, async (_req, res, next) => {
  try {
    const rows = await q(`SELECT id, order_number AS orderNumber, customer_name AS customerName, email, total, status, payment_status AS paymentStatus,
      razorpay_order_id AS razorpayOrderId, razorpay_payment_id AS razorpayPaymentId, refund_ref AS refundRef, created_at AS createdAt
      FROM orders WHERE payment_method = 'razorpay' ORDER BY created_at DESC LIMIT 100`);
    const [sum] = await q(`SELECT
      COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN total END), 0) AS collected,
      COALESCE(SUM(CASE WHEN payment_status = 'refunded' THEN total END), 0) AS refunded,
      SUM(payment_status = 'paid') AS paidCount,
      SUM(payment_status = 'pending' AND status <> 'cancelled') AS pendingCount
      FROM orders WHERE payment_method = 'razorpay'`);
    res.json({
      payments: rows,
      summary: { collected: Number(sum.collected), refunded: Number(sum.refunded), paidCount: Number(sum.paidCount || 0), pendingCount: Number(sum.pendingCount || 0) },
    });
  } catch (e) { next(e); }
});

/**
 * GET /api/admin/payments/report?from=YYYY-MM-DD&to=YYYY-MM-DD&method=razorpay|cod|upi&status=paid|pending|refunded
 * Dates are inclusive and use the store's local time. Returns totals, a per-method and per-day breakdown,
 * and every order in the range (for the transactions CSV).
 */
r.get('/admin/payments/report', requireAdmin, async (req, res, next) => {
  try {
    const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(new Date(`${s}T00:00:00`).getTime());
    const { from, to } = req.query;
    if (!isDate(from) || !isDate(to)) return res.status(400).json({ error: 'Choose a valid start and end date.' });
    if (from > to) return res.status(400).json({ error: 'The start date must be on or before the end date.' });
    if ((new Date(to) - new Date(from)) / 86400000 > 731) return res.status(400).json({ error: 'Reports can cover up to 2 years at a time.' });

    const where = ['created_at >= ?', 'created_at < DATE_ADD(?, INTERVAL 1 DAY)'];
    const params = [from, to];
    if (['razorpay', 'cod', 'upi'].includes(req.query.method)) { where.push('payment_method = ?'); params.push(req.query.method); }
    if (['paid', 'pending', 'refunded'].includes(req.query.status)) { where.push('payment_status = ?'); params.push(req.query.status); }
    const W = where.join(' AND ');

    // One definition of each figure, reused for totals, per method and per day.
    const figures = `COUNT(*) AS orders,
      COALESCE(SUM(CASE WHEN status <> 'cancelled' THEN total END), 0) AS gross,
      COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN total END), 0) AS paid,
      COALESCE(SUM(CASE WHEN payment_status = 'pending' AND status <> 'cancelled' THEN total END), 0) AS pending,
      COALESCE(SUM(CASE WHEN payment_status = 'refunded' THEN total END), 0) AS refunded,
      SUM(status = 'cancelled') AS cancelled`;
    const num = (o) => ({ orders: Number(o.orders || 0), gross: Number(o.gross), paid: Number(o.paid), pending: Number(o.pending), refunded: Number(o.refunded), cancelled: Number(o.cancelled || 0) });

    const [total] = await q(`SELECT ${figures} FROM orders WHERE ${W}`, params);
    const byMethod = await q(`SELECT payment_method AS method, ${figures} FROM orders WHERE ${W} GROUP BY payment_method`, params);
    const daily = await q(`SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS day, ${figures},
      COALESCE(SUM(CASE WHEN payment_status = 'paid' AND payment_method = 'razorpay' THEN total END), 0) AS paidOnline,
      COALESCE(SUM(CASE WHEN payment_status = 'paid' AND payment_method = 'cod' THEN total END), 0) AS paidCod,
      COALESCE(SUM(CASE WHEN payment_status = 'paid' AND payment_method = 'upi' THEN total END), 0) AS paidUpi
      FROM orders WHERE ${W} GROUP BY day ORDER BY day`, params);
    const orders = await q(`SELECT order_number AS orderNumber, DATE_FORMAT(created_at, '%Y-%m-%d') AS date, DATE_FORMAT(created_at, '%H:%i') AS time,
      customer_name AS customerName, email, phone, payment_method AS paymentMethod, payment_status AS paymentStatus, status,
      subtotal, shipping, total, razorpay_payment_id AS razorpayPaymentId, payment_ref AS paymentRef, refund_ref AS refundRef
      FROM orders WHERE ${W} ORDER BY created_at`, params);

    res.json({
      range: { from, to },
      summary: num(total),
      byMethod: byMethod.map((m) => ({ method: m.method, ...num(m) })),
      daily: daily.map((d) => ({ day: d.day, ...num(d), paidOnline: Number(d.paidOnline), paidCod: Number(d.paidCod), paidUpi: Number(d.paidUpi) })),
      orders: orders.map((o) => ({ ...o, subtotal: Number(o.subtotal), shipping: Number(o.shipping), total: Number(o.total) })),
    });
  } catch (e) { next(e); }
});

/**
 * POST /api/razorpay/webhook — mounted in index.js with a raw body parser, before express.json().
 * Set this URL in Razorpay Dashboard → Settings → Webhooks, with the events payment.captured and order.paid.
 */
export async function razorpayWebhook(req, res) {
  try {
    const s = await getSettings();
    const raw = req.body instanceof Buffer ? req.body : Buffer.from('');
    if (!verifyWebhookSignature(raw, req.get('x-razorpay-signature'), s.razorpay_webhook_secret)) {
      return res.status(400).json({ error: 'Invalid signature' });
    }
    const event = JSON.parse(raw.toString('utf8'));
    const payment = event.payload?.payment?.entity;
    if (['payment.captured', 'order.paid'].includes(event.event) && payment?.order_id) {
      const o = await one('SELECT id FROM orders WHERE razorpay_order_id = ?', [payment.order_id]);
      if (o) await markRazorpayPaid(o.id, payment.id);
    }
    res.json({ ok: true });
  } catch (e) {
    console.error('Razorpay webhook error:', e.message);
    res.status(500).json({ error: 'Webhook failed' });
  }
}

export default r;
