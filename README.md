# FlowSuite

A multi-tenant SaaS workspace: organizations with strict data isolation, role-based access, projects and tasks, customers, subscription plans with enforced limits, Stripe test-mode billing, usage metering and an audit log. Built for the FlowSuite internship PRD.

**Stack:** React 18 + Vite + Tailwind v4 · Express 5 on Node 22 · MongoDB 7 (Mongoose) · Docker · JavaScript
**UI:** floating glass dock with light and dark themes built strictly from two palettes (light `#8DB9F0 #E9E8F8 #F5B69E`, dark `#1C1D20 #F2F4F1 #FFC020`).

## Highlights
- **Tenant isolation by construction:** any query on tenant data without an `organizationId` throws before it reaches the database. Proven by an integration test that tries to read and change another organization's data.
- **Four roles enforced on the server** (Owner, Admin, Manager, Member). Every route declares its permission, and a test fails if one does not.
- **Plans as data:** limits and feature flags live in the database. Features are checked by entitlement name (for example `ADVANCED_ANALYTICS`), never by plan name.
- **Billing:** Free, Starter (₹499), Professional (₹999). Stripe test-mode checkout, signed and idempotent webhooks, a Past Due grace period, proration previews, plus a built-in sandbox that needs no keys.
- **Account security:** hashed passwords, rotating refresh tokens with reuse detection, account lockout, email confirmation, optional two-factor sign-in with recovery codes.
- **Work features:** kanban and list views, calendar, subtasks, labels, saved filters, comments and history, CSV customer import, live updates.
- **Audit log** with filters and CSV export, in-app notifications, API keys, session management.

## Quick start (Docker)
```bash
cp .env.example .env                              # then set JWT_SECRET to a long random value
docker compose up --build -d                      # app: http://localhost:8080
docker compose --profile seed run --rm seed       # demo data
```
Local email inbox: http://localhost:8025 · API docs: http://localhost:8080/api/docs

Demo logins (password `Passw0rd!`): `owner@acme.test` (Professional), `admin@`, `manager@`, `member@acme.test`, and `owner@globex.test` (Free, a different organization).

## Run without Docker
```bash
cd server && cp .env.example .env && npm install && npm run seed:demo && npm run dev   # API on :4000
cd web && npm install && npm run dev                                                    # UI on :5173
```

## Environment variables
| Variable | Purpose | Default |
| --- | --- | --- |
| `JWT_SECRET` | Signs sessions. 32+ characters in production | dev value (dev only) |
| `MONGO_URI` | MongoDB connection | local MongoDB |
| `APP_URL` | Public web address (links in emails, allowed origin) | `http://localhost:5173` |
| `COOKIE_SECURE`, `TRUST_PROXY` | Set `true` and `1` behind HTTPS | off |
| `EXPOSE_DEV_LINKS` | Return reset and invite links in API responses | on in development only |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Stripe **test** keys only (`sk_test_`). Blank uses the sandbox | blank |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | Real email delivery. Blank logs emails only | Mailpit in Docker |
| `LOG_LEVEL`, `SENTRY_DSN` | Logging detail and optional error tracking | `info`, off |
| `SERVE_WEB_DIR` | Serve the built web app from the API (single-service deploy) | off |

Never commit `.env`.

## Tests
```bash
docker compose --profile test run --rm test       # server unit + integration tests, real MongoDB
cd server && npm run test:unit                    # unit tests only, no database
cd web && npm test && npm run lint                # web tests and lint (includes accessibility rules)
cd e2e && npm install && npx playwright install chromium && npm test   # browser tests, needs the stack running
```
Coverage threshold: 70% statements (`npm run test:coverage`). CI runs everything on every push (`.github/workflows/ci.yml`).

## Documentation
| | |
| --- | --- |
| [Architecture](docs/ARCHITECTURE.md) | multi-tenancy, entitlements, billing, deviations from the PRD |
| [PRD checklist](docs/PRD_CHECKLIST.md) | every requirement mapped to code and tests |
| [Deployment](docs/DEPLOYMENT.md) | Render + MongoDB Atlas, step by step |
| [Testing](docs/TESTING.md) · [Browser tests](e2e/README.md) | what runs where |
| [Stripe test mode](docs/STRIPE_TEST_MODE.md) | real Stripe sandbox walkthrough |
| [Operations](docs/OPERATIONS.md) | logs, email, backups, secrets |
| API reference | `/api/docs` (Swagger UI), `/api/openapi.json` |

## Project layout
```
server/src   config · models · routes (declared once, used for docs too) · services · middleware · jobs
web/src      pages · components · lib (api client, auth, realtime, csv)
e2e          Playwright browser tests
docs         guides above
```
