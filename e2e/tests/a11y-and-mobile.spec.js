import { expect, test } from '@playwright/test';
import { signInAndWait } from './helpers.js';

test('keyboard: skip link, focus ring and Escape closes dialogs', async ({ page }) => {
  await signInAndWait(page, 'owner@acme.test');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await page.goto('/tasks');
  await page.getByRole('button', { name: /new task/i }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('forms announce their errors to assistive tech', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: /sign in/i }).click();
  const email = page.getByLabel('Email');
  await expect(email).toHaveAttribute('aria-invalid', 'true');
  await expect(email).toHaveAttribute('aria-describedby', /err/);
});

test('phone layout: no sideways scrolling on the main pages @mobile', async ({ page }) => {
  await signInAndWait(page, 'owner@acme.test');
  for (const path of ['/', '/projects', '/tasks', '/customers', '/billing', '/settings']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `${path} should not scroll horizontally`).toBeLessThanOrEqual(1);
  }
});
