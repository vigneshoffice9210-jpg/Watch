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
  // Sign-in sessions: every token points at one row, so it can be revoked and the role is read fresh.
  await q(`CREATE TABLE IF NOT EXISTS sessions (
    id CHAR(43) PRIMARY KEY,
    user_id INT NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_seen_at DATETIME NOT NULL,
    expires_at DATETIME NOT NULL,
    revoked_at DATETIME NULL,
    ip VARCHAR(45) NULL,
    user_agent VARCHAR(255) NULL,
    INDEX idx_sessions_user (user_id),
    INDEX idx_sessions_expires (expires_at)
  )`);
  // Who did what: sign-ins, failed sign-ins, password changes and every admin change.
  await q(`CREATE TABLE IF NOT EXISTS audit_log (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    user_id INT NULL,
    event VARCHAR(60) NOT NULL,
    detail VARCHAR(500) NULL,
    ip VARCHAR(45) NULL,
    INDEX idx_audit_created (created_at),
    INDEX idx_audit_user (user_id)
  )`);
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
