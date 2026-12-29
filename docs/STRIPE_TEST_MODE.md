# Stripe test mode, end to end

Out of the box FlowSuite uses a built-in **sandbox** that behaves like Stripe with test cards, so you can demo without any account. Follow this guide to use real **Stripe test mode** instead. No real money ever moves: only `sk_test_` keys are accepted.

## 1. Get a test key
1. Create a free Stripe account and switch the dashboard to **Test mode**.
2. Developers → API keys → copy the **Secret key** (starts with `sk_test_`).
3. Put it in `.env`: `STRIPE_SECRET_KEY=sk_test_...`

## 2. Forward webhooks to your machine
Install the Stripe CLI (`brew install stripe/stripe-cli/stripe`), then:
```bash
stripe login
stripe listen --forward-to localhost:8080/api/billing/webhook
```
It prints a signing secret that starts with `whsec_`. Add it to `.env`: `STRIPE_WEBHOOK_SECRET=whsec_...` and restart: `docker compose up -d api`. Keep `stripe listen` running while you test.

## 3. Check the setup
```bash
docker compose exec api npm run stripe:check
```
You should see `OK key accepted by Stripe` and `OK STRIPE_WEBHOOK_SECRET is set`.

## 4. Walk through the flow
1. Sign in as `owner@globex.test` (Free plan) → **Billing** → **Upgrade to Starter**. You are sent to Stripe Checkout.
2. Pay with `4242 4242 4242 4242`, any future expiry, any CVC. You return to FlowSuite and the plan shows **Starter · Active** after the webhook arrives (a second or two).
3. **Upgrade to Professional**. The confirm dialog shows the prorated charge (credit for unused Starter time, charge for the rest of the period). Stripe calculates the final amount, so the preview says "estimate".
4. **Manage payment method** opens the Stripe customer portal (update card, download invoices).
5. **Cancel plan** schedules cancellation at period end; **Keep my plan** undoes it.

Other test cards: `4000 0000 0000 0341` (attaches, then renewal fails → **Past due** banner and an email to Owners), `4000 0000 0000 0002` (declined), `4000 0000 0000 9995` (insufficient funds).

## 5. Trigger failures on purpose
```bash
stripe trigger invoice.payment_failed
stripe trigger customer.subscription.deleted
```
Webhooks are idempotent (the same event delivered twice changes nothing) and verified with `STRIPE_WEBHOOK_SECRET`.

## Troubleshooting
| Symptom | Fix |
| --- | --- |
| Pay succeeds but the plan stays Free | `stripe listen` is not running, or `STRIPE_WEBHOOK_SECRET` is missing or stale (it changes each time you re-run `stripe listen` without a fixed endpoint) |
| API refuses to start, mentions "live key" | You used `sk_live_...`. Use a test key |
| "Manage payment method" missing | Only appears once a Stripe test subscription exists (not in sandbox mode) |
