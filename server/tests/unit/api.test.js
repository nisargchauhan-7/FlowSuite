import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { buildOpenApi } from '../../src/lib/openapi.js';
import { registry } from '../../src/lib/routes.js';
import { toCsv } from '../../src/lib/csv.js';
import { createApp } from '../../src/app.js';

const app = createApp();

// These requests are all rejected before any database access, so they run without MongoDB.
describe('error contract (PRD 8.3)', () => {
  it('unknown routes return the standard error envelope', async () => {
    const res = await request(app).get('/api/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body.error).toMatchObject({ code: 'ROUTE_NOT_FOUND', status: 404 });
    expect(res.body.error.requestId).toBeTruthy();
  });

  it('every protected endpoint rejects anonymous requests with 401', async () => {
    for (const [method, url] of [['get', '/api/projects'], ['get', '/api/tasks'], ['get', '/api/customers'], ['get', '/api/usage'], ['get', '/api/audit'], ['get', '/api/billing'], ['post', '/api/org/invites'], ['get', '/api/auth/me']]) {
      const res = await request(app)[method](url);
      expect(res.status, `${method} ${url}`).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
    }
  });

  it('rejects forged / garbage tokens', async () => {
    const res = await request(app).get('/api/projects').set('Authorization', 'Bearer not.a.jwt');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_TOKEN');
  });

  it('validates input and explains each problem', async () => {
    const res = await request(app).post('/api/auth/register').send({ name: 'A', email: 'nope', password: 'short' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    const paths = [...new Set(res.body.error.details.map((d) => d.path))].sort();
    expect(paths).toEqual(['email', 'name', 'password']);
  });

  it('rejects unknown fields so clients cannot mass-assign role or organizationId', async () => {
    const res = await request(app).post('/api/auth/register').send({ name: 'Eve Evil', email: 'eve@example.com', password: 'Passw0rd1', role: 'Owner', organizationId: '64b000000000000000000000' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('malformed JSON is a 400, not a stack trace', async () => {
    const res = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{"email": ');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
    expect(JSON.stringify(res.body)).not.toMatch(/at .*\.js/);
  });

  it('NoSQL operator payloads never get through as objects', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: { $gt: '' }, password: { $gt: '' } });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('sets security headers and hides the framework', async () => {
    const res = await request(app).get('/api/does-not-exist');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });
});

describe('API documentation matches the implementation by construction (PRD 9.8)', () => {
  const spec = buildOpenApi();

  it('serves the spec and Swagger UI', async () => {
    const json = await request(app).get('/api/openapi.json');
    expect(json.status).toBe(200);
    expect(json.body.openapi).toBe('3.0.3');
    const ui = await request(app).get('/api/docs/').redirects(1);
    expect(ui.status).toBe(200);
  });

  it('documents every registered route', () => {
    const documented = Object.entries(spec.paths).flatMap(([p, ops]) => Object.keys(ops).map((m) => `${m} ${p}`));
    expect(documented).toHaveLength(registry.length);
    for (const r of registry) {
      const p = `/api${r.path}`.replace(/\/$/, '').replace(/:([A-Za-z]+)/g, '{$1}');
      expect(spec.paths[p]?.[r.method], `${r.method} ${p}`).toBeDefined();
    }
  });

  it('documents request bodies, security and required roles', () => {
    expect(spec.paths['/api/projects'].post.requestBody.content['application/json'].schema.properties.name).toBeDefined();
    expect(spec.paths['/api/projects'].post['x-permission'].roles).toContain('Manager');
    expect(spec.paths['/api/auth/login'].post.security).toEqual([]);
    expect(spec.paths['/api/projects'].get.security.length).toBeGreaterThan(0);
    expect(spec.paths['/api/analytics'].get['x-entitlement']).toBe('ADVANCED_ANALYTICS');
  });
});

// Guard rail: a new endpoint cannot ship without an explicit authorization decision.
describe('every endpoint makes an explicit access-control decision', () => {
  const SELF_SERVICE = new Set([
    'get /org', 'get /billing/plans', 'get /notifications', 'post /notifications/read-all', 'post /notifications/:id/read',
    'get /auth/me', 'patch /auth/me', 'post /auth/logout-all', 'post /auth/change-password', 'get /auth/sessions', 'delete /auth/sessions/:id',
    'post /org',
    'post /auth/resend-verification', 'post /auth/2fa/setup', 'post /auth/2fa/enable', 'post /auth/2fa/disable',
    'get /events', // live-update stream: any signed-in person, data is refetched through permission-checked routes
  ]);

  const key = (r) => `${r.method} ${r.path.length > 1 ? r.path.replace(/\/$/, '') : r.path}`;

  it('non-public routes declare a permission or are on the self-service list', () => {
    const missing = registry.filter((r) => r.auth !== 'public' && !r.perm && !SELF_SERVICE.has(key(r))).map(key);
    expect(missing).toEqual([]);
  });

  it('routes reachable with an API key always declare a permission', () => {
    const open = registry.filter((r) => r.auth === 'any' && !r.perm).map((r) => `${r.method} ${r.path}`);
    expect(open).toEqual([]);
  });

  it('public routes are exactly the auth, invite-preview, health, webhook and crash-report endpoints', () => {
    const pub = registry.filter((r) => r.auth === 'public').map(key).sort();
    expect(pub).toEqual([
      'get /health', 'get /invites/:token', 'post /auth/forgot-password', 'post /auth/login', 'post /auth/logout', 'post /auth/refresh',
      'post /auth/register', 'post /auth/reset-password', 'post /billing/webhook', 'post /invites/:token/accept',
      'post /auth/2fa/verify', 'post /auth/verify-email', 'post /client-errors',
    ].sort());
  });
});

describe('csv export', () => {
  it('quotes values and neutralises spreadsheet formulas', () => {
    const csv = toCsv([{ label: 'A', value: (r) => r.a }, { label: 'B', value: (r) => r.b }], [{ a: '=SUM(A1:A9)', b: 'he said "hi", ok' }, { a: '+cmd|calc', b: null }]);
    expect(csv.split('\n')[1]).toBe(`'=SUM(A1:A9),"he said ""hi"", ok"`);
    expect(csv.split('\n')[2]).toBe(`'+cmd|calc,`);
  });
});
