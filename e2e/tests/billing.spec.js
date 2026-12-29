import { expect, test } from '@playwright/test';
import { signInAndWait } from './helpers.js';

// Uses the Globex (Free) owner. Skips itself if the workspace is already on a paid plan from an earlier run.
test('upgrade from Free with a test card, then see a proration preview for the next change', async ({ page }) => {
  await signInAndWait(page, 'owner@globex.test');
  await page.goto('/billing');
  const upgrade = page.getByRole('button', { name: /Upgrade to Starter/ });
  test.skip(!(await upgrade.isVisible()), 'workspace is already on a paid plan');
  await upgrade.click();
  await expect(page).toHaveURL(/sandbox-checkout|checkout\.stripe\.com/);
  test.skip(/stripe\.com/.test(page.url()), 'Stripe test mode is on: use the Stripe-hosted page by hand');
  await page.getByRole('button', { name: /^Pay/ }).click();
  await expect(page.getByText('Payment successful')).toBeVisible();
  await expect(page.getByRole('heading', { name: /Starter/ })).toBeVisible();

  await page.getByRole('button', { name: /Upgrade to Professional/ }).click();
  const dialog = page.getByRole('dialog', { name: /Switch to Professional/ });
  await expect(dialog.getByText('Days left in this period')).toBeVisible();
  await expect(dialog.getByText(/Due today/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Confirm switch' }).click();
  await expect(page.getByText('Plan changed')).toBeVisible();
  await expect(page.getByText(/Prorated/i).first()).toBeVisible();
});
