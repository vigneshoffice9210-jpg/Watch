// Brings an existing database up to date. Safe to run on every start.
// Written without "IF NOT EXISTS" column syntax so it works on both MySQL 8 and MariaDB.
import { q } from './db.js';

async function columnType(table, column) {
  const rows = await q('SELECT COLUMN_TYPE AS t FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?', [table, column]);
  return rows[0]?.t || null;
}

async function hasIndex(table, index) {
  const rows = await q('SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ? LIMIT 1', [table, index]);
  return rows.length > 0;
}

export async function migrate() {
  await q(`CREATE TABLE IF NOT EXISTS settings (
    k VARCHAR(100) PRIMARY KEY,
    v TEXT NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  )`);

  const pm = await columnType('orders', 'payment_method');
  if (pm && !pm.includes('razorpay')) {
    await q("ALTER TABLE orders MODIFY payment_method ENUM('cod','upi','razorpay') NOT NULL DEFAULT 'cod'");
  }
  const add = [
    ['razorpay_order_id', 'VARCHAR(64) NULL AFTER payment_status'],
    ['razorpay_payment_id', 'VARCHAR(64) NULL AFTER razorpay_order_id'],
    ['refund_ref', 'VARCHAR(64) NULL AFTER razorpay_payment_id'],
  ];
  for (const [col, def] of add) {
    if (!(await columnType('orders', col))) await q(`ALTER TABLE orders ADD COLUMN ${col} ${def}`);
  }
  if (!(await hasIndex('orders', 'idx_orders_rzp_order'))) await q('CREATE INDEX idx_orders_rzp_order ON orders (razorpay_order_id)');
}
