import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Project } from '../../src/models/index.js';
import { addMember, auth, create, setPlan, signup, startTestDb, stopTestDb } from '../helpers.js';

// PRD 8.4 + acceptance criterion 1: Organization A cannot read or modify Organization B's data,
// through the UI or by direct API calls. Every assertion below is a direct API call.
let app;
let A;
let B;
let a; // data owned by A
let b; // data owned by B
let aMember;

beforeAll(async () => {
  app = await startTestDb();
  A = await signup(app, { organizationName: 'Org A' });
  B = await signup(app, { organizationName: 'Org B' });
  await setPlan(A.org.id, 'professional');
  await setPlan(B.org.id, 'professional');
  aMember = await addMember(app, A, 'Member');

  const aProject = await create.project(app, A, { name: 'A Secret Roadmap' });
  const aTask = await create.task(app, A, aProject.id, { title: 'A secret task', assigneeId: aMember.user.id });
  const aCustomer = await create.customer(app, A, { name: 'A Confidential Customer', projectIds: [aProject.id] });
  a = { project: aProject, task: aTask, customer: aCustomer };

  const bProject = await create.project(app, B, { name: 'B Plans' });
  const bTask = await create.task(app, B, bProject.id, { title: 'B task' });
  const bCustomer = await create.customer(app, B, { name: 'B Customer' });
  b = { project: bProject, task: bTask, customer: bCustomer };
});
afterAll(stopTestDb);

const get = (who, url) => request(app).get(url).set(auth(who.token));
const send = (method, who, url, body) => request(app)[method](url).set(auth(who.token)).send(body);

describe('lists never cross the tenant boundary', () => {
  it.each(['projects', 'tasks', 'customers'])('GET /%s returns only the caller\'s records', async (resource) => {
    const resA = await get(A, `/api/${resource}`);
    const resB = await get(B, `/api/${resource}`);
    const idsA = resA.body.items.map((i) => i.id);
    const idsB = resB.body.items.map((i) => i.id);
    expect(idsA.length).toBeGreaterThan(0);
    expect(idsB.length).toBeGreaterThan(0);
    expect(idsA.filter((id) => idsB.includes(id))).toEqual([]);
    expect(JSON.stringify(resB.body)).not.toContain('A secret');
    expect(JSON.stringify(resB.body)).not.toContain('A Confidential');
  });

  it('search never surfaces another tenant\'s records', async () => {
    const res = await get(B, '/api/search?q=Secret');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ projects: [], tasks: [], customers: [] });
  });

  it('members, invites and the audit log are per-tenant', async () => {
    const members = await get(B, '/api/org/members');
    expect(members.body.members.map((m) => m.userId)).not.toContain(aMember.user.id);
    const audit = await get(B, '/api/audit');
    expect(JSON.stringify(audit.body)).not.toContain(A.email);
    expect(audit.body.items.every((i) => String(i.organizationId) === B.org.id)).toBe(true);
  });
});

describe('knowing another tenant\'s ids is not enough (read, edit, delete -> 404)', () => {
  it('projects', async () => {
    expect((await get(B, `/api/projects/${a.project.id}`)).status).toBe(404);
    expect((await send('patch', B, `/api/projects/${a.project.id}`, { name: 'hijacked' })).status).toBe(404);
    expect((await send('post', B, `/api/projects/${a.project.id}/archive`)).status).toBe(404);
    expect((await Project.findOne({ _id: a.project.id, organizationId: A.org.id })).name).toBe('A Secret Roadmap');
  });

  it('tasks', async () => {
    expect((await get(B, `/api/tasks/${a.task.id}`)).status).toBe(404);
    expect((await send('patch', B, `/api/tasks/${a.task.id}`, { status: 'DONE' })).status).toBe(404);
    expect((await send('delete', B, `/api/tasks/${a.task.id}`)).status).toBe(404);
    expect((await get(A, `/api/tasks/${a.task.id}`)).body.status).toBe('TODO');
  });

  it('customers', async () => {
    expect((await get(B, `/api/customers/${a.customer.id}`)).status).toBe(404);
    expect((await send('patch', B, `/api/customers/${a.customer.id}`, { name: 'hijacked' })).status).toBe(404);
    expect((await send('post', B, `/api/customers/${a.customer.id}/archive`)).status).toBe(404);
  });

  it('members and role changes', async () => {
    expect((await send('patch', B, `/api/org/members/${aMember.user.id}`, { role: 'Admin' })).status).toBe(404);
    expect((await send('delete', B, `/api/org/members/${aMember.user.id}`)).status).toBe(404);
    const stillMember = await get(A, '/api/org/members');
    expect(stillMember.body.members.find((m) => m.userId === aMember.user.id).role).toBe('Member');
  });

  it('invites', async () => {
    const inv = await send('post', A, '/api/org/invites', { email: 'pending.a@example.test', role: 'Member' });
    expect(inv.status).toBe(201);
    expect((await send('delete', B, `/api/org/invites/${inv.body.id}`)).status).toBe(404);
    expect((await send('post', B, `/api/org/invites/${inv.body.id}/regenerate`)).status).toBe(404);
  });
});

describe('cross-tenant references in request bodies are rejected', () => {
  it('cannot create a task in another tenant\'s project', async () => {
    const res = await send('post', B, '/api/tasks', { projectId: a.project.id, title: 'sneaky' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_PROJECT');
  });

  it('cannot assign a task to another tenant\'s user', async () => {
    const create1 = await send('post', B, '/api/tasks', { projectId: b.project.id, title: 'x', assigneeId: aMember.user.id });
    expect(create1.status).toBe(400);
    expect(create1.body.error.code).toBe('INVALID_MEMBER');
    const update = await send('patch', B, `/api/tasks/${b.task.id}`, { assigneeId: aMember.user.id });
    expect(update.status).toBe(400);
  });

  it('cannot add another tenant\'s user to a project, or link another tenant\'s project to a customer', async () => {
    expect((await send('post', B, '/api/projects', { name: 'p', memberIds: [aMember.user.id] })).status).toBe(400);
    expect((await send('patch', B, `/api/customers/${b.customer.id}`, { projectIds: [a.project.id] })).status).toBe(400);
  });

  it('organizationId in a body is refused, not trusted', async () => {
    const res = await send('post', B, '/api/projects', { name: 'smuggled', organizationId: A.org.id });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('a user cannot be invited into a second organization', async () => {
    const res = await send('post', B, '/api/org/invites', { email: aMember.email, role: 'Member' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EMAIL_IN_ANOTHER_ORG');
  });
});

describe('API keys are tenant-scoped too', () => {
  it('a key issued to B only ever sees B\'s data', async () => {
    const created = await send('post', B, '/api/api-keys', { name: 'ci', scope: 'read' });
    expect(created.status).toBe(201);
    const key = created.body.secret;
    const list = await request(app).get('/api/projects').set('X-API-Key', key);
    expect(list.status).toBe(200);
    const names = list.body.items.map((p) => p.name);
    expect(names).toContain('B Plans');
    expect(names).not.toContain('A Secret Roadmap');
    expect((await request(app).get(`/api/projects/${a.project.id}`).set('X-API-Key', key)).status).toBe(404);
    // read-only key cannot write, and cannot reach admin surfaces
    expect((await request(app).post('/api/projects').set('X-API-Key', key).send({ name: 'nope' })).status).toBe(403);
    expect((await request(app).get('/api/billing').set('X-API-Key', key)).status).toBe(403);
    expect((await request(app).get('/api/org/members').set('X-API-Key', key)).status).toBe(403);
  });
});

describe('malformed or hostile ids', () => {
  it.each(['not-an-id', '{"$ne":null}', '../etc/passwd'])('"%s" yields a clean 400, never a leak or a 500', async (id) => {
    const res = await get(B, `/api/projects/${encodeURIComponent(id)}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('operator syntax in query strings is inert: it is not parsed into a Mongo operator', async () => {
    const res = await get(B, '/api/tasks?projectId[$ne]=x&assigneeId[$exists]=true');
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain('A secret');
  });
});
