import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Task } from '../../src/models/index.js';
import { addMember, auth, create, setPlan, signup, startTestDb, stopTestDb } from '../helpers.js';

// Acceptance criterion 2: every role enforces its documented permissions on the BACKEND.
let app;
let owner;
let admin;
let manager;
let member;
let project;
let myTask;
let otherTask;

const call = (method, who, url, body) => {
  const r = request(app)[method](url).set(auth(who.token));
  return body ? r.send(body) : r;
};

beforeAll(async () => {
  app = await startTestDb();
  owner = await signup(app, { organizationName: 'RBAC Org' });
  await setPlan(owner.org.id, 'professional');
  admin = await addMember(app, owner, 'Admin');
  manager = await addMember(app, owner, 'Manager');
  member = await addMember(app, owner, 'Member');

  project = await create.project(app, manager, { name: 'Shared Project' });
  await create.project(app, manager, { name: 'Hidden From Member' });
  myTask = await create.task(app, manager, project.id, { title: 'Mine', assigneeId: member.user.id });
  otherTask = await create.task(app, manager, project.id, { title: 'Not mine' });
  await create.customer(app, manager, { name: 'Acme' });
});
afterAll(stopTestDb);

describe('Member (scope: self)', () => {
  it('sees only the projects and tasks assigned to them (FR-23)', async () => {
    const projects = await call('get', member, '/api/projects');
    expect(projects.body.items.map((p) => p.name)).toEqual(['Shared Project']);
    const tasks = await call('get', member, '/api/tasks');
    expect(tasks.body.items.map((t) => t.title)).toEqual(['Mine']);
    expect((await call('get', member, `/api/tasks/${otherTask.id}`)).status).toBe(404);
  });

  it('can update the status of their own task (FR-24) and completion is stamped', async () => {
    const res = await call('patch', member, `/api/tasks/${myTask.id}`, { status: 'DONE' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('DONE');
    expect(res.body.completedAt).toBeTruthy();
    const back = await call('patch', member, `/api/tasks/${myTask.id}`, { status: 'IN_PROGRESS' });
    expect(back.body.completedAt).toBeUndefined();
  });

  it('cannot change anything else about their own task', async () => {
    for (const body of [{ title: 'renamed' }, { assigneeId: owner.user.id }, { dueDate: '2030-01-01' }, { priority: 'HIGH' }]) {
      const res = await call('patch', member, `/api/tasks/${myTask.id}`, body);
      expect(res.status, JSON.stringify(body)).toBe(403);
    }
    expect((await Task.findOne({ _id: myTask.id, organizationId: owner.org.id })).title).toBe('Mine');
  });

  it('cannot touch tasks assigned to someone else', async () => {
    expect((await call('patch', member, `/api/tasks/${otherTask.id}`, { status: 'DONE' })).status).toBe(404);
  });

  it.each([
    ['post', '/api/projects', { name: 'nope' }],
    ['post', '/api/tasks', { title: 'nope' }],
    ['get', '/api/customers'],
    ['post', '/api/customers', { name: 'nope' }],
    ['get', '/api/org/members'],
    ['post', '/api/org/invites', { email: 'x@example.test', role: 'Member' }],
    ['get', '/api/usage'],
    ['get', '/api/audit'],
    ['get', '/api/billing'],
    ['get', '/api/billing/invoices'],
    ['post', '/api/billing/checkout', { planKey: 'starter' }],
    ['get', '/api/analytics'],
    ['get', '/api/api-keys'],
    ['patch', '/api/org', { name: 'Mine now' }],
  ])('is forbidden from %s %s', async (method, url, body) => {
    const res = await call(method, member, url, body);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('search is also scoped to what the Member can see', async () => {
    const res = await call('get', member, '/api/search?q=Hidden');
    expect(res.body.projects).toEqual([]);
    expect(res.body.customers).toEqual([]);
  });
});

describe('Manager (scope: team / projects)', () => {
  it('creates and manages projects, tasks and customers', async () => {
    const p = await call('post', manager, '/api/projects', { name: 'Manager made this' });
    expect(p.status).toBe(201);
    expect((await call('patch', manager, `/api/projects/${p.body.id}`, { description: 'updated' })).status).toBe(200);
    expect((await call('post', manager, `/api/projects/${p.body.id}/archive`)).status).toBe(200);
    const t = await call('post', manager, '/api/tasks', { projectId: project.id, title: 'assigned', assigneeId: member.user.id });
    expect(t.status).toBe(201);
    expect((await call('delete', manager, `/api/tasks/${t.body.id}`)).status).toBe(200);
    const c = await call('post', manager, '/api/customers', { name: 'New Co', email: 'hi@newco.test' });
    expect(c.status).toBe(201);
    expect((await call('post', manager, `/api/customers/${c.body.id}/archive`)).status).toBe(200);
  });

  it('can see the member list (to assign work) but not invite, audit, usage, billing or analytics', async () => {
    expect((await call('get', manager, '/api/org/members')).status).toBe(200);
    expect((await call('get', manager, '/api/org/members')).body.invites).toEqual([]);
    for (const [m, u, b] of [['post', '/api/org/invites', { email: 'y@example.test', role: 'Member' }], ['get', '/api/audit'], ['get', '/api/usage'], ['get', '/api/billing'], ['get', '/api/analytics']]) {
      expect((await call(m, manager, u, b)).status, u).toBe(403);
    }
  });

  it('cannot change roles or remove members', async () => {
    expect((await call('patch', manager, `/api/org/members/${member.user.id}`, { role: 'Admin' })).status).toBe(403);
    expect((await call('delete', manager, `/api/org/members/${member.user.id}`)).status).toBe(403);
  });
});

describe('Admin (scope: organization, not billing)', () => {
  it('manages people, work, usage, audit and analytics', async () => {
    expect((await call('get', admin, '/api/usage')).status).toBe(200);
    expect((await call('get', admin, '/api/audit')).status).toBe(200);
    expect((await call('get', admin, '/api/analytics')).status).toBe(200);
    expect((await call('post', admin, '/api/projects', { name: 'Admin project' })).status).toBe(201);
    const inv = await call('post', admin, '/api/org/invites', { email: 'by.admin@example.test', role: 'Manager' });
    expect(inv.status).toBe(201);
    expect((await call('get', admin, '/api/org/members')).body.invites.length).toBeGreaterThan(0);
  });

  it('cannot invite another Admin (no privilege escalation)', async () => {
    const res = await call('post', admin, '/api/org/invites', { email: 'second.admin@example.test', role: 'Admin' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('ROLE_NOT_INVITABLE');
  });

  it('cannot manage billing, change roles, or delete the organization', async () => {
    expect((await call('get', admin, '/api/billing')).status).toBe(403);
    expect((await call('post', admin, '/api/billing/checkout', { planKey: 'starter' })).status).toBe(403);
    expect((await call('post', admin, '/api/billing/cancel')).status).toBe(403);
    expect((await call('patch', admin, `/api/org/members/${member.user.id}`, { role: 'Admin' })).status).toBe(403);
    expect((await call('delete', admin, '/api/org', { password: admin.password, confirmName: 'RBAC Org' })).status).toBe(403);
  });
});

describe('Owner', () => {
  it('has billing access and can read the member list with pending invites', async () => {
    expect((await call('get', owner, '/api/billing')).status).toBe(200);
    expect((await call('get', owner, '/api/org/members')).status).toBe(200);
  });

  it('the Owner role itself cannot be changed or removed', async () => {
    expect((await call('patch', owner, `/api/org/members/${owner.user.id}`, { role: 'Member' })).body.error.code).toBe('CANNOT_MODIFY_OWNER');
    expect((await call('delete', owner, `/api/org/members/${owner.user.id}`)).body.error.code).toBe('CANNOT_MODIFY_OWNER');
    expect((await call('patch', owner, `/api/org/members/${member.user.id}`, { role: 'Owner' })).status).toBe(400);
  });

  it('deleting the organization needs the password and the exact name', async () => {
    const tmp = await signup(app, { organizationName: 'Temp Org' });
    expect((await call('delete', tmp, '/api/org', { password: 'Wrong1234', confirmName: 'Temp Org' })).status).toBe(400);
    expect((await call('delete', tmp, '/api/org', { password: tmp.password, confirmName: 'temp org' })).status).toBe(400);
    expect((await call('delete', tmp, '/api/org', { password: tmp.password, confirmName: 'Temp Org' })).status).toBe(200);
    expect((await call('get', tmp, '/api/projects')).status).toBe(403); // workspace is gone
  });
});

describe('role changes and removals apply immediately (no stale tokens)', () => {
  it('demoting a Manager takes effect on their very next request', async () => {
    const temp = await addMember(app, owner, 'Manager');
    expect((await call('post', temp, '/api/projects', { name: 'before demotion' })).status).toBe(201);
    expect((await call('patch', owner, `/api/org/members/${temp.user.id}`, { role: 'Member' })).status).toBe(200);
    expect((await call('post', temp, '/api/projects', { name: 'after demotion' })).status).toBe(403);
  });

  it('removing a member locks them out and unassigns their tasks', async () => {
    const temp = await addMember(app, owner, 'Member');
    const t = await create.task(app, manager, project.id, { title: 'orphan me', assigneeId: temp.user.id });
    expect((await call('get', temp, '/api/tasks')).body.items.some((x) => x.id === t.id)).toBe(true);
    expect((await call('delete', owner, `/api/org/members/${temp.user.id}`)).status).toBe(200);
    const after = await call('get', temp, '/api/tasks');
    expect(after.status).toBe(403);
    expect(after.body.error.code).toBe('NO_ORGANIZATION');
    expect((await call('get', owner, `/api/tasks/${t.id}`)).body.assignee).toBeNull();
  });

  it('assigning a task grants the Member access to its project', async () => {
    const fresh = await addMember(app, owner, 'Member');
    const p = await create.project(app, manager, { name: 'Late Join' });
    expect((await call('get', fresh, `/api/projects/${p.id}`)).status).toBe(404);
    await create.task(app, manager, p.id, { title: 'welcome', assigneeId: fresh.user.id });
    expect((await call('get', fresh, `/api/projects/${p.id}`)).status).toBe(200);
  });
});
