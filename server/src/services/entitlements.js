import { DEFAULT_PLANS } from '../config/plans.js';
import { Plan, Subscription } from '../models/index.js';

// ------------------------------- plan catalogue -------------------------------
let cache = { at: 0, map: null };
const TTL_MS = 30_000;

export const invalidatePlanCache = () => {
  cache = { at: 0, map: null };
};

export async function getPlans() {
  if (cache.map && Date.now() - cache.at < TTL_MS) return cache.map;
  const rows = await Plan.find({ active: true }).sort({ sortOrder: 1 }).lean();
  cache = { at: Date.now(), map: Object.fromEntries(rows.map((p) => [p.key, { ...p, id: String(p._id) }])) };
  return cache.map;
}

// Inserts the default plans that are missing; never overwrites edited rows.
export async function ensurePlans() {
  for (const plan of DEFAULT_PLANS) {
    await Plan.updateOne({ key: plan.key }, { $setOnInsert: plan }, { upsert: true });
  }
  invalidatePlanCache();
}

// --------------------------- subscription -> effective plan ---------------------------
// Pure function (no I/O) so the lifecycle rules are unit-testable.
//   ACTIVE / TRIALING  -> subscribed plan (trial lapses to Free when it ends)
//   PAST_DUE           -> subscribed plan during the grace period, Free afterwards
//   CANCELLED          -> subscribed plan until the paid period ends, Free afterwards
//   EXPIRED            -> Free
export function computeEffective(sub, now = new Date()) {
  if (!sub) return { planKey: 'free', status: 'ACTIVE', inGrace: false, restricted: false, reason: null };
  const t = now.getTime();
  const at = (d) => (d ? new Date(d).getTime() : null);

  switch (sub.status) {
    case 'ACTIVE':
      return { planKey: sub.planKey, status: 'ACTIVE', inGrace: false, restricted: false, reason: null };
    case 'TRIALING':
      if (at(sub.trialEndsAt) !== null && at(sub.trialEndsAt) < t) return expired('TRIAL_ENDED');
      return { planKey: sub.planKey, status: 'TRIALING', inGrace: false, restricted: false, reason: null };
    case 'PAST_DUE':
      if (at(sub.graceEndsAt) !== null && t <= at(sub.graceEndsAt)) {
        return { planKey: sub.planKey, status: 'PAST_DUE', inGrace: true, restricted: false, reason: null };
      }
      return expired('GRACE_PERIOD_ENDED');
    case 'CANCELLED':
      if (at(sub.currentPeriodEnd) !== null && t < at(sub.currentPeriodEnd)) {
        return { planKey: sub.planKey, status: 'CANCELLED', inGrace: false, restricted: false, reason: null };
      }
      return expired('SUBSCRIPTION_ENDED');
    default:
      return expired('EXPIRED');
  }
}

function expired(reason) {
  return { planKey: 'free', status: 'EXPIRED', inGrace: false, restricted: true, reason };
}

// Resolves everything the request pipeline needs to know about an org's plan.
export async function resolveOrgPlan(organizationId, now = new Date()) {
  const [sub, plans] = await Promise.all([Subscription.findOne({ organizationId }), getPlans()]);
  const effective = computeEffective(sub, now);
  const plan = plans[effective.planKey] || plans.free;

  // Persist time-based transitions lazily so reads elsewhere (and the dashboard) agree.
  if (sub && effective.status === 'EXPIRED' && sub.status !== 'EXPIRED') {
    await Subscription.updateOne(
      { organizationId },
      { status: 'EXPIRED', planKey: 'free', cancelAtPeriodEnd: false },
    );
  }
  return { plan, plans, subscription: sub, effective };
}

// Entitlements are checked by NAME, never by plan name (PRD §7.1).
export const hasEntitlement = (plan, entitlement) => Boolean(plan?.entitlements?.includes(entitlement));

export function planThatGrants(plans, entitlement) {
  return Object.values(plans)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .find((p) => hasEntitlement(p, entitlement));
}
