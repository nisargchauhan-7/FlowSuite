import mongoose from 'mongoose';
import request from 'supertest';
import { expect } from 'vitest';
import { createApp } from '../src/app.js';
import { connectDb, disconnectDb } from '../src/db/connect.js';
import { Subscription } from '../src/models/index.js';
import { ensurePlans } from '../src/services/entitlements.js';

let memoryServer;

// Integration tests need a real MongoDB. In CI a service container supplies MONGO_TEST_URI;
// locally mongodb-memory-server downloads a mongod binary on first use.
export async function startTestDb() {
  let uri = process.env.MONGO_TEST_URI;
  if (!uri) {
    try {
      const { MongoMemoryServer } = await import('mongodb-memory-server');
      memoryServer = await MongoMemoryServer.create();
      uri = memoryServer.getUri('flowsuite_test');
    } catch (e) {
      throw new Error(`No MongoDB available for integration tests. Set MONGO_TEST_URI (e.g. mongodb://127.0.0.1:27017/flowsuite_test) or allow mongodb-memory-server to download mongod.\n${e.message}`);
    }
  }
  await connectDb(uri);
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(mongoose.models).map((m) => m.init())); // unique indexes must exist
  await ensurePlans();
  return createApp();
}

export async function stopTestDb() {
  await mongoose.connection.dropDatabase();
  await disconnectDb();
  await memoryServer?.stop();
}

let counter = 0;
export const auth = (token) => ({ Authorization: `Bearer ${token}` });

export async function signup(app, overrides = {}) {
  counter += 1;
  const body = { name: `Test User ${counter}`, email: `user${counter}.${Date.now()}@example.test`, password: 'Passw0rd1', ...overrides };
  const res = await request(app).post('/api/auth/register').send(body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return { token: res.body.accessToken, refreshToken: res.body.refreshToken, user: res.body.user, org: res.body.organization, email: body.email, password: body.password };
}

export const tokenFromUrl = (url) => new URL(url).searchParams.get('token');

// Owner invites someone, they accept. Returns their session.
export async function addMember(app, owner, role = 'Member', overrides = {}) {
  counter += 1;
  const email = overrides.email || `member${counter}.${Date.now()}@example.test`;
  const inv = await request(app).post('/api/org/invites').set(auth(owner.token)).send({ email, role });
  expect(inv.status, JSON.stringify(inv.body)).toBe(201);
  const res = await request(app).post(`/api/invites/${tokenFromUrl(inv.body.inviteUrl)}/accept`).send({ name: `Invited ${role} ${counter}`, password: 'Passw0rd1' });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return { token: res.body.accessToken, user: res.body.user, email, role, password: 'Passw0rd1' };
}

export const setPlan = (orgId, planKey, extra = {}) =>
  Subscription.updateOne(
    { organizationId: orgId },
    { planKey, status: 'ACTIVE', provider: 'sandbox', graceEndsAt: null, currentPeriodEnd: new Date(Date.now() + 30 * 86400000), ...extra },
  );

export const create = {
  project: async (app, who, body = {}) => {
    const res = await request(app).post('/api/projects').set(auth(who.token)).send({ name: 'Project X', ...body });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body;
  },
  task: async (app, who, projectId, body = {}) => {
    const res = await request(app).post('/api/tasks').set(auth(who.token)).send({ projectId, title: 'Task X', ...body });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body;
  },
  customer: async (app, who, body = {}) => {
    const res = await request(app).post('/api/customers').set(auth(who.token)).send({ name: 'Customer X', ...body });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body;
  },
};
