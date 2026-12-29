import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { totp } from '../../src/lib/totp.js';
import { open } from '../../src/lib/secretBox.js';
import { Subscription, User } from '../../src/models/index.js';
import { addMember, auth, create, setPlan, signup, startTestDb, stopTestDb, tokenFromUrl } from '../helpers.js';

// Email verification, two-factor sign-in, task comments/history/checklist/labels, saved filters,
// customer CSV import and plan-change proration. Needs MongoDB (see docs/TESTING.md).
let app;
const call = (method, who, url, body) => {
  const r = request(app)[method](url).set(auth(who.token));
  return body ? r.send(body) : r;
};

beforeAll(async () => {
  app = await startTestDb();
}, 180_000);
afterAll(() => stopTestDb());

describe('email verification', () => {
  it('registers unverified, confirms with the emailed link once, then reports verified', async () => {
    const reg = await request(app).post('/api/auth/register').send({ name: 'Vera Fy', email: `vera.${Date.now()}@example.test`, password: 'Passw0rd1' });
    expect(reg.status).toBe(201);
    expect(reg.body.devVerifyUrl).toContain('/verify-email?token=');
    const who = { token: reg.body.accessToken };
    expect((await call('get', who, '/api/auth/me')).body.user.emailVerified).toBe(false);

    const token = tokenFromUrl(reg.body.devVerifyUrl);
    expect((await request(app).post('/api/auth/verify-email').send({ token })).status).toBe(200);
    expect((await request(app).post('/api/auth/verify-email').send({ token })).status).toBe(400); // single use
    expect((await call('get', who, '/api/auth/me')).body.user.emailVerified).toBe(true);
    expect((await call('post', who, '/api/auth/resend-verification')).body.alreadyVerified).toBe(true);
  });

  it('people who join through an invite are verified automatically', async () => {
    const owner = await signup(app);
    const m = await addMember(app, owner, 'Member');
    expect((await call('get', m, '/api/auth/me')).body.user.emailVerified).toBe(true);
  });
});

describe('two-factor sign-in', () => {
  it('setup, enable, challenge at login, replay protection, recovery code, disable', async () => {
    const u = await signup(app);
    const setup = await call('post', u, '/api/auth/2fa/setup');
    expect(setup.status).toBe(200);
    expect(setup.body.qrDataUrl).toMatch(/^data:image\/png;base64,/);
    const secret = setup.body.secret;

    expect((await call('post', u, '/api/auth/2fa/enable', { code: '000000' })).status).toBe(400);
    const enable = await call('post', u, '/api/auth/2fa/enable', { code: totp(secret) });
    expect(enable.status, JSON.stringify(enable.body)).toBe(200);
    expect(enable.body.recoveryCodes).toHaveLength(8);
    expect((await call('get', u, '/api/auth/me')).body.user.twoFactorEnabled).toBe(true);

    // The seed is stored encrypted, never in clear text.
    const stored = await User.findById(u.user.id);
    expect(JSON.stringify(stored.twoFactor)).not.toContain(secret);
    expect(open(stored.twoFactor.secretEnc)).toBe(secret);

    // Password alone no longer gives a session.
    const login = await request(app).post('/api/auth/login').send({ email: u.email, password: u.password });
    expect(login.status).toBe(200);
    expect(login.body.twoFactorRequired).toBe(true);
    expect(login.body.accessToken).toBeUndefined();
    // A challenge token is not an access token.
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${login.body.challengeToken}`)).status).toBe(401);

    // A fresh code from a LATER time step works once; the same code cannot be replayed.
    const later = totp(secret, Date.now() + 30_000);
    const ok = await request(app).post('/api/auth/2fa/verify').send({ challengeToken: login.body.challengeToken, code: later });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.accessToken).toBeTruthy();
    const again = await request(app).post('/api/auth/2fa/verify').send({ challengeToken: login.body.challengeToken, code: later });
    expect(again.status).toBe(401);
    expect(again.body.error.code).toBe('INVALID_2FA_CODE');

    // Recovery code works exactly once.
    const code = enable.body.recoveryCodes[0];
    const l2 = await request(app).post('/api/auth/login').send({ email: u.email, password: u.password });
    const r1 = await request(app).post('/api/auth/2fa/verify').send({ challengeToken: l2.body.challengeToken, code });
    expect(r1.status).toBe(200);
    expect(r1.body.recoveryCodesLeft).toBe(7);
    const r2 = await request(app).post('/api/auth/2fa/verify').send({ challengeToken: l2.body.challengeToken, code });
    expect(r2.status).toBe(401);

    // Turning it off needs the password and a valid code.
    expect((await call('post', u, '/api/auth/2fa/disable', { password: 'wrong-pass-1', code: enable.body.recoveryCodes[1] })).status).toBe(400);
    const off = await call('post', u, '/api/auth/2fa/disable', { password: u.password, code: enable.body.recoveryCodes[1] });
    expect(off.status, JSON.stringify(off.body)).toBe(200);
    const plain = await request(app).post('/api/auth/login').send({ email: u.email, password: u.password });
    expect(plain.body.accessToken).toBeTruthy();
  });
});

describe('task comments, history, checklist and labels', () => {
  let owner; let member; let outsider; let project; let task;
  beforeAll(async () => {
    owner = await signup(app, { organizationName: 'Comments Org' });
    await setPlan(owner.org.id, 'professional');
    member = await addMember(app, owner, 'Member');
    outsider = await addMember(app, owner, 'Member');
    project = await create.project(app, owner);
    task = await create.task(app, owner, project.id, { title: 'Ship it', assigneeId: member.user.id, labels: ['Bug', 'bug', 'api'], checklist: [{ title: 'one' }, { title: 'two' }] });
  });

  it('normalises labels and stores the checklist', () => {
    expect(task.labels).toEqual(['bug', 'api']);
    expect(task.checklist).toHaveLength(2);
  });

  it('records a creation event and change events in the history', async () => {
    await call('patch', owner, `/api/tasks/${task.id}`, { status: 'IN_PROGRESS', priority: 'HIGH' });
    const res = await call('get', owner, `/api/tasks/${task.id}/activity`);
    const lines = res.body.items.map((i) => i.body);
    expect(lines).toContain('created this task');
    expect(lines).toContain('changed status from To do to In progress');
    expect(lines).toContain('changed priority from Medium to High');
  });

  it('lets the assignee comment, but not a Member who is not assigned', async () => {
    const ok = await call('post', member, `/api/tasks/${task.id}/comments`, { body: 'On it.' });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect(ok.body.author.name).toBeTruthy();
    expect((await call('post', outsider, `/api/tasks/${task.id}/comments`, { body: 'Sneaky' })).status).toBe(404);
    expect((await call('get', outsider, `/api/tasks/${task.id}/activity`)).status).toBe(404);
    expect((await call('post', member, `/api/tasks/${task.id}/comments`, { body: '   ' })).status).toBe(400);
  });

  it('notifies the creator when the assignee comments', async () => {
    const res = await call('get', owner, '/api/notifications?limit=20');
    expect(res.body.items.some((n) => n.type === 'task.comment')).toBe(true);
  });

  it('only the author or a Manager+ can delete a comment', async () => {
    const mine = await call('post', member, `/api/tasks/${task.id}/comments`, { body: 'Delete me' });
    expect((await call('delete', member, `/api/tasks/${task.id}/comments/${mine.body.id}`)).status).toBe(200);
    const ownersNote = await call('post', owner, `/api/tasks/${task.id}/comments`, { body: 'Keep me' });
    expect((await call('delete', member, `/api/tasks/${task.id}/comments/${ownersNote.body.id}`)).status).toBe(403);
    expect((await call('delete', owner, `/api/tasks/${task.id}/comments/${ownersNote.body.id}`)).status).toBe(200);
  });

  it('lets the assignee tick a checklist item but not edit the checklist', async () => {
    const itemId = task.checklist[0].id;
    const ticked = await call('post', member, `/api/tasks/${task.id}/checklist/${itemId}/toggle`);
    expect(ticked.status, JSON.stringify(ticked.body)).toBe(200);
    expect(ticked.body.checklist.find((i) => i.id === itemId).done).toBe(true);
    expect((await call('patch', member, `/api/tasks/${task.id}`, { checklist: [] })).status).toBe(403);
  });

  it('filters by label, lists labels, and supports a due-date window for the calendar', async () => {
    await create.task(app, owner, project.id, { title: 'Dated', dueDate: '2026-12-24', labels: ['api'] });
    const byLabel = await call('get', owner, '/api/tasks?label=api&limit=50');
    expect(byLabel.body.items.every((t) => t.labels.includes('api'))).toBe(true);
    expect(byLabel.body.total).toBe(2);
    const labels = await call('get', owner, '/api/tasks/labels');
    expect(labels.body.items.find((l) => l.name === 'api').count).toBe(2);
    const window = await call('get', owner, '/api/tasks?dueFrom=2026-12-20&dueTo=2026-12-31&limit=50');
    expect(window.body.items.map((t) => t.title)).toEqual(['Dated']);
    // A Member's label list only covers tasks they can see.
    const memberLabels = await call('get', member, '/api/tasks/labels');
    expect(memberLabels.body.items.map((l) => l.name).sort()).toEqual(['api', 'bug']);
    expect((await call('get', outsider, '/api/tasks/labels')).body.items).toEqual([]);
  });

  it('keeps comments inside the organization', async () => {
    const other = await signup(app);
    expect((await call('post', other, `/api/tasks/${task.id}/comments`, { body: 'hi' })).status).toBe(404);
    expect((await call('get', other, `/api/tasks/${task.id}/activity`)).status).toBe(404);
  });
});

describe('saved filters', () => {
  it('are private to the person who saved them', async () => {
    const owner = await signup(app);
    const m = await addMember(app, owner, 'Manager');
    const saved = await call('post', owner, '/api/saved-filters', { name: 'My bugs', query: { label: 'Bug', scope: 'mine' } });
    expect(saved.status, JSON.stringify(saved.body)).toBe(201);
    expect(saved.body.query.label).toBe('bug');
    expect((await call('get', owner, '/api/saved-filters')).body.items).toHaveLength(1);
    expect((await call('get', m, '/api/saved-filters')).body.items).toHaveLength(0);
    expect((await call('delete', m, `/api/saved-filters/${saved.body.id}`)).status).toBe(404);
    expect((await call('delete', owner, `/api/saved-filters/${saved.body.id}`)).status).toBe(200);
  });
});

describe('customer CSV import', () => {
  it('imports valid rows, reports bad and duplicate ones, and is owner-scoped', async () => {
    const owner = await signup(app);
    await create.customer(app, owner, { name: 'Existing Co', email: 'dupe@example.test' });
    const res = await call('post', owner, '/api/customers/import', {
      rows: [
        { name: 'Ada Lovelace', email: 'ada@example.test', company: 'Analytical' },
        { name: 'X', email: 'bad' },
        { name: 'Dupe', email: 'DUPE@example.test' },
        { name: 'Grace Hopper', email: 'grace@example.test' },
        { name: 'Grace Again', email: 'grace@example.test' },
        { name: 'No Email Person' },
      ],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.created).toBe(3);
    expect(res.body.skipped).toBe(3);
    expect(res.body.errors.map((e) => e.row)).toEqual([3, 4, 6]);
    const list = await call('get', owner, '/api/customers?limit=50');
    expect(list.body.total).toBe(4);
    const member = await addMember(app, owner, 'Member');
    expect((await call('post', member, '/api/customers/import', { rows: [{ name: 'Nope' }] })).status).toBe(403);
    const other = await signup(app);
    expect((await call('get', other, '/api/customers')).body.total).toBe(0);
  });
});

describe('plan change proration (sandbox)', () => {
  it('previews, charges an upgrade difference and credits a downgrade', async () => {
    const owner = await signup(app);
    const start = new Date(Date.now() - 15 * 86400000);
    const end = new Date(Date.now() + 15 * 86400000);
    await setPlan(owner.org.id, 'starter', { currentPeriodStart: start, currentPeriodEnd: end });

    const preview = await call('get', owner, '/api/billing/proration?planKey=professional');
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    expect(preview.body.net).toBeGreaterThan(200);
    expect(preview.body.net).toBeLessThan(300);

    expect((await call('post', owner, '/api/billing/change-plan', { planKey: 'professional' })).status).toBe(200);
    let invoices = await call('get', owner, '/api/billing/invoices');
    expect(invoices.body.items.some((i) => i.status === 'paid' && i.amount > 200 && /Prorated upgrade/.test(i.note))).toBe(true);

    expect((await call('post', owner, '/api/billing/change-plan', { planKey: 'starter' })).status).toBe(200);
    invoices = await call('get', owner, '/api/billing/invoices');
    expect(invoices.body.items.some((i) => i.status === 'credit' && i.amount < 0)).toBe(true);
    const sub = await Subscription.findOne({ organizationId: owner.org.id });
    expect(sub.planKey).toBe('starter');
  });

  it('is only for Owners and only with an active paid plan', async () => {
    const owner = await signup(app);
    expect((await call('get', owner, '/api/billing/proration?planKey=starter')).status).toBe(409);
    const admin = await addMember(app, owner, 'Admin');
    expect((await call('get', admin, '/api/billing/proration?planKey=starter')).status).toBe(403);
    expect((await call('post', owner, '/api/billing/portal')).status).toBe(400); // sandbox mode has no portal
  });
});
