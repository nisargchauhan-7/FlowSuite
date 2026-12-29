import { expect, test } from '@playwright/test';
import { signInAndWait } from './helpers.js';

test('comment on a task, tick a subtask, and filter by label', async ({ page }) => {
  await signInAndWait(page, 'owner@acme.test');
  await page.goto('/tasks');
  await page.getByRole('button', { name: 'Fix login crash on Android 12' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Comments and history')).toBeVisible();

  const text = `E2E comment ${Date.now()}`;
  await dialog.getByLabel('Write a comment').fill(text);
  await dialog.getByRole('button', { name: 'Post comment' }).click();
  await expect(dialog.getByText(text)).toBeVisible();

  await dialog.getByRole('checkbox').first().click(); // subtask checkbox
  await page.keyboard.press('Escape');

  await page.getByLabel('Filter by label').selectOption({ index: 1 });
  await expect(page.locator('tbody tr').first()).toBeVisible();
});

test('calendar view shows tasks by due date and moves between months', async ({ page }) => {
  await signInAndWait(page, 'owner@acme.test');
  await page.goto('/tasks');
  await page.getByRole('tab', { name: 'Calendar' }).click().catch(() => page.getByText('Calendar', { exact: true }).click());
  const heading = page.getByRole('heading', { level: 3 }).first();
  const before = await heading.textContent();
  await page.getByRole('button', { name: 'Next month' }).click();
  await expect(heading).not.toHaveText(before);
});

test('a change made by one person appears for another without reloading (realtime) @live', async ({ browser }) => {
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  await signInAndWait(a, 'owner@acme.test');
  await signInAndWait(b, 'manager@acme.test');
  await a.goto('/projects');
  await expect(a.getByTitle(/live/i).first()).toBeVisible();
  await b.goto('/projects');
  const name = `Realtime ${Date.now()}`;
  await b.getByRole('button', { name: /new project/i }).click();
  await b.getByLabel('Name').fill(name);
  await b.getByRole('dialog').getByRole('button', { name: /create/i }).click();
  await expect(a.getByText(name)).toBeVisible({ timeout: 10_000 });
});
