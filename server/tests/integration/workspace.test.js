import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Invite } from '../../src/models/index.js';
import { addMember, auth, create, setPlan, signup, startTestDb, stopTestDb, tokenFromUrl } from '../helpers.js';

let app;
let owner;
beforeAll(async () => {
  app = await startTestDb();
  owner = await signup(app, { organizationName: 'Workspace Org' });
  await setPlan(owner.org.id, 'professional');
});
afterAll(stopTestDb);

const call = (method, who, url, body) => {
  const r = request(app)[method](url).set(auth(who.token));
  return body ? r.send(body) : r;
};

describe('invitations (FR-10, FR-11, FR-13)', () => {
  it('previews publicly, then creates the account directly inside the inviting organization', async () => {
    const inv = await call('post', owner, '/api/org/invites', { email: 'newbie@example.test', role: 'Manager' });
    const token = tokenFromUrl(inv.body.inviteUrl);
    const preview = await request(app).get(`/api/invites/${token}`);
    expect(preview.body).toMatchObject({ organizationName: 'Workspace Org', role: 'Manager', email: 'newbie@example.test', existingAccount: false });

    const noName = await request(app).post(`/api/invites/${token}/accept`).send({ password: 'Passw0rd1' });
    expect(noName.body.error.code).toBe('NAME_REQUIRED');

    const accepted = await request(app).post(`/api/invites/${token}/accept`).send({ name: 'New Manager', password: 'Passw0rd1' });
    expect(accepted.status).toBe(201);
    const me = await request(app).get('/api/auth/me').set(auth(accepted.body.accessToken));
    expect(me.body).toMatchObject({ role: 'Manager', organization: { name: 'Workspace Org' } });
  });

  it('an invite link works exactly once', async () => {
    const inv = await call('post', owner, '/api/org/invites', { email: 'once@example.test', role: 'Member' });
    const token = tokenFromUrl(inv.body.inviteUrl);
    await request(app).post(`/api/invites/${token}/accept`).send({ name: 'Once Only', password: 'Passw0rd1' }).expect(201);
    expect((await request(app).post(`/api/invites/${token}/accept`).send({ name: 'Twice', password: 'Passw0rd1' })).status).toBe(404);
    expect((await request(app).get(`/api/invites/${token}`)).status).toBe(404);
  });

  it('revoked, expired and regenerated links stop working', async () => {
    const a = await call('post', owner, '/api/org/invites', { email: 'revoked@example.test', role: 'Member' });
    await call('delete', owner, `/api/org/invites/${a.body.id}`).expect(200);
    expect((await request(app).get(`/api/invites/${tokenFromUrl(a.body.inviteUrl)}`)).status).toBe(404);

    const b = await call('post', owner, '/api/org/invites', { email: 'expired@example.test', role: 'Member' });
    await Invite.updateOne({ _id: b.body.id, organizationId: owner.org.id }, { expiresAt: new Date(Date.now() - 1000) });
    expect((await request(app).get(`/api/invites/${tokenFromUrl(b.body.inviteUrl)}`)).status).toBe(404);

    const c = await call('post', owner, '/api/org/invites', { email: 'regen@example.test', role: 'Member' });
    const regen = await call('post', owner, `/api/org/invites/${c.body.id}/regenerate`);
    expect(regen.status).toBe(200);
    expect((await request(app).get(`/api/invites/${tokenFromUrl(c.body.inviteUrl)}`)).status).toBe(404);
    expect((await request(app).get(`/api/invites/${tokenFromUrl(regen.body.inviteUrl)}`)).status).toBe(200);
  });

  it('refuses duplicates, existing members and invalid roles', async () => {
    await call('post', owner, '/api/org/invites', { email: 'dupe@example.test', role: 'Member' }).expect(201);
    expect((await call('post', owner, '/api/org/invites', { email: 'dupe@example.test', role: 'Member' })).body.error.code).toBe('INVITE_EXISTS');
    expect((await call('post', owner, '/api/org/invites', { email: owner.email, role: 'Member' })).body.error.code).toBe('ALREADY_MEMBER');
    expect((await call('post', owner, '/api/org/invites', { email: 'boss@example.test', role: 'Owner' })).status).toBe(400);
  });

  it('a removed member can create their own workspace, or rejoin by invite with their password (FR-13)', async () => {
    const solo = await signup(app, { organizationName: 'Rejoin Org' });
    await setPlan(solo.org.id, 'starter');
    const m = await addMember(app, solo, 'Member');
    await call('delete', solo, `/api/org/members/${m.user.id}`).expect(200);

    const orgless = await call('get', m, '/api/auth/me');
    expect(orgless.status).toBe(200);
    expect(orgless.body.organization).toBeNull();

    const inv = await call('post', solo, '/api/org/invites', { email: m.email, role: 'Manager' });
    expect(inv.status).toBe(201);
    const token = tokenFromUrl(inv.body.inviteUrl);
    expect((await request(app).post(`/api/invites/${token}/accept`).send({ password: 'Wrong1234' })).status).toBe(401);
    expect((await request(app).post(`/api/invites/${token}/accept`).send({ password: m.password })).status).toBe(201);
  });

  it('notifies the inviter when someone joins (in-app notifications)', async () => {
    const o = await signup(app);
    await addMember(app, o, 'Member');
    const list = await call('get', o, '/api/notifications');
    expect(list.body.unread).toBeGreaterThanOrEqual(1);
    expect(list.body.items.some((n) => n.type === 'invite.accepted')).toBe(true);
    await call('post', o, '/api/notifications/read-all').expect(200);
    expect((await call('get', o, '/api/notifications')).body.unread).toBe(0);
  });
});

describe('projects and tasks (FR-20..24)', () => {
  it('creates, updates and archives projects', async () => {
    const p = await create.project(app, owner, { name: 'Roadmap', description: 'Q3', dueDate: '2030-01-01' });
    expect(p).toMatchObject({ name: 'Roadmap', status: 'ACTIVE', taskStats: { total: 0 } });
    const up = await call('patch', owner, `/api/projects/${p.id}`, { name: 'Roadmap v2', status: 'ON_HOLD' });
    expect(up.body).toMatchObject({ name: 'Roadmap v2', status: 'ON_HOLD' });
    await call('post', owner, `/api/projects/${p.id}/archive`).expect(200);
    expect((await call('patch', owner, `/api/projects/${p.id}`, { name: 'edit archived' })).body.error.code).toBe('PROJECT_ARCHIVED');
    expect((await call('get', owner, '/api/projects')).body.items.some((x) => x.id === p.id)).toBe(false);
    expect((await call('get', owner, '/api/projects?status=ARCHIVED')).body.items.some((x) => x.id === p.id)).toBe(true);
    expect((await call('post', owner, '/api/tasks', { projectId: p.id, title: 'late' })).body.error.code).toBe('PROJECT_ARCHIVED');
  });

  it('tracks task progress on the project and validates input', async () => {
    const p = await create.project(app, owner, { name: 'Progress' });
    const t1 = await create.task(app, owner, p.id, { title: 'one' });
    await create.task(app, owner, p.id, { title: 'two', status: 'IN_PROGRESS' });
    await call('patch', owner, `/api/tasks/${t1.id}`, { status: 'DONE' }).expect(200);
    expect((await call('get', owner, `/api/projects/${p.id}`)).body.taskStats).toEqual({ total: 2, todo: 0, inProgress: 1, done: 1 });
    expect((await call('post', owner, '/api/tasks', { projectId: p.id, title: '' })).status).toBe(400);
    expect((await call('post', owner, '/api/tasks', { projectId: p.id, title: 'x', status: 'WEIRD' })).status).toBe(400);
    expect((await call('post', owner, '/api/projects', { name: 'x' })).status).toBe(400);
  });

  it('paginates and filters lists (8.2)', async () => {
    const p = await create.project(app, owner, { name: 'Pagination' });
    for (let i = 1; i <= 5; i += 1) await create.task(app, owner, p.id, { title: `Item ${i}`, priority: i === 1 ? 'HIGH' : 'LOW' });
    const first = await call('get', owner, `/api/tasks?projectId=${p.id}&limit=2&page=1`);
    expect(first.body).toMatchObject({ page: 1, limit: 2, total: 5, pages: 3 });
    expect(first.body.items).toHaveLength(2);
    expect((await call('get', owner, `/api/tasks?projectId=${p.id}&limit=2&page=3`)).body.items).toHaveLength(1);
    expect((await call('get', owner, `/api/tasks?projectId=${p.id}&q=item%203`)).body.items).toHaveLength(1);
    expect((await call('get', owner, '/api/tasks?limit=1000')).status).toBe(400);
  });

  it('filters overdue and "mine"', async () => {
    const p = await create.project(app, owner, { name: 'Overdue' });
    await create.task(app, owner, p.id, { title: 'late one', dueDate: '2020-01-01', assigneeId: owner.user.id });
    await create.task(app, owner, p.id, { title: 'future', dueDate: '2999-01-01' });
    const overdue = await call('get', owner, `/api/tasks?projectId=${p.id}&overdue=true`);
    expect(overdue.body.items.map((t) => t.title)).toEqual(['late one']);
    const mine = await call('get', owner, `/api/tasks?projectId=${p.id}&mine=true`);
    expect(mine.body.items.map((t) => t.title)).toEqual(['late one']);
  });

  it('notifies an assignee, but not when you assign yourself', async () => {
    const m = await addMember(app, owner, 'Member');
    const p = await create.project(app, owner, { name: 'Notify' });
    await create.task(app, owner, p.id, { title: 'for member', assigneeId: m.user.id });
    await create.task(app, owner, p.id, { title: 'for me', assigneeId: owner.user.id });
    const theirs = await call('get', m, '/api/notifications');
    expect(theirs.body.items.some((n) => n.type === 'task.assigned')).toBe(true);
    const mine = await call('get', owner, '/api/notifications');
    expect(mine.body.items.filter((n) => n.type === 'task.assigned' && n.body.includes('for me'))).toHaveLength(0);
  });
});

describe('customers (FR-30, FR-31)', () => {
  it('creates, edits, links to projects, archives and restores', async () => {
    const p = await create.project(app, owner, { name: 'Client Work' });
    const c = await create.customer(app, owner, { name: 'Rhea Kapoor', email: 'RHEA@Example.TEST', company: 'Kapoor & Co', projectIds: [p.id] });
    expect(c).toMatchObject({ email: 'rhea@example.test', status: 'ACTIVE' });
    expect(c.projects[0].name).toBe('Client Work');
    expect((await call('patch', owner, `/api/customers/${c.id}`, { phone: '+91 99999 99999' })).body.phone).toBe('+91 99999 99999');
    await call('post', owner, `/api/customers/${c.id}/archive`).expect(200);
    expect((await call('get', owner, '/api/customers?q=rhea')).body.items).toHaveLength(0);
    expect((await call('get', owner, '/api/customers?status=ARCHIVED&q=rhea')).body.items).toHaveLength(1);
    await call('post', owner, `/api/customers/${c.id}/restore`).expect(200);
    expect((await call('get', owner, '/api/customers?q=kapoor')).body.items).toHaveLength(1);
  });

  it('validates email format', async () => {
    expect((await call('post', owner, '/api/customers', { name: 'Bad Email', email: 'nope' })).status).toBe(400);
  });
});

describe('search powers the command palette', () => {
  it('finds projects, tasks and customers and escapes regex input', async () => {
    const p = await create.project(app, owner, { name: 'Zebra Initiative' });
    await create.task(app, owner, p.id, { title: 'Zebra stripes audit' });
    await create.customer(app, owner, { name: 'Zebra Corp' });
    const res = await call('get', owner, '/api/search?q=zebra');
    expect(res.body.projects.length).toBeGreaterThan(0);
    expect(res.body.tasks.length).toBeGreaterThan(0);
    expect(res.body.customers.length).toBeGreaterThan(0);
    expect((await call('get', owner, '/api/search?q=.*')).body).toEqual({ projects: [], tasks: [], customers: [] });
    expect((await call('get', owner, '/api/search?q=z')).status).toBe(400);
  });
});

describe('sessions and API keys', () => {
  it('lists sessions and signs one out', async () => {
    const u = await signup(app);
    const login = await request(app).post('/api/auth/login').send({ email: u.email, password: u.password });
    const list = await call('get', { token: login.body.accessToken }, '/api/auth/sessions');
    expect(list.body.items.length).toBeGreaterThanOrEqual(2);
    const target = list.body.items[list.body.items.length - 1];
    await call('delete', { token: login.body.accessToken }, `/api/auth/sessions/${target.id}`).expect(200);
  });

  it('creates a write key, shows the secret once, authenticates with it, then revokes', async () => {
    const o = await signup(app);
    await setPlan(o.org.id, 'starter');
    const created = await call('post', o, '/api/api-keys', { name: 'Zapier', scope: 'write' });
    expect(created.status).toBe(201);
    expect(created.body.secret).toMatch(/^fsk_/);
    const listed = await call('get', o, '/api/api-keys');
    expect(JSON.stringify(listed.body)).not.toContain(created.body.secret);

    const viaKey = await request(app).post('/api/projects').set('Authorization', `Bearer ${created.body.secret}`).send({ name: 'Made by API' });
    expect(viaKey.status).toBe(201);
    const audit = await call('get', o, '/api/audit?action=project.created');
    expect(audit.body.items[0].actor).toMatchObject({ type: 'apikey' });

    await call('delete', o, `/api/api-keys/${created.body.id}`).expect(200);
    expect((await request(app).get('/api/projects').set('X-API-Key', created.body.secret)).status).toBe(401);
  });

  it('API keys stop working when the plan no longer includes API access', async () => {
    const o = await signup(app);
    await setPlan(o.org.id, 'starter');
    const key = (await call('post', o, '/api/api-keys', { name: 'Test key' })).body.secret;
    expect((await request(app).get('/api/projects').set('X-API-Key', key)).status).toBe(200);
    await setPlan(o.org.id, 'free');
    expect((await request(app).get('/api/projects').set('X-API-Key', key)).status).toBe(402);
  });
});

describe('health', () => {
  it('reports the database state without authentication', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', database: 'up' });
  });
});
