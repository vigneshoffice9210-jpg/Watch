// Shared helpers for the end-to-end tests.
import { readFileSync } from 'node:fs';

/** Admin login: E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD, or locally the ADMIN_* values in server/.env. */
function adminCredentials() {
  let env = {};
  try {
    env = Object.fromEntries(readFileSync(new URL('../server/.env', import.meta.url), 'utf8')
      .split(/\r?\n/).map((l) => l.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/)).filter(Boolean).map((m) => [m[1], m[2]]));
  } catch { /* no local server/.env, e.g. in CI */ }
  return {
    email: process.env.E2E_ADMIN_EMAIL || env.ADMIN_EMAIL || 'admin@everentia.local',
    password: process.env.E2E_ADMIN_PASSWORD || env.ADMIN_PASSWORD || '',
  };
}
export const ADMIN = adminCredentials();

/** Signs in through the API and stores the token, so tests start already logged in as admin. */
export async function loginAsAdmin(page) {
  const res = await page.request.post('/api/auth/login', { data: ADMIN });
  if (!res.ok()) throw new Error(`Admin login failed (${res.status()}). Set E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD.`);
  const { token } = await res.json();
  await page.goto('/');
  await page.evaluate((t) => localStorage.setItem('everentia.token', t), token);
  return token;
}

/** First product that can be bought, from the live catalogue. */
export async function buyableProduct(request) {
  const { products } = await (await request.get('/api/products?limit=50')).json();
  const p = products.find((x) => x.stockStatus === 'in_stock' || x.stockStatus === 'low_stock');
  if (!p) throw new Error('No product in stock to test with.');
  return p;
}
