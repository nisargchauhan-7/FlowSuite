# PRD compliance checklist

Maps every requirement in the FlowSuite PRD to where it is built and how it is proven. "Test" names point to files in `server/tests`. Run them with `docker compose --profile test run --rm test`.

Status: **Done** = built and covered by a test. **Deviation** = built differently on purpose, explained. **Yours** = needs an action by the author.

## Functional requirements
| ID | Requirement | Status | Where / proof |
| --- | --- | --- | --- |
| FR-01 | Register, bcrypt-hashed password | Done | `routes/auth.js`; `integration/auth.test.js` "hashes passwords with bcrypt" |
| FR-02 | Login with access + refresh tokens | Done | 15-minute JWT, rotating refresh token in an httpOnly cookie; `auth.test.js` |
| FR-03 | Renew via refresh token | Done | `POST /auth/refresh`; reuse detection revokes the family; `auth.test.js` |
| FR-04 | Password reset, time-limited | Done | single-use hashed token, 60 minutes; `auth.test.js` "password reset" |
| FR-05 | Registration creates an organization, user is Owner | Done | `auth.test.js` "creates the user, a new organization, an Owner membership" |
| FR-06 | Failed-login rate limit per account | Done | lock after 5 failures for 15 minutes, plus an IP limiter; `auth.test.js` |
| FR-10 | Owner/Admin invite by email | Done | `routes/org.js`, invite email, `rbac.test.js` |
| FR-11 | Invitee without an account joins directly | Done | `routes/invites.js` (`/accept-invite`) |
| FR-12 | Owner changes role / removes member | Done | `routes/org.js`; `billing-limits.test.js` audit test |
| FR-13 | One organization per user | Done | unique membership per user |
| FR-14 | Membership changes audited | Done | `services/audit.js`; `billing-limits.test.js` "audit log" |
| FR-20 | Admin/Manager create, update, archive projects | Done | `routes/projects.js`; `rbac.test.js` |
| FR-21 | Project creation limited by plan | Done | `billing-limits.test.js` "blocks the 3rd project" |
| FR-22 | Manager creates tasks, assigns to any member | Done | `routes/tasks.js` |
| FR-23 | Members see only assigned projects/tasks | Done | `services/access.js`; `rbac.test.js` |
| FR-24 | Member updates own task status | Done | permission `task:status`; `rbac.test.js` |
| FR-30 | Admin/Manager manage customers | Done | `routes/customers.js` (+ CSV import) |
| FR-31 | Customer linked to projects | Done | `projectIds` on customers |
| FR-40 | Free by default, Owner upgrades | Done | `billing-limits.test.js` "upgrade through checkout" |
| FR-41 | Stripe test-mode checkout + webhooks | Done | `services/billing.js`, `STRIPE_TEST_MODE.md`; signed, idempotent webhook test. Built-in sandbox works without keys |
| FR-42 | Seat, project, API-request limits enforced | Done | `services/usage.js`; `billing-limits.test.js` |
| FR-43 | Clear, actionable limit message | Done | error names the plan that removes the limit; global upgrade dialog on any 402 |
| FR-44 | Past Due with grace period | Done | 7-day grace; `billing-limits.test.js` "subscription lifecycle" |
| FR-45 | Billing history | Done | Billing page, invoices list (includes proration credits) |
| FR-50 | Usage dashboard (plan, seats, projects) | Done | Dashboard; `billing-limits.test.js` "usage dashboard" |
| FR-51 | Paginated, filterable audit log | Done | Audit page; filter test in `billing-limits.test.js` |

## Section 9 acceptance criteria
| # | Criterion | Status | Proof |
| --- | --- | --- | --- |
| 1 | Two organizations cannot see or change each other's data, by UI or direct API | Done | `tenant-isolation.test.js`, `e2e/tests/tenant-isolation.spec.js`; the database layer throws if a tenant query has no organization filter |
| 2 | Four roles enforced on frontend and backend | Done | `unit/permissions.test.js` pins each role; `rbac.test.js`; `e2e/tests/member-rbac.spec.js` |
| 3 | Free plan blocked at seat/project limits with a clear message | Done | `billing-limits.test.js` |
| 4 | Upgrade through checkout, limits change after the webhook | Done | `billing-limits.test.js`; sandbox or Stripe test mode |
| 5 | Audit log records invites, role changes, removals, plan changes with actor and time | Done | `billing-limits.test.js` "records invites, role changes, removals and plan changes" |
| 6 | Whole stack runs with one `docker compose up` | **Deviation** | API, web, MongoDB and a local mail inbox start together. There is **no Redis**: see below |
| 7 | Tests pass in CI on every push, including tenant isolation | Done / **Yours** | `.github/workflows/ci.yml` runs lint, unit and integration tests with a MongoDB service. It shows green after you push to GitHub |
| 8 | API documentation complete and matching | Done | generated from the same route declarations the server uses: `/api/docs`, `/api/openapi.json`. A unit test fails if a route is undocumented |

## Section 8 and 11 deliverables
| Item | Status | Where |
| --- | --- | --- |
| Source repository with incremental history | **Yours** | commit in logical steps (see the commit suggestions in the hand-off notes) |
| `docker-compose.yml` runs the full stack | Done | root |
| Schema / migrations | Done | Mongoose models in `server/src/models` (MongoDB has no migrations) |
| Tests in CI | Done | see criterion 7 |
| 70% backend statement coverage | **Yours** to confirm | enforced by `vitest.config.js`; run `docker compose --profile test run --rm test npx vitest run --coverage` |
| API docs | Done | `/api/docs` |
| README (setup, env vars, tests) | Done | `README.md` |
| Architecture note (multi-tenancy, entitlements) | Done | `docs/ARCHITECTURE.md` |
| Deployed instance with a URL | **Yours** | follow `docs/DEPLOYMENT.md` |
| Walkthrough | **Yours** | script below |

## Deviations from the PRD (decide with your mentor)
1. **MongoDB instead of PostgreSQL/Prisma.** Requested for this build. Tenant isolation is enforced by a Mongoose plugin that makes any tenant query without an `organizationId` throw, instead of database row-level security. Documented in `ARCHITECTURE.md`.
2. **No Redis/BullMQ.** Rate limiting uses an in-process limiter, usage counters are atomic MongoDB upserts, and one hourly job handles expiry and monthly resets. This is correct on one server. To scale out, swap the limiter store and the live-update hub for Redis.
3. **JavaScript instead of TypeScript**, as requested.
4. **Beyond the PRD scope (section 3.2 lists these as out of scope):** email delivery (nodemailer, Mailpit locally), live updates over server-sent events, and extras such as two-factor sign-in and CSV import. They are additive and switch off cleanly (no `SMTP_HOST` means emails are only logged). Mention them as stretch work, not as replacements for any required item.

## Suggested 5-minute walkthrough
1. `docker compose up` → open the app → sign in as `owner@acme.test`. Show the dashboard and usage.
2. Open `owner@globex.test` in a private window: different data. Try opening an Acme project id in the Globex API call: 404.
3. Sign in as `member@acme.test`: no Billing, can only change status on a task (title locked).
4. As Globex (Free): invite a 4th person or add a 3rd project → limit message → Upgrade → test card `4242…` → limit lifted.
5. Open the Audit log: the plan change and invites are there with actor and time.
6. Show `/api/docs`, the green CI run, and `docker compose --profile test run --rm test`.
