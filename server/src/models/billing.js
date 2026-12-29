import { SUBSCRIPTION_STATUSES } from '../config/plans.js';
import { makeSchema, model, oid } from './base.js';

// Plans are configuration data (PRD §7). `null` limit = unlimited.
const planSchema = makeSchema({
  key: { type: String, required: true, unique: true, lowercase: true },
  name: { type: String, required: true },
  tagline: { type: String, default: '' },
  priceMonthly: { type: Number, required: true, min: 0 },
  currency: { type: String, default: 'INR' },
  limits: {
    seats: { type: Number, default: null },
    projects: { type: Number, default: null },
    apiRequests: { type: Number, default: null },
  },
  entitlements: [String],
  sortOrder: { type: Number, default: 0 },
  active: { type: Boolean, default: true },
});
export const Plan = model('Plan', planSchema);

const subscriptionSchema = makeSchema(
  {
    planKey: { type: String, required: true, default: 'free' },
    status: { type: String, enum: SUBSCRIPTION_STATUSES, default: 'ACTIVE' },
    billingCycle: { type: String, enum: ['monthly'], default: 'monthly' },
    currentPeriodStart: Date,
    currentPeriodEnd: Date,
    trialEndsAt: Date,
    graceEndsAt: Date,
    cancelAtPeriodEnd: { type: Boolean, default: false },
    provider: { type: String, enum: ['none', 'sandbox', 'stripe'], default: 'none' },
    stripeCustomerId: String,
    stripeSubscriptionId: String,
    lastPaymentError: String,
  },
  { tenant: { unique: true } }, // exactly one subscription per organization
);
subscriptionSchema.index({ stripeCustomerId: 1 });
export const Subscription = model('Subscription', subscriptionSchema);

const invoiceSchema = makeSchema(
  {
    number: { type: String, required: true },
    planKey: String,
    amount: { type: Number, required: true },
    currency: { type: String, default: 'INR' },
    status: { type: String, enum: ['paid', 'failed', 'open', 'credit'], required: true },
    periodStart: Date,
    periodEnd: Date,
    providerRef: String,
    hostedUrl: String,
    failureReason: String,
    note: String,
  },
  { tenant: true },
);
invoiceSchema.index({ organizationId: 1, createdAt: -1 });
export const Invoice = model('Invoice', invoiceSchema);

// Sandbox checkout sessions mimic Stripe Checkout when no Stripe keys are configured.
const checkoutSessionSchema = makeSchema(
  {
    planKey: { type: String, required: true },
    amount: { type: Number, required: true },
    status: { type: String, enum: ['open', 'complete', 'failed'], default: 'open' },
    createdBy: oid('User', { required: true }),
    failureReason: String,
  },
  { tenant: true },
);
export const CheckoutSession = model('CheckoutSession', checkoutSessionSchema);

// Idempotency ledger: a webhook delivered twice is applied once.
const billingEventSchema = makeSchema(
  {
    eventId: { type: String, required: true, unique: true },
    type: String,
  },
  { tenant: true },
);
export const BillingEvent = model('BillingEvent', billingEventSchema);

// One document per org per calendar month; the month is part of the key, so the
// monthly "reset" is automatic and the maintenance job only prunes old months.
const usageCounterSchema = makeSchema(
  {
    period: { type: String, required: true }, // YYYY-MM (UTC)
    apiRequests: { type: Number, default: 0 },
  },
  { tenant: true },
);
usageCounterSchema.index({ organizationId: 1, period: 1 }, { unique: true });
export const UsageCounter = model('UsageCounter', usageCounterSchema);
