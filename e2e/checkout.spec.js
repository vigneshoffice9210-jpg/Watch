import { test, expect } from '@playwright/test';
import { buyableProduct } from './helpers.js';

test.describe('Cart and checkout', () => {
  test.beforeEach(async ({ page, request }) => {
    const p = await buyableProduct(request);
    await page.goto('/');
    await page.evaluate((id) => localStorage.setItem('everentia.cart', JSON.stringify([{ productId: id, qty: 1 }])), p.id);
  });

  test('cart shows the item and totals', async ({ page }) => {
    await page.goto('/cart');
    await expect(page.getByText('Subtotal')).toBeVisible();
    await expect(page.getByText('Total', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: /Proceed to checkout/i })).toBeVisible();
  });

  test('checkout offers the enabled payment methods', async ({ page, request }) => {
    const pay = await (await request.get('/api/settings/payments')).json();
    await page.goto('/checkout');
    if (pay.cod) await expect(page.getByRole('button', { name: /Cash on delivery/ })).toBeVisible();
    if (pay.upi.enabled) await expect(page.getByRole('button', { name: /UPI \(manual\)/ })).toBeVisible();
    if (pay.razorpay.enabled) await expect(page.getByRole('button', { name: /Pay online/ })).toBeVisible();
  });

  test('checkout will not submit with missing details', async ({ page }) => {
    let posted = false;
    await page.route('**/api/orders', (route) => { posted = true; return route.continue(); });
    await page.goto('/checkout');
    await page.getByRole('button', { name: /Place order|Pay securely/ }).click();
    await expect(page).toHaveURL(/\/checkout$/);
    expect(posted, 'browser validation stops the order').toBe(false);
  });

  test('placing a cash-on-delivery order shows the confirmation', async ({ page }) => {
    // The order request is answered by the test, so no real order or stock change is made.
    let sent;
    await page.route('**/api/orders', async (route) => {
      sent = route.request().postDataJSON();
      const order = {
        id: 1, orderNumber: 'EVR-TEST-000001', customerName: sent.customerName, email: sent.email, phone: sent.phone,
        address: { line1: sent.line1, line2: null, city: sent.city, state: sent.state, pincode: sent.pincode },
        subtotal: 2499, shipping: 0, total: 2499, paymentMethod: 'cod', paymentStatus: 'pending', status: 'placed',
        createdAt: new Date().toISOString(), items: [{ productId: sent.items[0].productId, name: 'Test watch', brand: 'Test', image: null, price: 2499, qty: 1 }],
      };
      await route.fulfill({ status: 201, json: { order, razorpay: null } });
    });
    await page.goto('/checkout');
    await page.getByLabel('Full name').fill('Playwright Tester');
    await page.getByLabel('Email').fill('playwright@example.com');
    await page.getByLabel('Phone / WhatsApp').fill('9876543210');
    await page.getByLabel('Address line 1').fill('12 Test Street');
    await page.getByLabel('City').fill('Chennai');
    await page.getByLabel('PIN code').fill('600001');
    await page.getByRole('button', { name: /Cash on delivery/ }).click();
    await page.getByRole('button', { name: /Place order/ }).click();

    await expect(page).toHaveURL(/\/order\/EVR-TEST-000001/);
    await expect(page.getByText('IS ON ITS WAY.')).toBeVisible();
    expect(sent).toMatchObject({ paymentMethod: 'cod', pincode: '600001', customerName: 'Playwright Tester' });
    expect(sent.items).toHaveLength(1);
  });
});
