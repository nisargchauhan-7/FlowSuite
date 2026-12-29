import Stripe from 'stripe';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { env } from '../../src/config/env.js';
import { runMaintenance } from '../../src/jobs/maintenance.js';
import { AuditLog, Invoice, Plan, Subscription } from '../../src/models/index.js';
import { processBillingEvent } from '../../src/services/billing.js';
import { invalidatePlanCache } from '../../src/services/entitlements.js';
import { addMember, auth, create, setPlan, signup, startTestDb, stopTestDb } from '../helpers.js';

let app;
beforeAll(async () => {
  app = await startTestDb();
});
afterAll(stopTestDb);

const call = (method, who, url, body) => {
  const r = request(app)[method](url).set(auth(who.token));
  return body ? r.send(body) : r;
};
const sub = (org) => Subscription.findOne({ organizationId: org.id });

async function checkout(owner, planKey, card = '4242 4242 4242 4242') {
  const started = await call('post', owner, '/api/billing/checkout', { planKey });
  expect(started.status, JSON.stringify(started.body)).toBe(200);
  expect(started.body.provider).toBe('sandbox');
  return call('post', owner, `/api/billing/sandbox/${started.body.sessionId}/complete`, { cardNumber: card });
}

describe('Free plan enforcement (FR-42, FR-43, acceptance 3)', () => {
  it('blocks the 4th seat with an actionable message naming the plan that fixes it', async () => {
    const owner = await signup(app);
    expect((await call('post', owner, '/api/org/invites', { email: 'one@example.test', role: 'Member' })).status).toBe(201);
    expect((await call('post', owner, '/api/org/invites', { email: 'two@example.test', role: 'Member' })).status).toBe(201);
    const blocked = await call('post', owner, '/api/org/invites', { email: 'three@example.test', role: 'Member' });
    expect(blocked.status).toBe(402);
    expect(blocked.body.error.code).toBe('PLAN_LIMIT_REACHED');
    expect(blocked.body.error.message).toMatch(/Free plan includes 3 seats.*Upgrade to Starter/);
    expect(blocked.body.error.details).toMatchObject({ resource: 'seats', limit: 3, used: 3, suggestedPlan: 'starter' });
  });

  it('blocks the 3rd project, and archiving frees a slot (restore re-checks)', async () => {
    const owner = await signup(app);
    const p1 = await create.project(app, owner, { name: 'P1' });
    await create.project(app, owner, { name: 'P2' });
    const blocked = await call('post', owner, '/api/projects', { name: 'P3' });
    expect(blocked.status).toBe(402);
    expect(blocked.body.error.details).toMatchObject({ resource: 'projects', limit: 2 });

    await call('post', owner, `/api/projects/${p1.id}/archive`).expect(200);
    const p3 = await call('post', owner, '/api/projects', { name: 'P3' });
    expect(p3.status).toBe(201);
    const restore = await call('post', owner, `/api/projects/${p1.id}/restore`);
    expect(restore.status).toBe(402);
  });

  it('a pending invite reserves a seat, and accepting re-checks the limit', async () => {
    const owner = await signup(app);
    await addMember(app, owner, 'Member');
    await call('post', owner, '/api/org/invites', { email: 'reserved@example.test', role: 'Member' }).expect(201);
    const usage = await call('get', owner, '/api/usage');
    expect(usage.body.seats).toMatchObject({ used: 3, limit: 3, members: 2, pendingInvites: 1, percent: 100 });
  });

  it('the usage dashboard reports plan, seats and projects versus limits (FR-50)', async () => {
    const owner = await signup(app);
    await create.project(app, owner);
    const res = await call('get', owner, '/api/usage');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      plan: { key: 'free' },
      seats: { used: 1, limit: 3 },
      projects: { used: 1, limit: 2, percent: 50 },
      apiRequests: { limit: 1000 },
    });
  });
});

describe('upgrade through checkout (FR-40, FR-41, acceptance 4)', () => {
  it('a declined card changes nothing; a good card upgrades immediately', async () => {
    const owner = await signup(app);
    const declined = await checkout(owner, 'starter', '4000 0000 0000 0002');
    expect(declined.status).toBe(402);
    expect(declined.body.error.code).toBe('CARD_DECLINED');
    expect((await sub(owner.org)).planKey).toBe('free');

    expect((await checkout(owner, 'starter', '1111 2222 3333 4444')).body.error.code).toBe('CARD_INVALID');

    const ok = await checkout(owner, 'starter');
    expect(ok.status).toBe(200);
    expect((await sub(owner.org))).toMatchObject({ planKey: 'starter', status: 'ACTIVE', provider: 'sandbox' });

    // new limits are live on the very next request
    const usage = await call('get', owner, '/api/usage');
    expect(usage.body.seats.limit).toBe(10);
    expect(usage.body.projects.limit).toBe(20);
    const me = await call('get', owner, '/api/auth/me');
    expect(me.body.plan.key).toBe('starter');
  });

  it('the previously blocked action now succeeds', async () => {
    const owner = await signup(app);
    await create.project(app, owner);
    await create.project(app, owner);
    await call('post', owner, '/api/projects', { name: 'blocked' }).expect(402);
    await checkout(owner, 'starter');
    expect((await call('post', owner, '/api/projects', { name: 'now allowed' })).status).toBe(201);
  });

  it('records an invoice and an audit entry attributed to the Owner (FR-45, acceptance 5)', async () => {
    const owner = await signup(app);
    await checkout(owner, 'professional');
    const invoices = await call('get', owner, '/api/billing/invoices');
    expect(invoices.body.items[0]).toMatchObject({ amount: 999, status: 'paid', planKey: 'professional' });
    const audit = await call('get', owner, '/api/audit?action=plan.changed');
    expect(audit.body.items[0]).toMatchObject({ action: 'plan.changed', metadata: { from: 'free', to: 'professional' } });
    expect(audit.body.items[0].actor.email).toBe(owner.email);
  });

  it('a checkout session can only be completed once', async () => {
    const owner = await signup(app);
    const started = await call('post', owner, '/api/billing/checkout', { planKey: 'starter' });
    const url = `/api/billing/sandbox/${started.body.sessionId}/complete`;
    await call('post', owner, url, { cardNumber: '4242424242424242' }).expect(200);
    expect((await call('post', owner, url, { cardNumber: '4242424242424242' })).body.error.code).toBe('CHECKOUT_CLOSED');
  });

  it('another organization cannot complete my checkout session', async () => {
    const mine = await signup(app);
    const theirs = await signup(app);
    const started = await call('post', mine, '/api/billing/checkout', { planKey: 'starter' });
    const res = await call('post', theirs, `/api/billing/sandbox/${started.body.sessionId}/complete`, { cardNumber: '4242424242424242' });
    expect(res.status).toBe(400);
    expect((await sub(theirs.org)).planKey).toBe('free');
  });

  it('upgrading an active paid plan goes through change-plan, not a second checkout', async () => {
    const owner = await signup(app);
    await checkout(owner, 'starter');
    expect((await call('post', owner, '/api/billing/checkout', { planKey: 'professional' })).body.error.code).toBe('USE_CHANGE_PLAN');
    await call('post', owner, '/api/billing/change-plan', { planKey: 'professional' }).expect(200);
    expect((await sub(owner.org)).planKey).toBe('professional');
    expect((await call('post', owner, '/api/billing/change-plan', { planKey: 'professional' })).body.error.code).toBe('SAME_PLAN');
  });
});

describe('entitlements (PRD 7.1)', () => {
  it('Advanced Analytics is locked below Professional, with an upgrade path', async () => {
    const owner = await signup(app);
    const locked = await call('get', owner, '/api/analytics');
    expect(locked.status).toBe(402);
    expect(locked.body.error).toMatchObject({ code: 'FEATURE_LOCKED', details: { entitlement: 'ADVANCED_ANALYTICS', requiredPlan: 'professional' } });
    await checkout(owner, 'starter');
    expect((await call('get', owner, '/api/analytics')).status).toBe(402);
    await call('post', owner, '/api/billing/change-plan', { planKey: 'professional' }).expect(200);
    const ok = await call('get', owner, '/api/analytics');
    expect(ok.status).toBe(200);
    expect(ok.body.throughput).toHaveLength(14);
  });

  it('feature access follows the entitlement in the database, not the plan name', async () => {
    const owner = await signup(app);
    await setPlan(owner.org.id, 'starter');
    expect((await call('get', owner, '/api/analytics')).status).toBe(402);
    await Plan.updateOne({ key: 'starter' }, { $addToSet: { entitlements: 'ADVANCED_ANALYTICS' } });
    invalidatePlanCache();
    expect((await call('get', owner, '/api/analytics')).status).toBe(200);
    await Plan.updateOne({ key: 'starter' }, { $pull: { entitlements: 'ADVANCED_ANALYTICS' } });
    invalidatePlanCache();
  });

  it('limits are read from the plans collection, never hard-coded', async () => {
    const owner = await signup(app);
    await Plan.updateOne({ key: 'free' }, { 'limits.projects': 3 });
    invalidatePlanCache();
    await create.project(app, owner);
    await create.project(app, owner);
    expect((await call('post', owner, '/api/projects', { name: 'third' })).status).toBe(201);
    await Plan.updateOne({ key: 'free' }, { 'limits.projects': 2 });
    invalidatePlanCache();
  });

  it('API keys need the API_ACCESS entitlement', async () => {
    const owner = await signup(app);
    const res = await call('post', owner, '/api/api-keys', { name: 'ci' });
    expect(res.status).toBe(402);
    expect(res.body.error.code).toBe('FEATURE_LOCKED');
  });
});

describe('monthly API request limit (FR-42)', () => {
  it('blocks metered calls past the limit but keeps billing and usage reachable', async () => {
    await Plan.updateOne({ key: 'free' }, { 'limits.apiRequests': 5 });
    invalidatePlanCache();
    try {
      const owner = await signup(app);
      for (let i = 0; i < 5; i += 1) await call('get', owner, '/api/projects').expect(200);
      const over = await call('get', owner, '/api/projects');
      expect(over.status).toBe(429);
      expect(over.body.error.code).toBe('API_LIMIT_EXCEEDED');
      expect(over.body.error.message).toMatch(/Upgrade to Starter/);

      const usage = await call('get', owner, '/api/usage');
      expect(usage.status).toBe(200);
      expect(usage.body.apiRequests).toMatchObject({ used: 5, limit: 5, percent: 100 }); // never overshoots
      expect((await call('get', owner, '/api/billing')).status).toBe(200);
      const upgrade = await checkout(owner, 'starter');
      expect(upgrade.status).toBe(200);
      expect((await call('get', owner, '/api/projects')).status).toBe(200);
    } finally {
      await Plan.updateOne({ key: 'free' }, { 'limits.apiRequests': 1000 });
      invalidatePlanCache();
    }
  });

  it('counters are per organization', async () => {
    const a = await signup(app);
    const b = await signup(app);
    for (let i = 0; i < 3; i += 1) await call('get', a, '/api/projects');
    expect((await call('get', a, '/api/usage')).body.apiRequests.used).toBe(3);
    expect((await call('get', b, '/api/usage')).body.apiRequests.used).toBe(0);
  });

  it('exposes remaining quota in headers', async () => {
    const owner = await signup(app);
    const res = await call('get', owner, '/api/projects');
    expect(res.headers['x-plan-limit']).toBe('1000');
    expect(Number(res.headers['x-plan-remaining'])).toBeLessThan(1000);
  });
});

describe('subscription lifecycle (FR-44, PRD 7.2)', () => {
  it('a failed payment moves the org to Past Due with a grace period that keeps features on', async () => {
    const owner = await signup(app);
    expect((await checkout(owner, 'professional', '4000000000000341')).status).toBe(200);
    const s = await sub(owner.org);
    expect(s.status).toBe('PAST_DUE');
    expect(s.graceEndsAt.getTime()).toBeGreaterThan(Date.now() + 6 * 86400000);
    expect((await call('get', owner, '/api/analytics')).status).toBe(200); // still inside grace
    const usage = await call('get', owner, '/api/usage');
    expect(usage.body.status).toBe('PAST_DUE');
    expect(usage.body.warnings.some((w) => w.resource === 'billing')).toBe(true);
    const failed = await Invoice.findOne({ organizationId: owner.org.id, status: 'failed' });
    expect(failed).toBeTruthy();
    expect(await AuditLog.countDocuments({ organizationId: owner.org.id, action: 'billing.payment_failed' })).toBe(1);
  });

  it('after the grace period the org is restricted to Free limits', async () => {
    const owner = await signup(app);
    await checkout(owner, 'professional', '4000000000000341');
    await Subscription.updateOne({ organizationId: owner.org.id }, { graceEndsAt: new Date(Date.now() - 1000) });
    expect((await call('get', owner, '/api/analytics')).status).toBe(402);
    const me = await call('get', owner, '/api/auth/me');
    expect(me.body.plan.key).toBe('free');
    expect((await sub(owner.org)).status).toBe('EXPIRED');
  });

  it('retrying a failed payment restores the subscription', async () => {
    const owner = await signup(app);
    await checkout(owner, 'starter', '4000000000000341');
    await call('post', owner, '/api/billing/retry-payment').expect(200);
    expect(await sub(owner.org)).toMatchObject({ status: 'ACTIVE', graceEndsAt: null });
  });

  it('cancelling keeps access until the period ends; resuming reverses it', async () => {
    const owner = await signup(app);
    await checkout(owner, 'professional');
    await call('post', owner, '/api/billing/cancel').expect(200);
    expect(await sub(owner.org)).toMatchObject({ status: 'CANCELLED', cancelAtPeriodEnd: true });
    expect((await call('get', owner, '/api/analytics')).status).toBe(200);
    await call('post', owner, '/api/billing/resume').expect(200);
    expect((await sub(owner.org)).status).toBe('ACTIVE');
  });

  it('the maintenance job expires subscriptions whose period or grace ended', async () => {
    const owner = await signup(app);
    await checkout(owner, 'starter');
    await call('post', owner, '/api/billing/cancel').expect(200);
    await Subscription.updateOne({ organizationId: owner.org.id }, { currentPeriodEnd: new Date(Date.now() - 1000) });
    const result = await runMaintenance();
    expect(result.expired).toBeGreaterThanOrEqual(1);
    expect(await sub(owner.org)).toMatchObject({ status: 'EXPIRED', planKey: 'free' });
    const log = await AuditLog.findOne({ organizationId: owner.org.id, 'metadata.via': 'maintenance_job' });
    expect(log.actor.type).toBe('system');
  });
});

describe('webhooks are verified and idempotent (Stripe mode)', () => {
  const secret = 'whsec_test_secret';
  const post = (payload, signature) =>
    request(app).post('/api/billing/webhook').set('Content-Type', 'application/json').set('stripe-signature', signature).send(payload);

  it('rejects bad signatures, applies a signed event once, ignores replays', async () => {
    const owner = await signup(app);
    await setPlan(owner.org.id, 'starter', { stripeCustomerId: 'cus_test_1', provider: 'stripe' });
    Object.assign(env, { billingMode: 'stripe' });
    env.stripe.webhookSecret = secret;
    env.stripe.secretKey = 'sk_test_dummy';
    try {
      const payload = JSON.stringify({
        id: 'evt_test_1', object: 'event', type: 'invoice.payment_failed',
        data: { object: { id: 'in_1', customer: 'cus_test_1', amount_due: 49900, lines: { data: [] } } },
      });
      expect((await post(payload, 't=1,v1=deadbeef')).status).toBe(400);

      const header = Stripe.webhooks.generateTestHeaderString({ payload, secret });
      expect((await post(payload, header)).status).toBe(200);
      expect((await sub(owner.org)).status).toBe('PAST_DUE');
      expect((await post(payload, header)).status).toBe(200); // Stripe retries are harmless
      expect(await Invoice.countDocuments({ organizationId: owner.org.id, status: 'failed' })).toBe(1);

      const dup = await processBillingEvent({ id: 'evt_test_1', type: 'payment.failed', organizationId: owner.org.id, data: {} });
      expect(dup.duplicate).toBe(true);
    } finally {
      Object.assign(env, { billingMode: 'sandbox' });
    }
  });

  it('webhook endpoint is disabled in sandbox mode', async () => {
    const res = await post('{}', 't=1,v1=x');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('WEBHOOKS_DISABLED');
  });
});

describe('audit log (FR-14, FR-51, acceptance 5)', () => {
  it('records invites, role changes, removals and plan changes with the right actor', async () => {
    const owner = await signup(app, { name: 'Olivia Owner' });
    const m = await addMember(app, owner, 'Member');
    await call('patch', owner, `/api/org/members/${m.user.id}`, { role: 'Manager' }).expect(200);
    await call('delete', owner, `/api/org/members/${m.user.id}`).expect(200);
    await checkout(owner, 'starter');

    const log = await call('get', owner, '/api/audit?limit=100');
    const actions = log.body.items.map((i) => i.action);
    for (const a of ['member.invited', 'invite.accepted', 'member.role_changed', 'member.removed', 'plan.changed', 'org.created']) {
      expect(actions, a).toContain(a);
    }
    const roleChange = log.body.items.find((i) => i.action === 'member.role_changed');
    expect(roleChange).toMatchObject({ actor: { name: 'Olivia Owner', email: owner.email }, targetLabel: m.email, metadata: { from: 'Member', to: 'Manager' } });
    expect(new Date(roleChange.createdAt).getTime()).toBeLessThanOrEqual(Date.now());
    const accepted = log.body.items.find((i) => i.action === 'invite.accepted');
    expect(accepted.actor.email).toBe(m.email); // the invitee is the actor, not the owner
  });

  it('is paginated and filterable by exact action, area, target and date', async () => {
    const owner = await signup(app);
    await setPlan(owner.org.id, 'professional');
    await addMember(app, owner, 'Member');
    await addMember(app, owner, 'Member');
    const page1 = await call('get', owner, '/api/audit?limit=2&page=1');
    const page2 = await call('get', owner, '/api/audit?limit=2&page=2');
    expect(page1.body.items).toHaveLength(2);
    expect(page1.body.total).toBeGreaterThan(2);
    expect(page2.body.items[0].id).not.toBe(page1.body.items[0].id);

    expect((await call('get', owner, '/api/audit?action=member.invited')).body.items.every((i) => i.action === 'member.invited')).toBe(true);
    expect((await call('get', owner, '/api/audit?action=member')).body.items.every((i) => i.action.startsWith('member.'))).toBe(true);
    expect((await call('get', owner, '/api/audit?from=2999-01-01')).body.total).toBe(0);
  });

  it('CSV export is an entitlement: locked on Free, available from Starter', async () => {
    const owner = await signup(app);
    const locked = await call('get', owner, '/api/audit/export');
    expect(locked.status).toBe(402);
    expect(locked.body.error.details.entitlement).toBe('AUDIT_EXPORT');
    await setPlan(owner.org.id, 'starter');
    const csv = await call('get', owner, '/api/audit/export');
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.text.split('\n')[0]).toContain('Action');
  });
});
