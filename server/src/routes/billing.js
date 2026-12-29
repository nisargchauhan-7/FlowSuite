import { z } from 'zod';
import { env } from '../config/env.js';
import { AppError, badRequest, notFound } from '../lib/errors.js';
import { objectId, pageQuery, paginate } from '../lib/pagination.js';
import { createRoutes } from '../lib/routes.js';
import { CheckoutSession, Invoice, Subscription } from '../models/index.js';
import { getPlans } from '../services/entitlements.js';
import {
  changePlan, createPortalSession, isStripeMode, lookupSandboxCard, normalizeStripeEvent, previewPlanChange, processBillingEvent,
  setCancelAtPeriodEnd, startCheckout, stripe,
} from '../services/billing.js';

const r = createRoutes('/billing', 'Billing');

const planBody = z.object({ planKey: z.enum(['free', 'starter', 'professional']) }).strict();
const sessionParams = z.object({ id: objectId });
const cardBody = z.object({ cardNumber: z.string().min(12).max(23) }).strict();
const DAY = 86400000;

const planView = (p) => ({
  key: p.key, name: p.name, tagline: p.tagline, priceMonthly: p.priceMonthly, currency: p.currency,
  limits: p.limits, entitlements: p.entitlements,
});

async function loadPlan(key) {
  const plan = (await getPlans())[key];
  if (!plan) throw badRequest('UNKNOWN_PLAN', 'That plan does not exist');
  return plan;
}

// Pricing is visible to every signed-in role (upgrade prompts link here).
r.get('/plans', { summary: 'Plan catalogue (read from the plans collection)', auth: 'user', meter: false }, async (_req, res) => {
  res.json({ items: Object.values(await getPlans()).sort((a, b) => a.sortOrder - b.sortOrder).map(planView) });
});

r.get('/', { summary: 'Subscription, effective plan and billing mode (Owner)', perm: 'billing:read', meter: false }, async (req, res) => {
  const { plan, effective, subscription } = req.auth.billing;
  res.json({
    mode: env.billingMode,
    plan: planView(plan),
    effective,
    subscription: subscription && {
      planKey: subscription.planKey,
      status: subscription.status,
      currentPeriodStart: subscription.currentPeriodStart,
      currentPeriodEnd: subscription.currentPeriodEnd,
      cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
      graceEndsAt: subscription.graceEndsAt,
      lastPaymentError: subscription.lastPaymentError,
      provider: subscription.provider,
      portalAvailable: isStripeMode() && Boolean(subscription.stripeCustomerId),
    },
  });
});

r.get('/invoices', { summary: 'Billing history (Owner)', perm: 'billing:read', meter: false, query: pageQuery }, async (req, res) => {
  const { page, limit } = req.valid.query;
  res.json(await paginate(Invoice, { organizationId: req.auth.org._id }, { page, limit }));
});

r.post('/checkout', { summary: 'Start a checkout for a paid plan (Stripe test Checkout, or the built-in sandbox)', perm: 'billing:manage', meter: false, body: planBody }, async (req, res) => {
  const plan = await loadPlan(req.valid.body.planKey);
  const subscription = await Subscription.findOne({ organizationId: req.auth.org._id });
  res.json(await startCheckout({ org: req.auth.org, user: req.auth.user, subscription, plan }));
});

r.post('/change-plan', { summary: 'Switch between paid plans (Owner)', perm: 'billing:manage', meter: false, body: planBody }, async (req, res) => {
  const plan = await loadPlan(req.valid.body.planKey);
  if (plan.priceMonthly <= 0) throw badRequest('USE_CANCEL', 'To move to the Free plan, cancel your subscription instead');
  const subscription = await Subscription.findOne({ organizationId: req.auth.org._id });
  res.json(await changePlan({ org: req.auth.org, subscription, plan, actor: req.actor }));
});

r.get('/proration', { summary: 'Preview the cost or credit of switching to another plan today (Owner)', perm: 'billing:manage', meter: false, query: z.object({ planKey: z.enum(['free', 'starter', 'professional']) }) }, async (req, res) => {
  const plan = await loadPlan(req.valid.query.planKey);
  if (plan.priceMonthly <= 0) throw badRequest('USE_CANCEL', 'To move to the Free plan, cancel your subscription instead');
  const subscription = await Subscription.findOne({ organizationId: req.auth.org._id });
  res.json(await previewPlanChange({ subscription, plan }));
});

r.post('/portal', { summary: 'Open the Stripe customer portal to update your card and download invoices (Stripe test mode)', perm: 'billing:manage', meter: false }, async (req, res) => {
  const subscription = await Subscription.findOne({ organizationId: req.auth.org._id });
  res.json(await createPortalSession(subscription));
});

r.post('/cancel', { summary: 'Cancel at the end of the paid period (access continues until then)', perm: 'billing:manage', meter: false }, async (req, res) => {
  const subscription = await Subscription.findOne({ organizationId: req.auth.org._id });
  await setCancelAtPeriodEnd({ org: req.auth.org, subscription, cancel: true, actor: req.actor });
  res.json({ ok: true });
});

r.post('/resume', { summary: 'Undo a scheduled cancellation', perm: 'billing:manage', meter: false }, async (req, res) => {
  const { effective } = req.auth.billing;
  if (effective.status !== 'CANCELLED') throw badRequest('NOT_CANCELLED', 'Only a subscription that is still running can be resumed. Start a new checkout instead.');
  const subscription = await Subscription.findOne({ organizationId: req.auth.org._id });
  await setCancelAtPeriodEnd({ org: req.auth.org, subscription, cancel: false, actor: req.actor });
  res.json({ ok: true });
});

// FR-44 recovery path: sandbox simulates a successful retry; Stripe mode opens the billing portal.
r.post('/retry-payment', { summary: 'Recover from Past Due (sandbox: simulated successful retry; Stripe: customer portal link)', perm: 'billing:manage', meter: false }, async (req, res) => {
  const subscription = await Subscription.findOne({ organizationId: req.auth.org._id });
  if (subscription.status !== 'PAST_DUE') throw badRequest('NOT_PAST_DUE', 'Your subscription has no failed payment to retry');
  if (isStripeMode() && subscription.stripeCustomerId) {
    const portal = await stripe().billingPortal.sessions.create({ customer: subscription.stripeCustomerId, return_url: `${env.appUrl}/billing` });
    return res.json({ url: portal.url });
  }
  const plan = await loadPlan(subscription.planKey);
  const now = new Date();
  await processBillingEvent({
    id: `sandbox_retry_${req.auth.org._id}_${now.getTime()}`, type: 'payment.succeeded', organizationId: req.auth.org._id,
    actor: req.actor,
    data: { amount: plan.priceMonthly, periodStart: now, periodEnd: new Date(now.getTime() + 30 * DAY) },
  });
  res.json({ ok: true });
});

// ------------------------------------------------------------------ sandbox checkout (no Stripe keys)
function assertSandbox() {
  if (isStripeMode()) throw new AppError(404, 'SANDBOX_DISABLED', 'The sandbox checkout is disabled while Stripe test mode is configured');
}

r.get('/sandbox/:id', { summary: 'Sandbox checkout session details', perm: 'billing:manage', meter: false, params: sessionParams }, async (req, res) => {
  assertSandbox();
  const session = await CheckoutSession.findOne({ _id: req.valid.params.id, organizationId: req.auth.org._id });
  if (!session) throw notFound('Checkout session');
  const plan = await loadPlan(session.planKey);
  res.json({ id: String(session._id), status: session.status, plan: planView(plan), amount: session.amount });
});

r.post('/sandbox/:id/complete', { summary: 'Pay a sandbox checkout with a Stripe test card number', perm: 'billing:manage', meter: false, params: sessionParams, body: cardBody }, async (req, res) => {
  assertSandbox();
  const organizationId = req.auth.org._id;
  const card = lookupSandboxCard(req.valid.body.cardNumber);
  if (!card) throw badRequest('CARD_INVALID', 'Use a Stripe test card, for example 4242 4242 4242 4242');

  const session = await CheckoutSession.findOneAndUpdate(
    { _id: req.valid.params.id, organizationId, status: 'open' },
    { status: card.outcome === 'decline' ? 'failed' : 'complete', failureReason: card.reason },
  );
  if (!session) throw badRequest('CHECKOUT_CLOSED', 'This checkout was already completed or has expired');

  if (card.outcome === 'decline') throw new AppError(402, 'CARD_DECLINED', card.reason, { sessionId: String(session._id) });

  const now = new Date();
  await processBillingEvent({
    id: `sandbox_${session._id}`, type: 'checkout.completed', organizationId, actor: req.actor,
    data: {
      planKey: session.planKey, provider: 'sandbox', periodStart: now, periodEnd: new Date(now.getTime() + 30 * DAY),
      createInvoice: true, amount: session.amount,
    },
  });
  if (card.outcome === 'success_then_renewal_fails') {
    // Lets a reviewer see the Past Due state and grace period without waiting a month.
    await processBillingEvent({
      id: `sandbox_${session._id}_renewal`, type: 'payment.failed', organizationId,
      data: { amount: session.amount, reason: 'Card declined on renewal (test card 0341)' },
    });
  }
  res.json({ ok: true, status: card.outcome });
});

// ------------------------------------------------------------------ Stripe webhook
// app.js mounts express.raw() on this path BEFORE express.json(), so req.body is the raw Buffer
// that the signature is computed over.
r.post('/webhook', { summary: 'Stripe webhook receiver (signature verified; idempotent)', auth: 'public' }, async (req, res) => {
  if (!isStripeMode()) throw badRequest('WEBHOOKS_DISABLED', 'Stripe is not configured (sandbox billing mode)');
  let evt;
  try {
    evt = stripe().webhooks.constructEvent(req.body, req.headers['stripe-signature'], env.stripe.webhookSecret);
  } catch {
    throw badRequest('INVALID_SIGNATURE', 'Webhook signature verification failed');
  }
  const internal = await normalizeStripeEvent(evt);
  if (internal) await processBillingEvent(internal);
  res.json({ received: true });
});

export default r;
