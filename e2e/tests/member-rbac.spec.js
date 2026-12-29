import { expect, test } from '@playwright/test';
import { signInAndWait } from './helpers.js';

test('a Member sees only their area and can change status but not the title', async ({ page }) => {
  await signInAndWait(page, 'member@acme.test');
  for (const name of ['Billing', 'Audit log', 'Customers', 'Team']) await expect(page.getByRole('link', { name })).toHaveCount(0);

  await page.goto('/tasks');
  await page.locator('tbody tr').first().getByRole('button').first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Title')).toBeDisabled();
  await expect(dialog.getByLabel('Status')).toBeEnabled();
  await expect(dialog.getByText(/read-only/i)).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Update status' })).toBeVisible();
});

test('a Member who types a billing URL gets the access message, not the page', async ({ page }) => {
  await signInAndWait(page, 'member@acme.test');
  await page.goto('/billing');
  await expect(page.getByText('You do not have access to this page')).toBeVisible();
});
