# FlowSuite browser tests (Playwright)

These drive the real app in a real browser, against the stack you already have running.

```bash
# 1. start and seed the app (from the project root)
docker compose up --build -d
docker compose --profile seed run --rm seed

# 2. run the browser tests
cd e2e
npm install
npx playwright install chromium     # one time, downloads the test browser
npm test
npm run report                      # opens the HTML report (screenshots and traces on failure)
```

Use your own Chrome instead of downloading one: `CHROME_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" npm test`

| Spec | What it proves |
| --- | --- |
| `auth` | login, wrong password, protected pages redirect |
| `member-rbac` | a Member can change status only, and cannot reach Billing |
| `tenant-isolation` | Globex cannot list or open Acme records by guessing ids |
| `tasks` | comments, subtasks, label filter, calendar, realtime between two browsers |
| `customers-import` | CSV import with a duplicate and an invalid row reported |
| `security` | register, confirm email from Mailpit, set up 2FA, recovery code sign-in (single use) |
| `billing` | upgrade with a test card, proration preview, plan change |
| `a11y-and-mobile` | keyboard path, form error semantics, no horizontal scroll on a phone |

Notes
- The tests create data (a comment, a project, a customer, a new user). Re-seed to reset: `docker compose down -v` then `up` and `seed` again.
- `security` and `billing` expect the sandbox billing mode and Mailpit on port 8025 (both are the defaults).
- Set `BASE_URL` / `MAILPIT_URL` if you changed ports.
