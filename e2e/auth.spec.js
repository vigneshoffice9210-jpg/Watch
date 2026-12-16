import { test, expect } from '@playwright/test';
import { ADMIN } from './helpers.js';

test.describe('Sign in', () => {
  test('wrong password shows an error', async ({ page }) => {
    await page.goto('/auth');
    await page.getByLabel('Email').fill('nobody-here@example.com'); // not the admin, so the account lock is never triggered
    await page.getByLabel('Password').fill('definitely-wrong');
    await page.locator('form').getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText('Incorrect email or password.')).toBeVisible();
  });

  test('admin can sign in through the form and reach the dashboard', async ({ page }) => {
    await page.goto('/auth?next=/admin');
    await page.getByLabel('Email').fill(ADMIN.email);
    await page.getByLabel('Password').fill(ADMIN.password);
    await page.locator('form').getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening)/ })).toBeVisible({ timeout: 20_000 }); // admin chunk loads lazily
  });

  test('admin pages send visitors to sign in', async ({ page }) => {
    await page.goto('/admin/orders');
    await expect(page).toHaveURL(/\/auth\?next=/);
  });
});
