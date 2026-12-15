// Store-wide settings kept in the `settings` table, editable from the admin panel.
// Values in the table win; .env values are the fallback for a fresh install.
import { q } from './db.js';

const DEFAULTS = () => ({
  cod_enabled: '1',
  upi_enabled: '1',
  upi_id: process.env.UPI_ID || 'bashagadgets@upi', // the store's earlier placeholder; set the real ID in Admin → Payments
  razorpay_enabled: process.env.RAZORPAY_KEY_ID ? '1' : '0',
  razorpay_key_id: process.env.RAZORPAY_KEY_ID || '',
  razorpay_key_secret: process.env.RAZORPAY_KEY_SECRET || '',
  razorpay_webhook_secret: process.env.RAZORPAY_WEBHOOK_SECRET || '',
});

export const SETTING_KEYS = Object.keys(DEFAULTS());

export async function getSettings() {
  const rows = await q('SELECT k, v FROM settings');
  const out = DEFAULTS();
  for (const r of rows) if (r.k in out && r.v !== null) out[r.k] = r.v;
  return out;
}

export async function saveSettings(values) {
  for (const [k, v] of Object.entries(values)) {
    if (!SETTING_KEYS.includes(k) || v === undefined) continue;
    await q('INSERT INTO settings (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)', [k, v == null ? null : String(v)]);
  }
}

export const isOn = (v) => v === '1' || v === 'true' || v === true;

/** Payment options as the checkout page needs them. Never includes secrets. */
export function publicPaymentSettings(s) {
  const rzpReady = isOn(s.razorpay_enabled) && !!s.razorpay_key_id && !!s.razorpay_key_secret;
  return {
    cod: isOn(s.cod_enabled),
    upi: { enabled: isOn(s.upi_enabled) && !!s.upi_id, id: s.upi_id || '' },
    razorpay: { enabled: rzpReady, keyId: rzpReady ? s.razorpay_key_id : '' },
  };
}
