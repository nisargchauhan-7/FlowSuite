# Testing

| Layer | Command | Needs |
| --- | --- | --- |
| Server unit tests (pure logic, route guards, permissions) | `cd server && npm test -- tests/unit` | Node 22 only |
| Server integration tests (real HTTP + MongoDB) | `docker compose --profile test run --rm test` | Docker |
| Web unit tests (CSV parser, SSE parser, helpers) | `cd web && npm test` | Node 22 only |
| Web lint (includes accessibility rules) | `cd web && npm run lint` | Node 22 only |
| Browser end-to-end | see `e2e/README.md` | Docker + the stack running |
| Colour contrast (both themes) | `node scripts/check-contrast.mjs` | Node only |

## One-command full run
```bash
docker compose --profile test run --rm test      # 1. server unit + integration against a throwaway database
(cd web && npm ci && npm run lint && npm test && npm run build)
docker compose up --build -d && docker compose --profile seed run --rm seed
(cd e2e && npm install && npx playwright install chromium && npm test)
```

## What the guard tests protect
- Every non-public route must declare a permission (or be on the short self-service list). Adding a route without one fails CI.
- The list of public routes is pinned, so an accidentally public route fails CI.
- The Member permission list is pinned, so granting a Member more power is always a deliberate edit to the test.
- Tenant isolation: every query on tenant data must include the organization, or the app throws before touching the database.

## Accessibility checks
- ESLint `jsx-a11y` runs with `npm run lint` and in CI.
- The browser tests check keyboard use (skip link, Escape closes dialogs), form error announcements, and no sideways scrolling on a phone.
- Manual pass worth doing before a demo: Tab through the page, use VoiceOver (Cmd+F5 on a Mac), zoom the browser to 200%, and try dark mode.
