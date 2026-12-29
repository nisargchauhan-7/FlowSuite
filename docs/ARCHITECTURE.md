# Architecture note

## Multi-tenancy
Every tenant collection carries a required, immutable `organizationId` added by `tenantPlugin`. Any query or aggregate on those models that lacks `organizationId` in its filter throws `TenantGuardError` before reaching MongoDB, so a forgotten filter fails loudly instead of leaking data. The only bypass (`skipTenantGuard`) is confined to `services/tenantResolver.js`; a unit test pins the allow-list of files. The org is resolved from the user's membership on every request, never from client input. One user belongs to one organization (unique `userId` on memberships).

## Routes as the single source of truth
`lib/routes.js` lets each route be declared once with its auth mode, permission, entitlement, metering and zod schemas. The middleware chain is authenticate, permission, entitlement, API-usage meter, validate. The OpenAPI document is generated from the same declarations, so docs cannot drift from behaviour.

## RBAC
`config/permissions.js` maps permission to roles (Owner, Admin, Manager, Member). Roles are re-read from the database on each request, so a demotion takes effect immediately. Members only see projects they belong to and tasks assigned to them; this is enforced in query scope (`services/access.js`), not in the UI.

## Plans and entitlements
Plans live in the `plans` collection (seeded from `config/plans.js`); limits are data, not code. Code checks entitlement names (`ADVANCED_ANALYTICS`, `API_ACCESS`, `AUDIT_EXPORT`), never plan names. `computeEffective` is a pure function from subscription to effective plan: TRIALING, ACTIVE, PAST_DUE (7-day grace), CANCELLED (until period end), EXPIRED (falls back to Free). Expiry is applied lazily on read plus an hourly maintenance job. `null` means unlimited. Limit failures return 402 (`PLAN_LIMIT_REACHED`, `FEATURE_LOCKED`); the API request cap returns 429.

## Usage metering
Each metered request does one conditional atomic `$inc` on `{org, YYYY-MM}` that cannot overshoot the limit. Billing, usage, notifications and auth routes are exempt (`meter:false`) so an org at its cap can still see why and upgrade. An 80% warning notification fires once per month. Every call counts, including the UI's own, so the client uses a 30 s stale time and does not refetch on focus.

## Auth
15-minute access JWT; opaque refresh tokens stored hashed, rotated on use, grouped in families with reuse detection and a 10 s race window; httpOnly cookie scoped to `/api/auth`. bcrypt, 5-failure lockout for 15 minutes, login rate limiting.

## Billing
Both providers feed one idempotent handler, `processBillingEvent`, keyed by a unique `BillingEvent` id, so replayed webhooks are harmless. The Stripe webhook verifies the signature against the raw body.

## Deviations from the PRD
* **MongoDB instead of PostgreSQL**, as requested. Tenant isolation is enforced by the plugin above rather than row-level security.
* **No Redis/BullMQ.** Counters are atomic Mongo upserts, the plan catalogue is cached in process, and one hourly job handles expiry.
* **API metering counts requests, not billable events,** and the UI's own calls count.

## Optional features outside PRD scope
The PRD lists email delivery and real-time features as out of scope. They were added as optional extras and are isolated: email goes through `services/mailer.js` (no `SMTP_HOST` means messages are only logged, and the in-app notification list remains the primary channel), and live updates use one server-sent-events hub in `services/events.js` that the UI falls back from by simply not receiving pushes (the app still works by refetching). Two-factor sign-in, comments, subtasks and CSV import are additive and do not change any required behaviour.

## Single-service deployment
`Dockerfile.deploy` builds the web app and the API into one container; when `SERVE_WEB_DIR` is set, Express serves the built files and falls back to `index.html` for client-side routes. The Content-Security-Policy stays strict: the only inline script (theme before first paint) is allowed by its hash. See `docs/DEPLOYMENT.md`.

## Additions beyond the PRD
Organization API keys (hashed, read or write scope, gated by `API_ACCESS`), Workspace Pulse insights with an analytics page (Professional), audit CSV export (Starter+), in-app notifications, device/session management, command palette (Ctrl/Cmd+K), kanban board with drag and drop, past-due recovery flow, and a global upgrade dialog on any 402.

## Known limits
Email is not sent. The Stripe live-keys path is not exercised without keys. Plan changes mid-period are not prorated.
