import Stripe from 'stripe';
import { env } from '../config/env.js';
import { badRequest, conflict } from '../lib/errors.js';
import { BillingEvent, CheckoutSession, Invoice, Organization, Subscription } from '../models/index.js';
import { audit, SYSTEM_ACTOR } from './audit.js';
import { paymentFailed as paymentFailedEmail } from './emailTemplates.js';
import { getPlans } from './entitlements.js';
import { emailRoles, notifyRoles } from './notify.js';
import { computeProration } from './proration.js';
import { subscriptionByStripeCustomer } from './tenantResolver.js';

// ---------------------------------------------------------------------------------------
// Billing has two interchangeable providers behind ONE event handler (processBillingEvent):
//   * stripe  - Stripe Checkout + webhooks, TEST keys only (sk_test_...)
//   * sandbox - built-in simulator with Stripe's test card numbers, no keys required
// Both normalise whatever happened into the same internal event, so limits, audit entries and
// subscription states behave identically no matter which provider produced the event.
// ---------------------------------------------------------------------------------------

let stripeClient;
export const stripe = () => (stripeClient ??= new Stripe(env.stripe.secretKey));
export const isStripeMode = () => env.billingMode === 'stripe';

const DAY = 86400000;
const toDate = (unixSeconds) => (unixSeconds ? new Date(unixSeconds * 1000) : undefined);
const invoiceNumber = () => `FS-${new Date().toISOString().slice(0, 7).replace('-', '')}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;

// ------------------------------------------------------------------------- outbound actions
export async function startCheckout({ org, user, subscription, plan }) {
  if (plan.priceMonthly <= 0) throw badRequest('USE_CANCEL', 'To move to the Free plan, cancel your subscription instead');

  if (subscription.status === 'ACTIVE' && subscription.planKey !== 'free') {
    throw conflict('USE_CHANGE_PLAN', 'You already have a paid subscription. Use "Change plan" instead of a new checkout.');
  }
  if (['PAST_DUE', 'CANCELLED'].includes(subscription.status) && subscription.stripeSubscriptionId) {
    throw conflict('SUBSCRIPTION_EXISTS', 'Resume your subscription or fix your payment method instead of starting a new checkout.');
  }

  if (isStripeMode()) {
    const s = stripe();
    let customerId = subscription.stripeCustomerId;
    if (!customerId) {
      const customer = await s.customers.create({
        email: user.email, name: org.name, metadata: { organizationId: String(org._id) },
      });
      customerId = customer.id;
      await Subscription.updateOne({ organizationId: org._id }, { stripeCustomerId: customerId, provider: 'stripe' });
    }
    const meta = { organizationId: String(org._id), planKey: plan.key, userId: String(user._id) };
    const session = await s.checkout.sessions.create({
      mode: 'subscription',
      customer: customerId,
      client_reference_id: String(org._id),
      line_items: [{
        quantity: 1,
        price_data: {
          currency: plan.currency.toLowerCase(),
          unit_amount: Math.round(plan.priceMonthly * 100),
          recurring: { interval: 'month' },
          product_data: { name: `FlowSuite ${plan.name}` },
        },
      }],
      metadata: meta,
      subscription_data: { metadata: meta },
      success_url: `${env.appUrl}/billing?checkout=success`,
      cancel_url: `${env.appUrl}/billing?checkout=cancelled`,
    });
    return { provider: 'stripe', url: session.url };
  }

  const session = await CheckoutSession.create({
    organizationId: org._id, planKey: plan.key, amount: plan.priceMonthly, createdBy: user._id,
  });
  return { provider: 'sandbox', sessionId: String(session._id), url: `${env.appUrl}/sandbox-checkout/${session._id}` };
}

export async function changePlan({ org, subscription, plan, actor }) {
  if (subscription.status !== 'ACTIVE' || subscription.planKey === 'free') {
    throw conflict('CHECKOUT_REQUIRED', 'Start a checkout to subscribe to a paid plan');
  }
  if (subscription.planKey === plan.key) throw badRequest('SAME_PLAN', 'You are already on this plan');

  if (isStripeMode() && subscription.stripeSubscriptionId) {
    const s = stripe();
    const current = await s.subscriptions.retrieve(subscription.stripeSubscriptionId);
    await s.subscriptions.update(subscription.stripeSubscriptionId, {
      items: [{
        id: current.items.data[0].id,
        price_data: {
          currency: plan.currency.toLowerCase(),
          unit_amount: Math.round(plan.priceMonthly * 100),
          recurring: { interval: 'month' },
          product: current.items.data[0].price.product,
        },
      }],
      proration_behavior: 'create_prorations',
      metadata: { organizationId: String(org._id), planKey: plan.key },
    });
    // The customer.subscription.updated webhook applies the new plan; limits change when it lands.
    return { pendingWebhook: true };
  }
  const current = await getPlanPrice(subscription.planKey);
  const calc = subscription.currentPeriodStart && subscription.currentPeriodEnd
    ? computeProration({ currentPrice: current, newPrice: plan.priceMonthly, periodStart: subscription.currentPeriodStart, periodEnd: subscription.currentPeriodEnd })
    : null;
  await processBillingEvent({
    id: `sandbox_change_${org._id}_${Date.now()}`,
    type: 'subscription.updated',
    organizationId: org._id,
    actor,
    data: { planKey: plan.key },
  });
  if (calc && calc.net !== 0) {
    await Invoice.create({
      organizationId: org._id, number: invoiceNumber(), planKey: plan.key, amount: calc.net, status: calc.net > 0 ? 'paid' : 'credit',
      periodStart: new Date(), periodEnd: subscription.currentPeriodEnd, providerRef: `proration_${org._id}_${Date.now()}`,
      note: calc.net > 0
        ? `Prorated upgrade from ${subscription.planKey} to ${plan.key} (${calc.daysRemaining} days left in this period)`
        : `Credit for unused time after moving from ${subscription.planKey} to ${plan.key}. Applied to your next invoice.`,
    });
  }
  return { pendingWebhook: false, proration: calc };
}

async function getPlanPrice(key) {
  return (await getPlans())[key]?.priceMonthly ?? 0;
}

// What changing plan today would cost or credit, for the confirmation dialog. Works for both providers.
export async function previewPlanChange({ subscription, plan }) {
  if (subscription.status !== 'ACTIVE' || subscription.planKey === 'free') {
    throw conflict('CHECKOUT_REQUIRED', 'Start a checkout to subscribe to a paid plan');
  }
  if (subscription.planKey === plan.key) throw badRequest('SAME_PLAN', 'You are already on this plan');
  const currentPrice = await getPlanPrice(subscription.planKey);
  const calc = computeProration({ currentPrice, newPrice: plan.priceMonthly, periodStart: subscription.currentPeriodStart, periodEnd: subscription.currentPeriodEnd });
  return { ...calc, currentPrice, newPrice: plan.priceMonthly, currency: plan.currency, periodEnd: subscription.currentPeriodEnd, estimate: isStripeMode() };
}

// Stripe customer portal: update the card, download invoices. Only exists in Stripe test mode.
export async function createPortalSession(subscription) {
  if (!isStripeMode() || !subscription.stripeCustomerId) {
    throw badRequest('PORTAL_UNAVAILABLE', 'The customer portal is available once a Stripe test subscription exists. In sandbox mode, use the plan buttons on this page.');
  }
  const portal = await stripe().billingPortal.sessions.create({ customer: subscription.stripeCustomerId, return_url: `${env.appUrl}/billing` });
  return { url: portal.url };
}

export async function setCancelAtPeriodEnd({ org, subscription, cancel, actor }) {
  if (cancel && subscription.planKey === 'free') throw badRequest('NOTHING_TO_CANCEL', 'You are on the Free plan');
  if (!cancel && subscription.status !== 'CANCELLED') throw badRequest('NOT_CANCELLED', 'Your subscription is not scheduled to cancel');
  if (isStripeMode() && subscription.stripeSubscriptionId) {
    await stripe().subscriptions.update(subscription.stripeSubscriptionId, { cancel_at_period_end: cancel });
  }
  await processBillingEvent({
    id: `${cancel ? 'cancel' : 'resume'}_${org._id}_${Date.now()}`,
    type: 'subscription.updated',
    organizationId: org._id,
    actor,
    data: { cancelAtPeriodEnd: cancel },
  });
}

export async function cancelProviderSubscription(sub) {
  if (isStripeMode() && sub?.stripeSubscriptionId) await stripe().subscriptions.cancel(sub.stripeSubscriptionId);
}

// -------------------------------------------------------------- sandbox card simulation
// Stripe's documented test numbers, reduced to what the simulator needs.
export const SANDBOX_CARDS = {
  4242424242424242: { outcome: 'success' },
  4000000000000341: { outcome: 'success_then_renewal_fails' },
  4000000000000002: { outcome: 'decline', reason: 'Your card was declined.' },
  4000000000009995: { outcome: 'decline', reason: 'Your card has insufficient funds.' },
};

export const lookupSandboxCard = (cardNumber) => SANDBOX_CARDS[String(cardNumber).replace(/\D/g, '')];

// ------------------------------------------------------------------ the shared event handler
export async function processBillingEvent(ev) {
  const organizationId = ev.organizationId;
  try {
    await BillingEvent.create({ organizationId, eventId: ev.id, type: ev.type });
  } catch (e) {
    if (e?.code === 11000) return { duplicate: true }; // already applied: webhooks are at-least-once
    throw e;
  }

  const sub = await Subscription.findOne({ organizationId });
  if (!sub) return { ignored: true };
  const ctx = { organizationId, actor: ev.actor || SYSTEM_ACTOR };
  const d = ev.data || {};
  const now = new Date();

  switch (ev.type) {
    case 'checkout.completed': {
      const from = sub.planKey;
      Object.assign(sub, {
        planKey: d.planKey,
        status: 'ACTIVE',
        provider: d.provider,
        stripeCustomerId: d.customerId ?? sub.stripeCustomerId,
        stripeSubscriptionId: d.subscriptionId ?? sub.stripeSubscriptionId,
        currentPeriodStart: d.periodStart ?? now,
        currentPeriodEnd: d.periodEnd ?? new Date(now.getTime() + 30 * DAY),
        cancelAtPeriodEnd: false,
        graceEndsAt: null,
        lastPaymentError: null,
      });
      await sub.save();
      if (d.createInvoice) {
        await Invoice.create({
          organizationId, number: invoiceNumber(), planKey: d.planKey, amount: d.amount, status: 'paid',
          periodStart: sub.currentPeriodStart, periodEnd: sub.currentPeriodEnd, providerRef: ev.id,
        });
      }
      await audit(ctx, { action: 'plan.changed', targetType: 'subscription', targetId: sub._id, targetLabel: d.planKey, metadata: { from, to: d.planKey, via: d.provider } });
      await notifyRoles(organizationId, ['Owner'], { type: 'billing.upgraded', title: `You are now on the ${d.planKey} plan`, body: 'Your new limits are active right now.', link: '/billing' });
      return { applied: true };
    }

    case 'payment.succeeded': {
      await Invoice.updateOne(
        { organizationId, providerRef: d.providerRef || ev.id },
        {
          $setOnInsert: {
            number: d.number || invoiceNumber(), planKey: sub.planKey, amount: d.amount, status: 'paid',
            periodStart: d.periodStart, periodEnd: d.periodEnd, hostedUrl: d.hostedUrl,
          },
        },
        { upsert: true },
      );
      const was = sub.status;
      sub.status = sub.status === 'CANCELLED' ? 'CANCELLED' : 'ACTIVE';
      sub.graceEndsAt = null;
      sub.lastPaymentError = null;
      if (d.periodStart) sub.currentPeriodStart = d.periodStart;
      if (d.periodEnd) sub.currentPeriodEnd = d.periodEnd;
      await sub.save();
      if (was === 'PAST_DUE') {
        await audit(ctx, { action: 'plan.changed', targetType: 'subscription', targetId: sub._id, targetLabel: sub.planKey, metadata: { from: 'PAST_DUE', to: 'ACTIVE', via: 'payment_recovered' } });
        await notifyRoles(organizationId, ['Owner'], { type: 'billing.recovered', title: 'Payment received', body: 'Your subscription is active again.', link: '/billing' });
      }
      return { applied: true };
    }

    case 'payment.failed': {
      if (sub.planKey === 'free') return { ignored: true };
      if (sub.status !== 'PAST_DUE') {
        sub.status = 'PAST_DUE';
        sub.graceEndsAt = new Date(now.getTime() + env.graceDays * DAY); // FR-44: grace period starts once
      }
      sub.lastPaymentError = d.reason || 'Payment failed';
      await sub.save();
      await Invoice.create({
        organizationId, number: invoiceNumber(), planKey: sub.planKey, amount: d.amount ?? 0, status: 'failed',
        failureReason: sub.lastPaymentError, providerRef: d.providerRef || ev.id,
      });
      await audit(ctx, { action: 'billing.payment_failed', targetType: 'subscription', targetId: sub._id, targetLabel: sub.planKey, metadata: { reason: sub.lastPaymentError, graceEndsAt: sub.graceEndsAt } });
      await notifyRoles(organizationId, ['Owner'], {
        type: 'billing.past_due', title: 'Payment failed: action needed',
        body: `Update your payment method before ${sub.graceEndsAt.toDateString()} to keep your ${sub.planKey} features.`, link: '/billing',
      });
      const org = await Organization.findById(organizationId).select('name');
      await emailRoles(organizationId, ['Owner'], paymentFailedEmail({ organizationName: org?.name ?? 'your workspace', plan: sub.planKey, graceEnds: sub.graceEndsAt.toDateString() }));
      return { applied: true };
    }

    case 'subscription.updated': {
      const before = { plan: sub.planKey, status: sub.status };
      if (d.planKey && d.planKey !== sub.planKey) sub.planKey = d.planKey;
      if (d.periodEnd) sub.currentPeriodEnd = d.periodEnd;
      if (d.cancelAtPeriodEnd === true && ['ACTIVE', 'TRIALING'].includes(sub.status)) {
        sub.status = 'CANCELLED';
        sub.cancelAtPeriodEnd = true;
      } else if (d.cancelAtPeriodEnd === false && sub.status === 'CANCELLED') {
        sub.status = 'ACTIVE';
        sub.cancelAtPeriodEnd = false;
      }
      await sub.save();
      if (before.plan !== sub.planKey || before.status !== sub.status) {
        await audit(ctx, {
          action: 'plan.changed', targetType: 'subscription', targetId: sub._id, targetLabel: sub.planKey,
          metadata: { from: before.plan, to: sub.planKey, statusFrom: before.status, statusTo: sub.status },
        });
      }
      return { applied: true };
    }

    case 'subscription.deleted': {
      const from = sub.planKey;
      Object.assign(sub, { status: 'EXPIRED', planKey: 'free', cancelAtPeriodEnd: false, graceEndsAt: null });
      await sub.save();
      await audit(ctx, { action: 'plan.changed', targetType: 'subscription', targetId: sub._id, targetLabel: 'free', metadata: { from, to: 'free', via: 'subscription_ended' } });
      await notifyRoles(organizationId, ['Owner'], { type: 'billing.expired', title: 'Your subscription ended', body: 'The workspace is back on Free-plan limits.', link: '/billing' });
      return { applied: true };
    }

    default:
      return { ignored: true };
  }
}

// ------------------------------------------------------- Stripe webhook -> internal events
const periodOf = (stripeSub) => ({
  start: toDate(stripeSub.current_period_start ?? stripeSub.items?.data?.[0]?.current_period_start),
  end: toDate(stripeSub.current_period_end ?? stripeSub.items?.data?.[0]?.current_period_end),
});

async function orgFor(object) {
  const fromMeta = object.metadata?.organizationId;
  if (fromMeta) return fromMeta;
  const customerId = typeof object.customer === 'string' ? object.customer : object.customer?.id;
  const sub = customerId ? await subscriptionByStripeCustomer(customerId) : null;
  return sub ? String(sub.organizationId) : null;
}

export async function normalizeStripeEvent(evt) {
  const o = evt.data.object;
  switch (evt.type) {
    case 'checkout.session.completed': {
      if (o.mode !== 'subscription' || !o.metadata?.organizationId) return null;
      const stripeSub = await stripe().subscriptions.retrieve(o.subscription);
      const { start, end } = periodOf(stripeSub);
      return {
        id: evt.id, type: 'checkout.completed', organizationId: o.metadata.organizationId,
        actor: { id: o.metadata.userId, type: 'user', name: 'Owner (Stripe checkout)' },
        data: { planKey: o.metadata.planKey, provider: 'stripe', customerId: o.customer, subscriptionId: o.subscription, periodStart: start, periodEnd: end, createInvoice: false },
      };
    }
    case 'invoice.paid':
    case 'invoice.payment_failed': {
      const organizationId = await orgFor(o);
      if (!organizationId) return null;
      const line = o.lines?.data?.[0]?.period;
      const paid = evt.type === 'invoice.paid';
      return {
        id: evt.id, type: paid ? 'payment.succeeded' : 'payment.failed', organizationId,
        data: {
          providerRef: o.id, number: o.number, hostedUrl: o.hosted_invoice_url,
          amount: (paid ? o.amount_paid : o.amount_due) / 100,
          periodStart: toDate(line?.start), periodEnd: toDate(line?.end),
          reason: o.last_finalization_error?.message || 'Payment failed',
        },
      };
    }
    case 'customer.subscription.updated': {
      const organizationId = await orgFor(o);
      if (!organizationId) return null;
      return {
        id: evt.id, type: 'subscription.updated', organizationId,
        data: { planKey: o.metadata?.planKey, cancelAtPeriodEnd: Boolean(o.cancel_at_period_end), periodEnd: periodOf(o).end },
      };
    }
    case 'customer.subscription.deleted': {
      const organizationId = await orgFor(o);
      return organizationId ? { id: evt.id, type: 'subscription.deleted', organizationId, data: {} } : null;
    }
    default:
      return null;
  }
}
