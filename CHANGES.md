# What changed in this update

**Sign-in and account security**
- Confirm-email flow (email link, banner with "Resend", status in Settings → Security)
- Two-factor sign-in (authenticator app + 8 single-use recovery codes), set up and turned off in Settings → Security
- Password reset, invites and payment-failed notices are now real emails (Mailpit locally, any SMTP provider for real)

**Tasks**
- Comments and a change history on every task (Members can comment on tasks assigned to them)
- Subtasks (checklist), labels, label filter, saved filters, month calendar (Tasks page and each project)
- Live updates: changes by teammates appear without reloading (small dot beside the workspace name)

**Customers and billing**
- Import customers from a CSV file (template download, preview, per-row error report)
- Plan changes show a proration preview first and record a credit or charge in Invoices
- Stripe test mode end to end (guide + `npm run stripe:check`), "Manage payment method" via the Stripe portal

**Quality**
- Fixed: dialogs opened from inside a card (API key, delete workspace) were clipped. All dialogs now render at page level
- Fixed: dock links had no accessible name on desktop
- Accessibility: lint rules for a11y, form errors linked to their fields, contrast check script, calendar and agenda list for phones
- Tests: new server unit tests, web unit tests, integration tests (run with Docker) and Playwright browser tests
- Operations: structured logs with secret redaction, optional Sentry, backup and restore scripts

**Not changed:** deployment, README rewrite and PRD checklist (not requested).
