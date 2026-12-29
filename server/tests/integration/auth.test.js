import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { env } from '../../src/config/env.js';
import { sha256 } from '../../src/lib/crypto.js';
import { AuditLog, Membership, RefreshToken, Subscription, User } from '../../src/models/index.js';
import { auth, signup, startTestDb, stopTestDb } from '../helpers.js';

let app;
beforeAll(async () => {
  app = await startTestDb();
});
afterAll(stopTestDb);

describe('registration (FR-01, FR-05)', () => {
  it('creates the user, a new organization, an Owner membership, a Free subscription and an audit entry', async () => {
    const s = await signup(app, { name: 'Ada Lovelace', organizationName: 'Analytical Engines' });
    expect(s.org.name).toBe('Analytical Engines');

    const m = await Membership.findOne({ organizationId: s.org.id, userId: s.user.id });
    expect(m.role).toBe('Owner');
    const sub = await Subscription.findOne({ organizationId: s.org.id });
    expect(sub).toMatchObject({ planKey: 'free', status: 'ACTIVE' });
    expect(await AuditLog.countDocuments({ organizationId: s.org.id, action: 'org.created' })).toBe(1);
  });

  it('hashes passwords with bcrypt and never returns them', async () => {
    const s = await signup(app);
    const row = await User.findOne({ email: s.email });
    expect(row.passwordHash).toMatch(/^\$2[aby]\$/);
    expect(row.passwordHash).not.toContain(s.password);
    const me = await request(app).get('/api/auth/me').set(auth(s.token));
    expect(JSON.stringify(me.body)).not.toMatch(/passwordHash|\$2a\$/);
  });

  it('rejects duplicate emails regardless of case, and weak passwords', async () => {
    const s = await signup(app);
    const dup = await request(app).post('/api/auth/register').send({ name: 'Again', email: s.email.toUpperCase(), password: 'Passw0rd1' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('EMAIL_TAKEN');
    const weak = await request(app).post('/api/auth/register').send({ name: 'Weak One', email: 'weak@example.test', password: 'password' });
    expect(weak.status).toBe(400);
  });

  it('GET /auth/me reports role, permissions and plan', async () => {
    const s = await signup(app);
    const me = await request(app).get('/api/auth/me').set(auth(s.token));
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({ role: 'Owner', plan: { key: 'free' }, subscription: { status: 'ACTIVE' } });
    expect(me.body.permissions).toContain('billing:manage');
  });
});

describe('login, refresh and logout (FR-02, FR-03)', () => {
  it('logs in, sets an httpOnly refresh cookie, and rejects bad credentials identically', async () => {
    const s = await signup(app);
    const ok = await request(app).post('/api/auth/login').send({ email: s.email, password: s.password });
    expect(ok.status).toBe(200);
    expect(ok.body.accessToken).toBeTruthy();
    const cookie = ok.headers['set-cookie'].find((c) => c.startsWith('fs_rt='));
    expect(cookie).toMatch(/HttpOnly/i);

    const wrongPw = await request(app).post('/api/auth/login').send({ email: s.email, password: 'Wrong1234' });
    const noUser = await request(app).post('/api/auth/login').send({ email: 'ghost@example.test', password: 'Wrong1234' });
    expect(wrongPw.status).toBe(401);
    expect(noUser.status).toBe(401);
    expect(wrongPw.body.error.message).toBe(noUser.body.error.message); // no account enumeration
  });

  it('refreshes without re-login and rotates the refresh token', async () => {
    const s = await signup(app);
    const login = await request(app).post('/api/auth/login').send({ email: s.email, password: s.password });
    const first = login.body.refreshToken;
    const r1 = await request(app).post('/api/auth/refresh').send({ refreshToken: first });
    expect(r1.status).toBe(200);
    expect(r1.body.refreshToken).not.toBe(first);
    const me = await request(app).get('/api/auth/me').set(auth(r1.body.accessToken));
    expect(me.status).toBe(200);
  });

  it('detects refresh-token reuse and revokes the whole family', async () => {
    const s = await signup(app);
    const login = await request(app).post('/api/auth/login').send({ email: s.email, password: s.password });
    const old = login.body.refreshToken;
    const rotated = await request(app).post('/api/auth/refresh').send({ refreshToken: old });
    // pretend the rotation happened a while ago (outside the parallel-tab race window)
    const longAgo = new Date(Date.now() - 60_000);
    await RefreshToken.updateOne({ tokenHash: sha256(old) }, { revokedAt: longAgo, rotatedAt: longAgo });

    const replay = await request(app).post('/api/auth/refresh').send({ refreshToken: old });
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe('REFRESH_TOKEN_REUSED');
    const descendant = await request(app).post('/api/auth/refresh').send({ refreshToken: rotated.body.refreshToken });
    expect(descendant.status).toBe(401);
  });

  it('logout revokes the refresh token', async () => {
    const s = await signup(app);
    const login = await request(app).post('/api/auth/login').send({ email: s.email, password: s.password });
    await request(app).post('/api/auth/logout').send({ refreshToken: login.body.refreshToken }).expect(200);
    const res = await request(app).post('/api/auth/refresh').send({ refreshToken: login.body.refreshToken });
    expect(res.status).toBe(401);
  });

  it('expired access tokens are rejected with TOKEN_EXPIRED', async () => {
    const s = await signup(app);
    const expired = jwt.sign({ sub: s.user.id, typ: 'access' }, env.jwtSecret, { expiresIn: -10, issuer: 'flowsuite' });
    const res = await request(app).get('/api/projects').set(auth(expired));
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('TOKEN_EXPIRED');
  });

  it('a token signed with the wrong secret is rejected', async () => {
    const s = await signup(app);
    const forged = jwt.sign({ sub: s.user.id, typ: 'access' }, 'another-secret-another-secret-123456', { issuer: 'flowsuite' });
    const res = await request(app).get('/api/projects').set(auth(forged));
    expect(res.status).toBe(401);
  });
});

describe('failed-login rate limiting (FR-06)', () => {
  it('locks the account after repeated failures, even for the right password', async () => {
    const s = await signup(app);
    for (let i = 0; i < env.maxFailedLogins; i += 1) {
      await request(app).post('/api/auth/login').send({ email: s.email, password: 'Wrong1234' }).expect(401);
    }
    const locked = await request(app).post('/api/auth/login').send({ email: s.email, password: s.password });
    expect(locked.status).toBe(429);
    expect(locked.body.error.code).toBe('ACCOUNT_LOCKED');
    expect(locked.headers['retry-after']).toBeTruthy();
  });
});

describe('password reset (FR-04)', () => {
  it('issues a single-use link, sets the new password, and signs out other sessions', async () => {
    const s = await signup(app);
    const forgot = await request(app).post('/api/auth/forgot-password').send({ email: s.email });
    expect(forgot.status).toBe(200);
    const token = new URL(forgot.body.devResetUrl).searchParams.get('token');

    const weak = await request(app).post('/api/auth/reset-password').send({ token, password: 'short' });
    expect(weak.status).toBe(400);

    const ok = await request(app).post('/api/auth/reset-password').send({ token, password: 'BrandNew123' });
    expect(ok.status).toBe(200);
    const again = await request(app).post('/api/auth/reset-password').send({ token, password: 'Another123' });
    expect(again.status).toBe(400);
    expect(again.body.error.code).toBe('INVALID_RESET_TOKEN');

    await request(app).post('/api/auth/login').send({ email: s.email, password: s.password }).expect(401);
    await request(app).post('/api/auth/login').send({ email: s.email, password: 'BrandNew123' }).expect(200);
    await request(app).post('/api/auth/refresh').send({ refreshToken: s.refreshToken }).expect(401);
  });

  it('answers the same for unknown emails (no enumeration)', async () => {
    const res = await request(app).post('/api/auth/forgot-password').send({ email: 'nobody@example.test' });
    expect(res.status).toBe(200);
    expect(res.body.devResetUrl).toBeUndefined();
  });

  it('rejects a made-up token', async () => {
    const res = await request(app).post('/api/auth/reset-password').send({ token: 'x'.repeat(40), password: 'BrandNew123' });
    expect(res.status).toBe(400);
  });
});
