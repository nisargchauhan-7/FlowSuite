import { describe, expect, it } from 'vitest';
import { DEFAULT_PLANS, ENTITLEMENTS } from '../../src/config/plans.js';
import { computeEffective, hasEntitlement, planThatGrants } from '../../src/services/entitlements.js';

const now = new Date('2026-06-15T12:00:00Z');
const days = (n) => new Date(now.getTime() + n * 86400000);
const plans = Object.fromEntries(DEFAULT_PLANS.map((p) => [p.key, p]));

describe('subscription lifecycle -> effective plan (PRD 7.2)', () => {
  it('no subscription behaves like Free', () => {
    expect(computeEffective(null, now)).toMatchObject({ planKey: 'free', status: 'ACTIVE' });
  });

  it('ACTIVE keeps the subscribed plan', () => {
    expect(computeEffective({ status: 'ACTIVE', planKey: 'starter' }, now)).toMatchObject({ planKey: 'starter', status: 'ACTIVE', restricted: false });
  });

  it('TRIALING keeps the plan until the trial ends, then falls to Free', () => {
    expect(computeEffective({ status: 'TRIALING', planKey: 'professional', trialEndsAt: days(3) }, now).planKey).toBe('professional');
    expect(computeEffective({ status: 'TRIALING', planKey: 'professional', trialEndsAt: days(-1) }, now)).toMatchObject({ planKey: 'free', status: 'EXPIRED', reason: 'TRIAL_ENDED' });
  });

  it('PAST_DUE keeps features during the grace period, then restricts to Free', () => {
    const inGrace = computeEffective({ status: 'PAST_DUE', planKey: 'professional', graceEndsAt: days(2) }, now);
    expect(inGrace).toMatchObject({ planKey: 'professional', status: 'PAST_DUE', inGrace: true, restricted: false });
    const over = computeEffective({ status: 'PAST_DUE', planKey: 'professional', graceEndsAt: days(-1) }, now);
    expect(over).toMatchObject({ planKey: 'free', status: 'EXPIRED', restricted: true, reason: 'GRACE_PERIOD_ENDED' });
  });

  it('CANCELLED keeps access until the paid period ends', () => {
    expect(computeEffective({ status: 'CANCELLED', planKey: 'starter', currentPeriodEnd: days(10) }, now)).toMatchObject({ planKey: 'starter', status: 'CANCELLED' });
    expect(computeEffective({ status: 'CANCELLED', planKey: 'starter', currentPeriodEnd: days(-1) }, now)).toMatchObject({ planKey: 'free', status: 'EXPIRED', reason: 'SUBSCRIPTION_ENDED' });
  });

  it('EXPIRED and unknown states resolve to Free', () => {
    expect(computeEffective({ status: 'EXPIRED', planKey: 'professional' }, now).planKey).toBe('free');
    expect(computeEffective({ status: 'WHATEVER', planKey: 'professional' }, now).planKey).toBe('free');
  });
});

describe('entitlements are checked by name, never by plan name (PRD 7.1)', () => {
  it('only Professional grants ADVANCED_ANALYTICS', () => {
    expect(hasEntitlement(plans.free, ENTITLEMENTS.ADVANCED_ANALYTICS)).toBe(false);
    expect(hasEntitlement(plans.starter, ENTITLEMENTS.ADVANCED_ANALYTICS)).toBe(false);
    expect(hasEntitlement(plans.professional, ENTITLEMENTS.ADVANCED_ANALYTICS)).toBe(true);
  });

  it('a plan renamed in the database still grants the same features', () => {
    const renamed = { ...plans.professional, key: 'enterprise-plus', name: 'Enterprise Plus' };
    expect(hasEntitlement(renamed, ENTITLEMENTS.ADVANCED_ANALYTICS)).toBe(true);
  });

  it('planThatGrants returns the cheapest plan with the entitlement', () => {
    const catalogue = Object.fromEntries(Object.values(plans).map((p) => [p.key, p]));
    expect(planThatGrants(catalogue, ENTITLEMENTS.ADVANCED_ANALYTICS).key).toBe('professional');
    expect(planThatGrants(catalogue, ENTITLEMENTS.API_ACCESS).key).toBe('starter');
    expect(planThatGrants(catalogue, 'NOT_A_THING')).toBeUndefined();
  });

  it('seed limits match PRD section 7', () => {
    expect(plans.free).toMatchObject({ priceMonthly: 0, limits: { seats: 3, projects: 2, apiRequests: 1000 } });
    expect(plans.starter).toMatchObject({ priceMonthly: 499, limits: { seats: 10, projects: 20, apiRequests: 10000 } });
    expect(plans.professional).toMatchObject({ priceMonthly: 999, limits: { seats: 50, projects: null, apiRequests: 100000 } });
  });
});
