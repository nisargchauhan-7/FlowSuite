import { expect, test } from '@playwright/test';
import { latestEmail, PASSWORD, signInAndWait, totp, uniqueEmail } from './helpers.js';

test('register, confirm the email from the inbox, then turn on two-factor and sign in with a recovery code', async ({ page, request }) => {
  const email = uniqueEmail('sec');
  await page.goto('/register');
  await page.getByLabel('Your name').fill('E2E Tester');
  await page.getByLabel('Work email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: /create workspace/i }).click();
  await page.getByRole('navigation', { name: 'Main' }).waitFor();
  await expect(page.getByText(/Confirm your email address/)).toBeVisible();

  // email verification through the Mailpit inbox (skipped when Mailpit is not running)
  const mail = await latestEmail(request, email, { retries: 6 });
  if (mail) {
    const link = /https?:\/\/[^\s"<>]+verify-email\?token=[\w-]+/.exec(mail.Text || mail.HTML)?.[0];
    expect(link, 'verification link in the email').toBeTruthy();
    await page.goto(new URL(link).pathname + new URL(link).search);
    await expect(page.getByText(/email address is confirmed/i)).toBeVisible();
  }

  // turn on two-factor
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Set up' }).click();
  const dialog = page.getByRole('dialog');
  const secret = (await dialog.locator('code').textContent()).trim();
  await dialog.getByLabel('6-digit code').fill(totp(secret));
  await dialog.getByRole('button', { name: 'Turn on' }).click();
  const codes = await page.getByRole('list', { name: 'Recovery codes' }).locator('li').allTextContents();
  expect(codes.length).toBeGreaterThanOrEqual(8);
  await page.getByRole('button', { name: 'I have saved them' }).click();

  // sign out, then sign back in: password first, then a recovery code
  await page.context().clearCookies();
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: /sign in/i }).click();
  await expect(page.getByText('Two-step')).toBeVisible();
  await page.getByRole('button', { name: /recovery code instead/i }).click();
  await page.getByLabel('Recovery code').fill(codes[0].trim());
  await page.getByRole('button', { name: /verify and sign in/i }).click();
  await page.getByRole('navigation', { name: 'Main' }).waitFor();

  // the same recovery code cannot be used twice
  await page.context().clearCookies();
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: /sign in/i }).click();
  await page.getByRole('button', { name: /recovery code instead/i }).click();
  await page.getByLabel('Recovery code').fill(codes[0].trim());
  await page.getByRole('button', { name: /verify and sign in/i }).click();
  await expect(page.getByRole('alert')).toContainText(/not correct/i);
});
