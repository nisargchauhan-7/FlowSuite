import { expect, test } from '@playwright/test';
import { signInAndWait, uniqueEmail } from './helpers.js';

test('import customers from a CSV, with a duplicate reported and skipped', async ({ page }) => {
  await signInAndWait(page, 'owner@acme.test');
  await page.goto('/customers');
  await page.getByRole('button', { name: 'Import CSV' }).click();
  const email = uniqueEmail('csv');
  const csv = `name,email,company\nCSV Person,${email},CSV Co\nDuplicate Person,${email},CSV Co\n,,No name here\n`;
  await page.setInputFiles('#csv-file', { name: 'customers.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await expect(page.getByText(/3 rows found/)).toBeVisible();
  await page.getByRole('button', { name: /^Import 3 customers/ }).click();
  await expect(page.getByRole('status').filter({ hasText: 'imported' })).toContainText('1');
  await expect(page.getByText(/already exists/)).toBeVisible();
});
