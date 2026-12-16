import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { loginAsAdmin } from './helpers.js';

test.describe('Admin panel', () => {
  test.beforeEach(async ({ page }) => { await loginAsAdmin(page); });

  test('dashboard shows KPIs, chart and sidebar', async ({ page }) => {
    await page.goto('/admin');
    for (const k of ['Total revenue', 'Orders to fulfil', 'Awaiting payment', 'Stock alerts']) {
      await expect(page.getByText(k, { exact: true }).first()).toBeVisible();
    }
    await expect(page.getByText('Revenue · last 14 days')).toBeVisible();
    const nav = page.getByRole('complementary');
    for (const item of ['Dashboard', 'Orders', 'Payments', 'Products', 'Customers']) {
      await expect(nav.getByRole('link', { name: new RegExp(item) })).toBeVisible();
    }
  });

  test('sidebar navigation opens each page', async ({ page }) => {
    await page.goto('/admin');
    const nav = page.getByRole('complementary');
    for (const [link, heading] of [['Orders', 'Orders'], ['Products', 'Products'], ['Payments', 'Payments'], ['Customers', 'Customers']]) {
      await nav.getByRole('link', { name: new RegExp(`^${link}`) }).click();
      await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    }
  });

  test('products export downloads a CSV with the expected columns', async ({ page }) => {
    await page.goto('/admin/products');
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Export CSV/ }).click()]);
    expect(download.suggestedFilename()).toMatch(/^products-\d{4}-\d{2}-\d{2}\.csv$/);
    const text = (await readFile(await download.path(), 'utf8')).replace(/^﻿/, '');
    expect(text.split(/\r?\n/)[0]).toBe('slug,name,brand,type,gender,price,mrp,stock,status,description,specs,tags,image,try_on_image,gallery,featured,new,vault,visible');
  });

  test('products import previews a file without saving it', async ({ page }) => {
    await page.goto('/admin/products');
    await page.getByRole('button', { name: /Import CSV/ }).click();
    await expect(page.getByText('Drop your CSV file here, or click to choose')).toBeVisible();
    const csv = 'name,brand,price,type\r\nPreview Only Watch,E2E,1999,sport\r\nBad Row,E2E,abc,rocket\r\n';
    await page.locator('input[type=file][accept=".csv,text/csv"]').setInputFiles({ name: 'preview.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await expect(page.getByText('Will be added')).toBeVisible();
    await expect(page.getByText(/Skipped:.*"price" must be a number/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Import 1 product' })).toBeEnabled();
    await page.getByRole('button', { name: 'Cancel' }).click(); // nothing imported
  });

  test('orders page filters by status', async ({ page }) => {
    await page.goto('/admin/orders');
    await page.getByRole('button', { name: 'Delivered', exact: true }).click();
    await expect(page).toHaveURL(/status=delivered/);
    await page.getByRole('button', { name: 'All', exact: true }).click();
    await expect(page).not.toHaveURL(/status=/);
  });

  test('payments page shows Razorpay setup and downloads a date-range report', async ({ page }) => {
    await page.goto('/admin/payments');
    await expect(page.getByText('Razorpay — online payments')).toBeVisible();
    await expect(page.getByRole('switch').first()).toBeVisible();
    await page.getByLabel('From date').fill('2026-12-01');
    await page.getByLabel('To date').fill('2026-12-07');
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Download daily summary/ }).click()]);
    expect(download.suggestedFilename()).toBe('payments-daily-summary_2026-12-01_to_2026-12-07.csv');
    const lines = (await readFile(await download.path(), 'utf8')).trim().split(/\r?\n/);
    expect(lines[0]).toContain('Date,Orders,Gross sales,Received');
    expect(lines.filter((l) => /^2026-12-0\d,/.test(l))).toHaveLength(7); // one row per day
    expect(lines.at(-1)).toMatch(/^TOTAL,/);
  });

  test('payment settings refuse an invalid Razorpay key', async ({ page }) => {
    await page.goto('/admin/payments');
    await page.getByLabel('Key ID').fill('not-a-key');
    await page.getByRole('button', { name: /Save changes/ }).click();
    await expect(page.getByText('The Key ID should start with rzp_test_ or rzp_live_.')).toBeVisible();
  });

  test('security log lists admin sign-ins and changes', async ({ page }) => {
    await page.goto('/admin/security');
    await expect(page.getByRole('heading', { level: 1, name: 'Security log' })).toBeVisible();
    await expect(page.getByText('Admin signed in').first()).toBeVisible();
    await page.getByRole('button', { name: 'Failed sign-ins' }).click();
    await expect(page.getByRole('button', { name: 'Failed sign-ins' })).toHaveAttribute('aria-pressed', 'true');
  });
});
