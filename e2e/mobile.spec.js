import { test, expect } from '@playwright/test';
import { loginAsAdmin } from './helpers.js';

test.describe('Mobile', () => {
  test('store menu drawer opens and links work', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Open menu' }).click();
    await expect(page.getByText('Mission control')).toBeVisible();
    await page.getByRole('complementary').getByRole('link', { name: 'Watch Care Hub' }).click();
    await expect(page).toHaveURL(/\/care$/);
  });

  test('page does not scroll sideways', async ({ page }) => {
    for (const path of ['/', '/collection', '/checkout']) {
      await page.goto(path);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, path).toBeLessThanOrEqual(1);
    }
  });

  test('admin sidebar opens from the menu button', async ({ page }) => {
    await loginAsAdmin(page);
    await page.goto('/admin');
    await page.getByRole('button', { name: 'Open menu' }).click();
    await page.getByRole('complementary').getByRole('link', { name: /^Payments/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Payments' })).toBeVisible();
  });
});
