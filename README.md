# FlowSuite: Multi-Tenant SaaS Workspace

FlowSuite is a full-stack web application where many organizations share one platform while their data stays completely separate. Each organization manages its own team, projects, tasks and customers, and pays for a plan that limits how much it can use. It combines role-based access, subscription billing with enforced plan limits, usage tracking and a full audit log.

This is an independent internship project built from the FlowSuite PRD. It is not affiliated with any commercial product.

## Project information

| Item | Details |
| --- | --- |
| Project | FlowSuite |
| Type | Full-stack multi-tenant SaaS web application |
| Frontend | React 18, Vite 6, React Router, TanStack Query |
| Backend | Node.js 22, Express 5 |
| Database | MongoDB 7 with Mongoose |
| Real-time communication | Server-Sent Events (live task and notification updates) |
| Authentication | JWT access tokens, rotating refresh tokens, bcryptjs, optional TOTP two-factor |
| Payments | Stripe Checkout in test mode, plus a built-in sandbox checkout that needs no keys |
| Deployment | Render + MongoDB Atlas (see the Deployment section) |
| Author | Nisarg Chauhan ([nisargchauhan-7](https://github.com/nisargchauhan-7)) |

## Main features

**Accounts and security**
- Register, sign in, refresh sessions, sign out, sign out everywhere, and change password.
- Registration creates a new organization and makes the user its Owner.
- Password reset by email, email confirmation, account lockout after repeated failures.
- Optional two-factor sign-in with an authenticator app and recovery codes.
- Session list with the ability to revoke any device.

**Organizations and roles**
- Four roles enforced on the server: Owner, Admin, Manager and Member.
- Invite people by email, change roles, remove members.
- Strict data isolation: one organization can never read or change another's data.

**Projects, tasks and customers**
- Create, update, archive and restore projects.
- Tasks with status, priority, assignee and due date, shown as a kanban board, a list or a calendar.
- Subtasks (checklists), labels, saved filters, comments and a full change history.
- Customer records linked to projects, with CSV import.
- Global search across projects, tasks and customers.

**Plans and billing**
- Free, Starter and Professional plan definitions with seat, project and API-request limits.
- Stripe test-mode checkout, signed and idempotent webhooks, proration preview on plan change.
- Past Due state with a 7-day grace period, cancel and resume, invoice history.
- A clear message when a limit is reached, naming the plan that removes it, with an upgrade dialog.

**Administration and insight**
- Audit log with filters and CSV export.
- Usage dashboard (plan, seats, projects, API requests) and analytics charts.
- In-app notifications and API keys with read or write scope.

**Interface**
- Floating glass dock navigation, responsive on phones and tablets.
- Light and dark themes built strictly from two palettes. Light: `#8DB9F0`, `#E9E8F8`, `#F5B69E`. Dark: `#1C1D20`, `#F2F4F1`, `#FFC020`.

## Roles and plans

| Role | Can do |
| --- | --- |
| Owner | Everything, including billing and deleting the workspace |
| Admin | Members, projects, customers, audit log |
| Manager | Projects, tasks, customers |
| Member | See assigned work and change the status of their own tasks |

| Plan | Price | Seats | Projects | API requests / month | Extras |
| --- | --- | --- | --- | --- | --- |
| Free | ₹0 | 3 | 2 | 1,000 | |
| Starter | ₹499 | 10 | 20 | 10,000 | API access, audit export |
| Professional | ₹999 | 50 | Unlimited | 100,000 | Advanced analytics |

## Technology stack

| Layer | Technologies |
| --- | --- |
| Frontend | React 18, Vite 6, React Router, TanStack Query, react-hook-form, Recharts |
| Styling | Tailwind CSS v4 |
| API | Node.js 22, Express 5 |
| Database | MongoDB, Mongoose |
| Real-time | Server-Sent Events |
| Authentication | JSON Web Tokens, bcryptjs, TOTP |
| Validation and security | Zod, Helmet, CORS, express-rate-limit, tenant guard plugin |
| Email | Nodemailer (Mailpit for local testing) |
| Payments | Stripe API (test mode) |
| Testing | Vitest, Supertest, Playwright |
| Containerization | Docker, Docker Compose |
| CI | GitHub Actions |

## Repository structure

```
flowsuite/
├── server/
│   ├── src/
│   │   ├── config/        Environment, plan definitions
│   │   ├── db/            Database connection, tenant isolation plugin
│   │   ├── lib/           Route registry, OpenAPI generator, errors, crypto
│   │   ├── middleware/    Authentication, permissions, API metering
│   │   ├── models/        Data models
│   │   ├── routes/        REST endpoints (each declares its own permission)
│   │   ├── services/      Tokens, billing, usage, audit, email, live events
│   │   ├── jobs/          Hourly expiry and monthly reset job
│   │   └── scripts/       Demo data seeding, Stripe check
│   └── tests/             Unit and integration tests
├── web/
│   └── src/
│       ├── components/    Shell, dock, dialogs, task views, charts
│       ├── lib/           API client, auth, realtime, CSV helpers
│       └── pages/         Application pages
├── e2e/                   Playwright browser tests
├── docs/                  Architecture, deployment, testing, PRD checklist
├── scripts/               Colour-contrast check
├── .github/workflows/     Continuous integration
├── .env.example           Docker Compose environment template
├── docker-compose.yml
├── Dockerfile.deploy      Single-service production image
└── render.yaml            Render deployment blueprint
```

## Requirements

- Node.js 22 or newer
- npm
- MongoDB 7 or a MongoDB connection string
- Docker Desktop (optional, for the Docker Compose setup)

## Run with Docker Compose

This is the simplest way to start the complete application.

1. Clone or extract the repository and open a terminal in the project root.
2. Create your local environment file:

   ```bash
   cp .env.example .env
   ```

3. Generate a random secret and put it in `JWT_SECRET` in `.env`:

   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

4. Leave `STRIPE_SECRET_KEY` blank to use the built-in sandbox checkout. It does not charge a card.
5. Start the services:

   ```bash
   docker compose up --build -d
   ```

6. Load the demo data:

   ```bash
   docker compose --profile seed run --rm seed
   ```

7. Open http://localhost:8080. Emails sent by the app appear in the local inbox at http://localhost:8025. API documentation is at http://localhost:8080/api/docs.

To stop the application:

```bash
docker compose down
```

To stop it and delete the local database volume:

```bash
docker compose down -v
```

**Demo accounts** (password `Passw0rd!`). Use these for local testing only, and never in a public deployment with real data.

| Account | Role | Organization and plan |
| --- | --- | --- |
| `owner@acme.test` | Owner | Acme, Professional |
| `admin@acme.test` | Admin | Acme |
| `manager@acme.test` | Manager | Acme |
| `member@acme.test` | Member | Acme |
| `owner@globex.test` | Owner | Globex, Free (a separate organization) |

## Run locally without Docker

**1. Start MongoDB**

Start a local MongoDB server, or obtain a MongoDB connection URI.

**2. Configure the backend**

```bash
cd server
npm install
cp .env.example .env
```

Set at least these values in `server/.env`:

```
PORT=4000
MONGO_URI=mongodb://127.0.0.1:27017/flowsuite
APP_URL=http://localhost:5173
JWT_SECRET=your-long-random-secret
```

Generate a strong secret rather than using the example text above. Then load demo data and start the API:

```bash
npm run seed:demo
npm run dev
```

The API runs at http://localhost:4000.

**3. Start the frontend**

Open a second terminal:

```bash
cd web
npm install
npm run dev
```

Open http://localhost:5173.

## Environment variables

Never commit `.env` files or paste secret values into project documentation.

| Variable | Purpose |
| --- | --- |
| `PORT` | Backend port; defaults to 4000 |
| `MONGO_URI` | MongoDB connection string |
| `APP_URL` | Public frontend address, used for email links and the allowed origin |
| `JWT_SECRET` | Secret for signing sessions; 32+ characters in production, and keep it fixed once set |
| `COOKIE_SECURE` | Set `true` when served over HTTPS |
| `TRUST_PROXY` | Set `1` when running behind a reverse proxy |
| `EXPOSE_DEV_LINKS` | Return reset and invite links in API responses (development only) |
| `STRIPE_SECRET_KEY` | Optional Stripe **test** key (`sk_test_`). Live keys are refused at startup. Blank uses the sandbox |
| `STRIPE_WEBHOOK_SECRET` | Optional Stripe webhook signing secret |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | Optional real email delivery. Blank logs emails only |
| `LOG_LEVEL` | Logging detail (`debug`, `info`, `warn`, `error`) |
| `SENTRY_DSN` | Optional error tracking |
| `SERVE_WEB_DIR` | Serve the built web app from the API (single-service deployment) |

See `.env.example` and `server/.env.example` for the full templates and comments.

## Useful backend commands

Run these from the `server` directory.

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the API with auto-reload |
| `npm start` | Start the API |
| `npm test` | Run all tests (integration tests need `MONGO_TEST_URI`) |
| `npm run test:unit` | Run unit tests only, no database needed |
| `npm run test:coverage` | Run tests with the coverage report and 70% threshold |
| `npm run lint` | Check code style |
| `npm run seed:demo` | Load demo organizations, users and data |
| `npm run stripe:check` | Verify Stripe test configuration |

Run the frontend production build from `web`:

```bash
npm run build
```

## API overview

The backend exposes REST endpoints under `/api`. The full, interactive reference is generated from the route declarations and served at `/api/docs` (and `/api/openapi.json`).

| Area | Example endpoints |
| --- | --- |
| Health | `GET /api/health` |
| Authentication | `POST /api/auth/register`, `/login`, `/refresh`, `/logout`, `/forgot-password`, `/reset-password`, `/2fa/setup`, `GET /api/auth/me`, `/sessions` |
| Organization | `GET /api/org`, `/members`, `POST /invites`, `PATCH /members/:userId` |
| Projects | `GET /api/projects`, `POST /api/projects`, `PATCH /:id`, `POST /:id/archive` |
| Tasks | `GET /api/tasks`, `POST /api/tasks`, `PATCH /:id`, `/:id/comments`, `/:id/checklist/:itemId/toggle`, `/:id/activity` |
| Customers | `GET /api/customers`, `POST /api/customers`, `POST /import` |
| Billing | `GET /api/billing/plans`, `POST /checkout`, `/change-plan`, `/cancel`, `GET /invoices`, `/proration` |
| Usage and analytics | `GET /api/usage`, `GET /api/analytics` |
| Audit | `GET /api/audit`, `GET /api/audit/export` |
| API keys | `GET /api/api-keys`, `POST /api/api-keys`, `DELETE /:id` |

Live updates use Server-Sent Events at `GET /api/events`.

## Security notes

- Passwords are hashed with bcryptjs.
- Refresh tokens are opaque, hashed in the database and rotated on every use. Replaying a used token signs out the whole session. Logout and password reset revoke tokens immediately.
- Any database query on tenant data without an `organizationId` throws an error before it runs, so a forgotten filter cannot leak another organization's data.
- Every route declares the permission it needs, and a test fails if one does not.
- The API configures Helmet security headers, a strict Content Security Policy, CORS allow-lists, request rate limits and input validation.
- Stripe webhooks are signature-checked and safe to deliver twice.
- Keep all credentials in environment variables. Never commit `.env`, API keys, database credentials or payment secrets.
- Use Stripe test credentials only.

## Testing and project verification

| Check | Result |
| --- | --- |
| Server unit and integration tests | 206 tests passing across 14 files |
| Server statement coverage | Above the 70% threshold (enforced in `vitest.config.js`) |
| Frontend production build | Builds successfully |
| Browser tests (Playwright) | 8 specs: sign-up, two-factor login, tenant isolation, billing limits |
| Continuous integration | GitHub Actions runs lint, tests and a colour-contrast check on every push |

Run the tests yourself:

```bash
docker compose --profile test run --rm test      # server tests against a real MongoDB
cd web && npm test && npm run lint               # web tests and lint
cd e2e && npm install && npx playwright install chromium && npm test    # browser tests, needs the app running
```

The tests cover tenant isolation, role permissions, plan limits, the subscription lifecycle, refresh-token reuse detection, password reset and the audit log. Every PRD requirement is mapped to its code and test in [docs/PRD_CHECKLIST.md](docs/PRD_CHECKLIST.md).

### Differences from the PRD

1. MongoDB is used instead of PostgreSQL. Isolation is enforced by the tenant plugin in the data layer instead of database row-level security.
2. There is no Redis. Rate limiting runs in-process and usage counters are atomic MongoDB updates, which is correct for a single server.
3. The project uses JavaScript instead of TypeScript.
4. Email delivery, live updates, two-factor sign-in and CSV import go beyond the PRD scope. They are optional and switch off cleanly.

## Screenshots

Add screenshots of the working application in a `screenshots/` directory and link them here: login, dashboard, kanban board, billing and plans, audit log, light and dark themes.

## Deployment

The app deploys as a single service on Render with MongoDB Atlas. The step-by-step guide is in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

- Live application: https://flowsuite-a8xb.onrender.com
- Backend health endpoint: https://flowsuite-a8xb.onrender.com/api/health
- API documentation: https://flowsuite-a8xb.onrender.com/api/docs/
- Source repository: https://github.com/nisargchauhan-7/FlowSuite

For production, configure a persistent MongoDB database, a strong `JWT_SECRET`, `NODE_ENV=production`, `COOKIE_SECURE=true`, `TRUST_PROXY=1` and the exact public address in `APP_URL`. Configure Stripe and email credentials only when required. On Render's free tier the service sleeps after 15 minutes without traffic, so the first request can take about a minute.

## Documentation

| Document | Contents |
| --- | --- |
| [Architecture](docs/ARCHITECTURE.md) | Multi-tenancy, entitlements, billing, design notes |
| [PRD checklist](docs/PRD_CHECKLIST.md) | Requirements mapped to code and tests |
| [Deployment](docs/DEPLOYMENT.md) | Render and MongoDB Atlas |
| [Testing](docs/TESTING.md) and [Browser tests](e2e/README.md) | What runs where |
| [Stripe test mode](docs/STRIPE_TEST_MODE.md) | Using a real Stripe sandbox |
| [Operations](docs/OPERATIONS.md) | Logs, email, backups, secrets |

## License

No open-source license is specified. Add a license file and license name if you intend to distribute this project publicly.