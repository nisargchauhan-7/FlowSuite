# Operations: logs, errors, email and backups

## Logs
The API writes one JSON line per event in production (readable text in development). Passwords, tokens, cookies, secrets and keys are redacted automatically, and request logs contain the path only (never the query string).

```bash
docker compose logs -f api            # follow live
docker compose logs --since 30m api   # the last 30 minutes
```
Change the detail with `LOG_LEVEL` (`debug`, `info`, `warn`, `error`) in `.env`, then `docker compose up -d api`. Every response carries a `requestId` (also in the error body). Quote it when reporting a problem, then search the logs for it.

## Error tracking (optional)
Set `SENTRY_DSN` in `.env` to send server crashes and browser crashes to Sentry. Leave it blank and nothing is sent. Browser crashes are reported to `POST /api/client-errors`, which logs them and forwards them to Sentry when enabled. No emails, names or tokens are included.

## Email
- **Local development:** every email lands in the Mailpit inbox at http://localhost:8025. Nothing leaves your machine.
- **Real delivery:** put your provider's SMTP details in `.env` (`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`), then `docker compose up -d api`. With no `SMTP_HOST` the API only logs that an email would have been sent.
- Emails sent: confirm email, password reset, workspace invite, payment failed (to Owners), task assigned.
- Sending never blocks a request: a mail failure is logged and the action still succeeds.

## Backups
```bash
./scripts/backup.sh                  # writes ./backups/flowsuite-YYYYMMDD-HHMMSS.archive.gz
KEEP=30 ./scripts/backup.sh          # keep the newest 30 and delete older ones
./scripts/restore.sh backups/flowsuite-20261220-101500.archive.gz   # asks you to type "yes", REPLACES current data
docker compose restart api           # after a restore
```
- `backups/` is git-ignored. Copy the files somewhere off this machine (cloud storage, another disk). A backup next to the database is not a backup.
- **Test your restore** at least once: restore into a scratch stack (`docker compose -p scratch up -d mongo`) and check you can log in.
- To run it on a schedule on a Mac or Linux server, add to `crontab -e`: `0 2 * * * cd /path/to/flowsuite && ./scripts/backup.sh >> backups/backup.log 2>&1`

## Secrets checklist
- `.env` is never committed. `JWT_SECRET` must be a long random string (32+ characters; the API refuses to start in production otherwise). Generate one: `openssl rand -hex 32`.
- Only Stripe **test** keys (`sk_test_...`) are accepted. A live key makes the API refuse to start.
- Rotating `JWT_SECRET` signs everyone out and makes saved two-factor secrets unreadable (they are encrypted with a key derived from it), so users would need to set two-factor up again.

## Realtime updates
The browser keeps one server-sent-events connection (`/api/events`) open. It works with a single API container. If you ever run several API containers, replace the in-memory hub in `server/src/services/events.js` with Redis pub/sub (the `publish()` signature is already the seam).
