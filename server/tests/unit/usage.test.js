import { describe, expect, it } from 'vitest';
import { DEFAULT_PLANS } from '../../src/config/plans.js';
import { assertWithinLimit, currentPeriod, limitError, suggestPlan } from '../../src/services/usage.js';
import { lookupSandboxCard } from '../../src/services/billing.js';

const plans = Object.fromEntries(DEFAULT_PLANS.map((p) => [p.key, p]));
const billing = (key) => ({ plan: plans[key], plans });

describe('plan limit enforcement (FR-42 / FR-43)', () => {
  it('allows work below the limit and blocks at the limit', () => {
    expect(() => assertWithinLimit('seats', 2, billing('free'))).not.toThrow();
    expect(() => assertWithinLimit('seats', 3, billing('free'))).toThrow(/Free plan includes 3 seats/);
  });

  it('unlimited (null) never blocks', () => {
    expect(() => assertWithinLimit('projects', 10_000, billing('professional'))).not.toThrow();
  });

  it('errors are 402, actionable and name the plan that removes the limit', () => {
    let err;
    try {
      assertWithinLimit('projects', 2, billing('free'));
    } catch (e) {
      err = e;
    }
    expect(err.status).toBe(402);
    expect(err.code).toBe('PLAN_LIMIT_REACHED');
    expect(err.message).toContain('Upgrade to Starter');
    expect(err.details).toMatchObject({ resource: 'projects', limit: 2, used: 2, currentPlan: 'free', suggestedPlan: 'starter', upgradeUrl: '/billing' });
  });

  it('API request overages use a distinct code', () => {
    expect(limitError('apiRequests', 1000, billing('free')).code).toBe('API_LIMIT_EXCEEDED');
  });

  it('suggests the lowest plan that actually has room', () => {
    expect(suggestPlan(plans, 'seats', 3).key).toBe('starter');
    expect(suggestPlan(plans, 'seats', 10).key).toBe('professional');
    expect(suggestPlan(plans, 'projects', 20).key).toBe('professional');
    expect(suggestPlan(plans, 'seats', 50)).toBeUndefined();
  });

  it('the top of the ladder has no upgrade hint but is still blocked', () => {
    const err = limitError('seats', 50, billing('professional'));
    expect(err.status).toBe(402);
    expect(err.details.suggestedPlan).toBeNull();
  });
});

describe('usage helpers', () => {
  it('period keys are UTC YYYY-MM so the monthly reset is automatic', () => {
    expect(currentPeriod(new Date('2026-01-31T23:59:59Z'))).toBe('2026-01');
    expect(currentPeriod(new Date('2026-02-01T00:00:00Z'))).toBe('2026-02');
  });

  it('sandbox cards mirror the Stripe test numbers', () => {
    expect(lookupSandboxCard('4242 4242 4242 4242').outcome).toBe('success');
    expect(lookupSandboxCard('4000-0000-0000-0002').outcome).toBe('decline');
    expect(lookupSandboxCard('4000000000000341').outcome).toBe('success_then_renewal_fails');
    expect(lookupSandboxCard('1234123412341234')).toBeUndefined();
  });
});
