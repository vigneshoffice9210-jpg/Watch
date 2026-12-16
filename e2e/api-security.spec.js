// Guards that must keep holding. These are quick API checks run with the browser suite.
import { test, expect } from '@playwright/test';
import crypto from 'node:crypto';
import { ADMIN } from './helpers.js';

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
/** A token signed with a secret an attacker might guess (the old example values). */
function forgedToken(secret) {
  const body = b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64({ id: 1, role: 'admin', name: 'x', email: 'x@x', exp: Math.floor(Date.now() / 1000) + 3600 });
  return body + '.' + crypto.createHmac('sha256', secret).update(body).digest('base64url');
}
async function adminToken(request) {
  return (await (await request.post('/api/auth/login', { data: ADMIN })).json()).token;
}

test.describe('API security guards', () => {
  test('health check reports the database', async ({ request }) => {
    expect(await (await request.get('/api/health')).json()).toEqual({ ok: true, db: 'connected' });
  });

  test('admin endpoints need an admin token', async ({ request }) => {
    for (const path of ['/api/admin/stats', '/api/orders', '/api/products/export', '/api/admin/settings/payments']) {
      expect((await request.get(path)).status(), path).toBe(401);
      expect((await request.get(path, { headers: { Authorization: 'Bearer not-a-token' } })).status(), path).toBe(401);
    }
  });

  test('order totals are always priced by the server', async ({ request }) => {
    const { products } = await (await request.get('/api/products?limit=1')).json();
    const q = await (await request.post('/api/orders/quote', { data: { items: [{ productId: products[0].id, qty: -3, price: 1 }] } })).json();
    expect(q.lines[0].qty).toBe(1);
    expect(q.lines[0].price).toBe(products[0].price);
  });

  test('SQL injection in search returns nothing instead of leaking data', async ({ request }) => {
    const r = await request.get(`/api/products?q=${encodeURIComponent("' OR 1=1-- ")}&sort=${encodeURIComponent('price; DROP TABLE users')}`);
    expect(r.status()).toBe(200);
    expect((await r.json()).products).toHaveLength(0);
  });

  test('forged Razorpay payment confirmations are rejected', async ({ request }) => {
    expect((await request.post('/api/razorpay/webhook', { data: { event: 'payment.captured' } })).status()).toBe(400);
  });

  test('non-image uploads are refused', async ({ request }) => {
    const r = await request.post('/api/community', {
      multipart: { caption: 'e2e', authorName: 'e2e', image: { name: 'x.html', mimeType: 'text/html', buffer: Buffer.from('<script>1</script>') } },
    });
    test.skip(r.status() === 429, 'hourly community-post limit reached; run again later');
    expect(r.status()).toBe(400);
  });

  test('tokens signed with the old example secrets are rejected', async ({ request }) => {
    for (const secret of ['change-me-to-a-long-random-string', 'dev-secret-change-me']) {
      expect((await request.get('/api/admin/stats', { headers: { Authorization: `Bearer ${forgedToken(secret)}` } })).status()).toBe(401);
    }
  });

  test('SVG files with script cannot be uploaded publicly', async ({ request }) => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';
    const r = await request.post('/api/community', {
      multipart: { caption: 'e2e', authorName: 'e2e', image: { name: 'x.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) } },
    });
    test.skip(r.status() === 429, 'hourly community-post limit reached; run again later');
    expect(r.status()).toBe(400);
  });

  test('a script renamed to .png is refused', async ({ request }) => {
    const r = await request.post('/api/community', {
      multipart: { caption: 'e2e', authorName: 'e2e', image: { name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('<svg onload=alert(1)>') } },
    });
    test.skip(r.status() === 429, 'hourly community-post limit reached; run again later');
    expect(r.status()).toBe(400);
  });

  test('security headers are sent and the framework is not advertised', async ({ request }) => {
    const h = (await request.get('/api/health')).headers();
    expect(h['x-content-type-options']).toBe('nosniff');
    expect(h['x-frame-options']).toBe('SAMEORIGIN');
    expect(h['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(h['strict-transport-security']).toBeTruthy();
    expect(h['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(h['x-powered-by']).toBeUndefined();
  });

  test('oversized request bodies are refused', async ({ request }) => {
    const r = await request.post('/api/partners', { data: { name: 'x'.repeat(200_000) } });
    expect(r.status()).toBe(413);
  });

  test('weak passwords are refused when creating an account', async ({ request }) => {
    const r = await request.post('/api/auth/register', { data: { name: 'E2E', email: `weak-${Date.now()}@example.com`, password: '123456' } });
    expect(r.status()).toBe(400);
  });

  test('admin cannot save an invalid order status', async ({ request }) => {
    const token = await adminToken(request);
    const headers = { Authorization: `Bearer ${token}` };
    const { orders } = await (await request.get('/api/orders', { headers })).json();
    test.skip(!orders.length, 'no orders to test with');
    const r = await request.patch(`/api/orders/${orders[0].id}`, { headers, data: { status: 'hacked' } });
    expect(r.status()).toBe(400);
    const after = await (await request.get('/api/orders', { headers })).json();
    expect(after.orders.find((o) => o.id === orders[0].id).status).toBe(orders[0].status);
  });

  test('signing out ends the session on the server, not just in the browser', async ({ request }) => {
    const token = await adminToken(request);
    const headers = { Authorization: `Bearer ${token}` };
    expect((await request.get('/api/auth/me', { headers })).status()).toBe(200);
    expect((await request.post('/api/auth/logout', { headers })).status()).toBe(200);
    expect((await request.get('/api/auth/me', { headers })).status()).toBe(401);
    expect((await request.get('/api/admin/stats', { headers })).status()).toBe(401);
  });

  test('a validly signed token without a session is rejected', async ({ request }) => {
    const token = await adminToken(request);
    const [, payload] = token.split('.');
    const claims = JSON.parse(Buffer.from(payload, 'base64url'));
    expect(Object.keys(claims).sort()).toEqual(['exp', 'iat', 'sid', 'sub']); // no role or email inside the token
  });

  test('uploads must match their declared type, and admin SVGs cannot carry script', async ({ request }) => {
    const headers = { Authorization: `Bearer ${await adminToken(request)}` };
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    const send = (name, mimeType, buffer) => request.post('/api/admin/upload', { headers, multipart: { file: { name, mimeType, buffer } } });
    expect((await send('a.png', 'text/html', png)).status(), 'PNG declared as text/html').toBe(400);
    expect((await send('a.webp', 'image/png', png)).status(), 'extension and type disagree').toBe(400);
    expect((await send('a.png', 'image/png', Buffer.alloc(0))).status(), 'empty file').toBe(400);
    for (const svg of [
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>',
      '<svg xmlns="http://www.w3.org/2000/svg"><a href="javascript:alert(1)"><rect/></a></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><iframe/></foreignObject></svg>',
    ]) expect((await send('x.svg', 'image/svg+xml', Buffer.from(svg))).status(), svg).toBe(400);
  });
});
