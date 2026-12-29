import { expect, test } from '@playwright/test';
import { signIn, signInAndWait } from './helpers.js';

test('owner can sign in and sees the whole workspace', async ({ page }) => {
  await signInAndWait(page, 'owner@acme.test');
  await expect(page.getByText('Acme Studio').first()).toBeVisible();
  for (const name of ['Billing', 'Audit log', 'Analytics']) await expect(page.getByRole('link', { name })).toBeVisible();
});

test('wrong password shows a clear error and stays on the form', async ({ page }) => {
  await signIn(page, 'owner@acme.test', 'not-the-password-1');
  await expect(page.getByRole('alert')).toContainText(/incorrect/i);
  await expect(page).toHaveURL(/\/login/);
});

test('signed-out visitors are sent to the login page', async ({ page }) => {
  await page.goto('/billing');
  await expect(page).toHaveURL(/\/login/);
});
