import { test, expect } from '@playwright/test';
import { buyableProduct } from './helpers.js';

test.describe('Store', () => {
  test('home page shows the brand, hero and navigation', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/');
    await expect(page).toHaveTitle(/Basha Gadgets/);
    await expect(page.getByRole('link', { name: 'Basha Gadgets home' }).first()).toBeVisible();
    await expect(page.getByText('PRECISION ON YOUR WRIST.')).toBeVisible();
    await expect(page.getByRole('link', { name: /Shop the collection/i })).toBeVisible();
    for (const label of ['Collection', 'AI Try-On', 'Discover', 'By budget']) {
      await expect(page.getByRole('navigation').getByRole('link', { name: label }).first()).toBeVisible();
    }
    expect(errors, 'no JavaScript errors on the page').toEqual([]);
  });

  test('collection lists products and search filters them', async ({ page, request }) => {
    const p = await buyableProduct(request);
    await page.goto('/collection');
    await expect(page.getByText(/\d+ WATCHES/i)).toBeVisible();
    await page.getByLabel('Search watches').fill(p.name);
    await expect(page.getByRole('link', { name: p.name }).first()).toBeVisible();
    await expect(page.getByText(/^1 WATCH/i)).toBeVisible();
  });

  test('product page shows price and adds to the selection', async ({ page, request }) => {
    const p = await buyableProduct(request);
    await page.goto(`/product/${p.slug}`);
    await expect(page.getByRole('heading', { name: p.name })).toBeVisible();
    await expect(page.getByText(`₹${p.price.toLocaleString('en-IN')}`).first()).toBeVisible();
    await page.getByRole('button', { name: /Add to selection/i }).click();
    await expect(page.getByText('Added to your selection')).toBeVisible();
    await expect(page.getByRole('link', { name: /Cart with 1 items/ })).toBeVisible();
  });

  test('unknown pages show the not-found page', async ({ page }) => {
    await page.goto('/this-page-does-not-exist');
    await expect(page.getByText(/not found|lost|doesn.t exist/i).first()).toBeVisible();
  });
});
