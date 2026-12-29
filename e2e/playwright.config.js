import { defineConfig, devices } from '@playwright/test';

// Runs against the stack you started with `docker compose up --build` (and seeded with the demo data).
//   BASE_URL     where the app is served (default http://localhost:8080)
//   MAILPIT_URL  the local inbox used to read the verification email (default http://localhost:8025)
//   CHROME_PATH  optional: use an installed Chrome instead of Playwright's own browser
export default defineConfig({
  testDir: './tests',
  timeout: 45_000,
  expect: { timeout: 8_000 },
  fullyParallel: false, // the tests share one database, keep them in order
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: process.env.BASE_URL || 'http://localhost:8080',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    ...(process.env.CHROME_PATH ? { launchOptions: { executablePath: process.env.CHROME_PATH } } : {}),
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'phone', use: { ...devices['Pixel 7'] }, grep: /@mobile/ },
  ],
});
