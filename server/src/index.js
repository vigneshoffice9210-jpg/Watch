import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { pool } from './db.js';
import { UPLOAD_DIR } from './upload.js';
import products from './routes/products.js';
import auth from './routes/auth.js';
import orders from './routes/orders.js';
import content from './routes/content.js';
import payments, { razorpayWebhook } from './routes/payments.js';
import { migrate } from './migrate.js';
import { securityHeaders, permissionsPolicy, uploadHeaders } from './security.js';
import { releaseUnpaidRazorpayOrders } from './orderOps.js';
import { pruneAuthData } from './middleware/auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.disable('x-powered-by');
// Behind a reverse proxy (Nginx, Render, etc.) set TRUST_PROXY=1 so rate limits see the real visitor IP.
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);
app.use(securityHeaders);
app.use(permissionsPolicy);

app.use(cors({ origin: (process.env.CLIENT_ORIGIN || 'http://localhost:5173').split(','), credentials: true }));
// The webhook needs the exact raw body to check Razorpay's signature, so it is mounted before express.json().
app.post('/api/razorpay/webhook', express.raw({ type: 'application/json', limit: '1mb' }), razorpayWebhook);
// Small bodies everywhere; only the admin bulk import (which checks the admin token first) accepts up to 10 MB.
const json = express.json({ limit: '100kb' });
app.use((req, res, next) => (req.path === '/api/products/import' ? next() : json(req, res, next)));
app.use('/uploads', uploadHeaders, express.static(UPLOAD_DIR, { maxAge: '7d' }));

app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true, db: 'connected' });
  } catch (e) {
    res.status(503).json({ ok: false, db: 'unavailable', error: e.code || e.message });
  }
});

app.use('/api/products', products);
app.use('/api/auth', auth);
app.use('/api/orders', orders);
app.use('/api', payments);
app.use('/api', content);

app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

// In production, serve the built React app from ../client/dist
const dist = path.join(__dirname, '..', '..', 'client', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
} else {
  // Development: the site runs on Vite (port 5173). Send browsers there instead of showing "Cannot GET /".
  const site = (process.env.CLIENT_ORIGIN || 'http://localhost:5173').split(',')[0];
  app.get('/', (_req, res) => res.redirect(site));
}

// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  if (err.code === 'ECONNREFUSED' || err.code === 'ER_ACCESS_DENIED_ERROR' || err.code === 'ER_BAD_DB_ERROR') {
    console.error('Database error:', err.code);
    return res.status(503).json({ error: 'The store database is unavailable. Check your MySQL settings in server/.env.' });
  }
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'That request is too large.' });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'The request body is not valid JSON.' });
  if (err.name === 'MulterError' || /image files/.test(err.message)) return res.status(400).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
});

try {
  await migrate();
} catch (e) {
  console.error('Database migration skipped:', e.code || e.message);
}

// Every 5 minutes, release stock held by online orders that were never paid.
const sweep = () => {
  releaseUnpaidRazorpayOrders().catch((e) => console.error('Unpaid-order cleanup failed:', e.code || e.message));
  pruneAuthData().catch((e) => console.error('Session cleanup failed:', e.code || e.message));
};
setInterval(sweep, 5 * 60 * 1000).unref();
setTimeout(sweep, 10 * 1000).unref();

const port = Number(process.env.PORT || 5000);
app.listen(port, () => console.log(`EVERENTIA API listening on http://localhost:${port}`));
