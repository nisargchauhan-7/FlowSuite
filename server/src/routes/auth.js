import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import QRCode from 'qrcode';
import { z } from 'zod';
import { env } from '../config/env.js';
import { badRequest, conflict, notFound, tooMany, unauthorized } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { open, seal } from '../lib/secretBox.js';
import { generateRecoveryCodes, generateSecret, otpauthUrl, verifyTotp } from '../lib/totp.js';
import { randomToken, sha256, slugify } from '../lib/crypto.js';
import { createRoutes } from '../lib/routes.js';
import { objectId } from '../lib/pagination.js';
import { EmailVerification, Membership, Organization, PasswordReset, RefreshToken, Subscription, User } from '../models/index.js';
import { audit, SYSTEM_ACTOR } from '../services/audit.js';
import { resetPassword as resetPasswordEmail } from '../services/emailTemplates.js';
import { sendMailInBackground } from '../services/mailer.js';
import { buildSession, clearRefreshCookie, clientMeta, REFRESH_COOKIE, startSession } from '../services/session.js';
import { sendVerification } from '../services/verification.js';
import { membershipForUser } from '../services/tenantResolver.js';
import { revokeAllForUser, revokeRefreshToken, rotateRefreshToken } from '../services/tokens.js';

const r = createRoutes('/auth', 'Auth');

const email = z.string().trim().toLowerCase().email('Enter a valid email address').max(200);
const password = z
  .string()
  .min(8, 'Use at least 8 characters')
  .max(128)
  .regex(/[A-Za-z]/, 'Include at least one letter')
  .regex(/\d/, 'Include at least one number');

const registerBody = z
  .object({
    name: z.string().trim().min(2, 'Enter your name').max(80),
    email,
    password,
    organizationName: z.string().trim().min(2).max(80).optional(),
  })
  .strict();
const loginBody = z.object({ email, password: z.string().min(1).max(128) }).strict();
const refreshBody = z.object({ refreshToken: z.string().max(200).optional() }).strict().optional().default({});
const forgotBody = z.object({ email }).strict();
const resetBody = z.object({ token: z.string().min(20).max(200), password }).strict();
const changePasswordBody = z.object({ currentPassword: z.string().min(1).max(128), newPassword: password }).strict();
const profileBody = z.object({ name: z.string().trim().min(2).max(80) }).strict();
const idParams = z.object({ id: objectId });
const verifyBody = z.object({ token: z.string().min(20).max(200) }).strict();
const codeBody = z.object({ code: z.string().trim().min(6).max(12) }).strict();
const disableBody = z.object({ password: z.string().min(1).max(128), code: z.string().trim().min(6).max(12) }).strict();
const challengeBody = z.object({ challengeToken: z.string().min(20).max(2000), code: z.string().trim().min(6).max(12) }).strict();

// Constant-time-ish login: unknown emails still pay for a bcrypt compare.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password-1', env.bcryptRounds);

const CHALLENGE_TTL = '5m';
const signChallenge = (userId) => jwt.sign({ sub: String(userId), typ: '2fa' }, env.jwtSecret, { expiresIn: CHALLENGE_TTL, issuer: 'flowsuite' });

function assertNotLocked(user, res) {
  if (user?.lockUntil && user.lockUntil > new Date()) {
    const retryAfterSeconds = Math.ceil((user.lockUntil - Date.now()) / 1000);
    res.setHeader('Retry-After', String(retryAfterSeconds));
    throw tooMany('ACCOUNT_LOCKED', `Too many failed attempts. Try again in ${Math.ceil(retryAfterSeconds / 60)} minute(s).`, { retryAfterSeconds });
  }
}

// Counts a failed password OR failed 2FA code toward the same lockout.
async function registerFailedAttempt(user, req) {
  const updated = await User.findOneAndUpdate({ _id: user._id }, { $inc: { failedLogins: 1 } }, { new: true });
  if (updated.failedLogins >= env.maxFailedLogins) {
    await User.updateOne({ _id: user._id }, { failedLogins: 0, lockUntil: new Date(Date.now() + env.lockMinutes * 60000) });
    const membership = await membershipForUser(user._id);
    if (membership) {
      await audit(
        { organizationId: membership.organizationId, actor: SYSTEM_ACTOR, ip: req.ip },
        { action: 'user.locked', targetType: 'user', targetId: user._id, targetLabel: user.email, metadata: { minutes: env.lockMinutes } },
      );
    }
  }
}

const recoveryHash = (code) => sha256(String(code).trim().toLowerCase());

// Checks a 6-digit authenticator code or a one-time recovery code. Codes cannot be replayed.
async function checkSecondFactor(user, rawCode) {
  const code = String(rawCode).trim();
  if (/^\d{6}$/.test(code.replace(/\s/g, ''))) {
    const step = verifyTotp(open(user.twoFactor.secretEnc), code, { lastStep: user.twoFactor.lastStep });
    if (!step) return null;
    const won = await User.updateOne({ _id: user._id, 'twoFactor.lastStep': { $lt: step } }, { $set: { 'twoFactor.lastStep': step } });
    return won.modifiedCount === 1 ? { method: 'totp' } : null;
  }
  const hash = recoveryHash(code);
  if (!user.twoFactor.recoveryHashes.includes(hash)) return null;
  const used = await User.updateOne({ _id: user._id, 'twoFactor.recoveryHashes': hash }, { $pull: { 'twoFactor.recoveryHashes': hash } });
  return used.modifiedCount === 1 ? { method: 'recovery' } : null;
}

const refreshFrom = (req, body) => req.cookies?.[REFRESH_COOKIE] || body?.refreshToken;

// ------------------------------------------------------------------ register (FR-01, FR-05)
r.post('/register', { summary: 'Register an account and create its organization (caller becomes Owner)', auth: 'public', body: registerBody, status: 201 }, async (req, res) => {
  const { name, email: mail, password: pw, organizationName } = req.valid.body;
  if (await User.exists({ email: mail })) throw conflict('EMAIL_TAKEN', 'An account with this email already exists');

  const user = await User.create({ name, email: mail, passwordHash: await bcrypt.hash(pw, env.bcryptRounds) });
  const orgName = organizationName || `${name.split(' ')[0]}'s Workspace`;
  let org;
  try {
    org = await Organization.create({
      name: orgName,
      slug: `${slugify(orgName)}-${crypto.randomBytes(3).toString('hex')}`,
      ownerId: user._id,
    });
    await Membership.create({ organizationId: org._id, userId: user._id, role: 'Owner' });
    await Subscription.create({ organizationId: org._id, planKey: 'free', status: 'ACTIVE', provider: 'none' });
    await audit(
      { organizationId: org._id, actor: { id: user._id, type: 'user', name: user.name, email: user.email }, ip: req.ip },
      { action: 'org.created', targetType: 'organization', targetId: org._id, targetLabel: org.name },
    );
  } catch (err) {
    // No multi-document transactions on a standalone MongoDB: undo by hand.
    if (org) {
      await Membership.deleteMany({ organizationId: org._id });
      await Subscription.deleteMany({ organizationId: org._id });
      await Organization.deleteOne({ _id: org._id });
    }
    await User.deleteOne({ _id: user._id });
    throw err;
  }

  const verifyUrl = await sendVerification(user);
  const tokens = await startSession(req, res, user);
  res.status(201).json({
    ...tokens,
    organization: { id: String(org._id), name: org.name },
    user: { id: String(user._id), name: user.name, email: user.email },
    ...(env.exposeDevLinks ? { devVerifyUrl: verifyUrl } : {}),
  });
});

// ------------------------------------------------------------------ login (FR-02, FR-06)
r.post('/login', { summary: 'Log in; returns a short-lived access token and sets a rotating refresh token. If two-factor is on, returns a challenge to complete at /auth/2fa/verify.', auth: 'public', body: loginBody }, async (req, res) => {
  const { email: mail, password: pw } = req.valid.body;
  const user = await User.findOne({ email: mail });
  assertNotLocked(user, res);

  const ok = await bcrypt.compare(pw, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok) {
    if (user) await registerFailedAttempt(user, req);
    throw unauthorized('INVALID_CREDENTIALS', 'Incorrect email or password');
  }

  if (user.twoFactor?.enabled) {
    // Password was right; the session only starts once the second factor passes.
    return res.json({ twoFactorRequired: true, challengeToken: signChallenge(user._id) });
  }
  await User.updateOne({ _id: user._id }, { failedLogins: 0, lockUntil: null, lastLoginAt: new Date() });
  res.json(await startSession(req, res, user));
});

// ------------------------------------------------------------------ refresh (FR-03)
r.post('/refresh', { summary: 'Exchange the refresh token (cookie or body) for a new access token; rotates the refresh token', auth: 'public', body: refreshBody }, async (req, res) => {
  const { user, raw } = await rotateRefreshToken(refreshFrom(req, req.valid.body), clientMeta(req));
  res.json(await startSession(req, res, user, { raw }));
});

r.post('/logout', { summary: 'Revoke the current refresh token and clear the cookie', auth: 'public', body: refreshBody }, async (req, res) => {
  await revokeRefreshToken(refreshFrom(req, req.valid.body));
  clearRefreshCookie(res);
  res.json({ ok: true });
});

r.post('/logout-all', { summary: 'Sign out of every device', auth: 'user-no-org' }, async (req, res) => {
  await revokeAllForUser(req.auth.user._id);
  clearRefreshCookie(res);
  res.json({ ok: true });
});

// ------------------------------------------------------------------ password reset (FR-04)
r.post('/forgot-password', { summary: 'Request a password reset link (always answers 200 to avoid account enumeration)', auth: 'public', body: forgotBody }, async (req, res) => {
  const user = await User.findOne({ email: req.valid.body.email });
  let link;
  if (user) {
    const raw = randomToken(32);
    await PasswordReset.create({ userId: user._id, tokenHash: sha256(raw), expiresAt: new Date(Date.now() + env.resetTtlMin * 60000) });
    link = `${env.appUrl}/reset-password?token=${raw}`;
    sendMailInBackground({ to: user.email, ...resetPasswordEmail({ name: user.name.split(' ')[0], url: link }) });
    logger.debug('password reset link created', { userId: String(user._id) });
  }
  res.json({
    message: 'If an account exists for that email, a reset link has been generated.',
    ...(link && env.exposeDevLinks ? { devResetUrl: link } : {}),
  });
});

r.post('/reset-password', { summary: 'Set a new password using a single-use, time-limited reset token', auth: 'public', body: resetBody }, async (req, res) => {
  const { token, password: pw } = req.valid.body;
  const reset = await PasswordReset.findOneAndUpdate(
    { tokenHash: sha256(token), usedAt: null, expiresAt: { $gt: new Date() } },
    { usedAt: new Date() },
  );
  if (!reset) throw badRequest('INVALID_RESET_TOKEN', 'This reset link is invalid or has expired. Request a new one.');

  const user = await User.findById(reset.userId);
  if (!user) throw badRequest('INVALID_RESET_TOKEN', 'This reset link is invalid or has expired. Request a new one.');
  user.passwordHash = await bcrypt.hash(pw, env.bcryptRounds);
  user.passwordChangedAt = new Date();
  user.failedLogins = 0;
  user.lockUntil = null;
  await user.save();
  await revokeAllForUser(user._id);

  const membership = await membershipForUser(user._id);
  if (membership) {
    await audit(
      { organizationId: membership.organizationId, actor: { id: user._id, type: 'user', name: user.name, email: user.email }, ip: req.ip },
      { action: 'user.password_reset', targetType: 'user', targetId: user._id, targetLabel: user.email },
    );
  }
  clearRefreshCookie(res);
  res.json({ ok: true });
});

// ------------------------------------------------------------------ email verification
r.post('/verify-email', { summary: 'Confirm an email address using the single-use link that was emailed', auth: 'public', body: verifyBody }, async (req, res) => {
  const row = await EmailVerification.findOneAndUpdate(
    { tokenHash: sha256(req.valid.body.token), usedAt: null, expiresAt: { $gt: new Date() } },
    { usedAt: new Date() },
  );
  if (!row) throw badRequest('INVALID_VERIFY_TOKEN', 'This confirmation link is invalid or has expired. Request a new one from your account.');
  await User.updateOne({ _id: row.userId, emailVerifiedAt: null }, { emailVerifiedAt: new Date() });
  res.json({ ok: true });
});

r.post('/resend-verification', { summary: 'Send a new confirmation email', auth: 'user-no-org' }, async (req, res) => {
  const { user } = req.auth;
  if (user.emailVerifiedAt) return res.json({ ok: true, alreadyVerified: true });
  const url = await sendVerification(user);
  res.json({ ok: true, ...(env.exposeDevLinks ? { devVerifyUrl: url } : {}) });
});

// ------------------------------------------------------------------ two-factor sign-in (TOTP)
r.post('/2fa/setup', { summary: 'Start two-factor setup: returns the secret and a QR code for an authenticator app', auth: 'user-no-org' }, async (req, res) => {
  const { user } = req.auth;
  if (user.twoFactor?.enabled) throw conflict('TWO_FACTOR_ALREADY_ENABLED', 'Two-factor sign-in is already on. Turn it off first to set it up again.');
  const secret = generateSecret();
  await User.updateOne({ _id: user._id }, { $set: { 'twoFactor.pendingSecretEnc': seal(secret) } });
  const url = otpauthUrl({ secret, account: user.email });
  const qrDataUrl = await QRCode.toDataURL(url, { margin: 1, width: 224, color: { dark: '#1c1d20', light: '#f2f4f1' } });
  res.json({ secret, otpauthUrl: url, qrDataUrl });
});

r.post('/2fa/enable', { summary: 'Confirm setup with a code from the app; returns one-time recovery codes (shown once)', auth: 'user-no-org', body: codeBody }, async (req, res) => {
  const { user } = req.auth;
  if (user.twoFactor?.enabled) throw conflict('TWO_FACTOR_ALREADY_ENABLED', 'Two-factor sign-in is already on');
  if (!user.twoFactor?.pendingSecretEnc) throw badRequest('NO_PENDING_SETUP', 'Start the setup again to get a new QR code');
  const step = verifyTotp(open(user.twoFactor.pendingSecretEnc), req.valid.body.code);
  if (!step) throw badRequest('INVALID_2FA_CODE', 'That code is not correct. Check the time on your phone and try the newest code.');
  const recoveryCodes = generateRecoveryCodes();
  await User.updateOne({ _id: user._id }, {
    $set: {
      'twoFactor.enabled': true, 'twoFactor.secretEnc': user.twoFactor.pendingSecretEnc, 'twoFactor.lastStep': step,
      'twoFactor.recoveryHashes': recoveryCodes.map(recoveryHash), 'twoFactor.enabledAt': new Date(),
    },
    $unset: { 'twoFactor.pendingSecretEnc': 1 },
  });
  if (req.auth.org) {
    await audit({ organizationId: req.auth.org._id, actor: req.actor, ip: req.ip }, { action: 'user.2fa_enabled', targetType: 'user', targetId: user._id, targetLabel: user.email });
  }
  res.json({ ok: true, recoveryCodes });
});

r.post('/2fa/disable', { summary: 'Turn two-factor sign-in off (needs your password and a current code or recovery code)', auth: 'user-no-org', body: disableBody }, async (req, res) => {
  const { user } = req.auth;
  if (!user.twoFactor?.enabled) throw badRequest('TWO_FACTOR_OFF', 'Two-factor sign-in is not turned on');
  if (!(await bcrypt.compare(req.valid.body.password, user.passwordHash))) throw badRequest('WRONG_PASSWORD', 'Your password is incorrect');
  if (!(await checkSecondFactor(user, req.valid.body.code))) throw badRequest('INVALID_2FA_CODE', 'That code is not correct');
  await User.updateOne({ _id: user._id }, { $set: { 'twoFactor.enabled': false, 'twoFactor.recoveryHashes': [], 'twoFactor.lastStep': 0 }, $unset: { 'twoFactor.secretEnc': 1, 'twoFactor.pendingSecretEnc': 1, 'twoFactor.enabledAt': 1 } });
  if (req.auth.org) {
    await audit({ organizationId: req.auth.org._id, actor: req.actor, ip: req.ip }, { action: 'user.2fa_disabled', targetType: 'user', targetId: user._id, targetLabel: user.email });
  }
  res.json({ ok: true });
});

r.post('/2fa/verify', { summary: 'Finish a two-factor sign-in with an authenticator code or a recovery code', auth: 'public', body: challengeBody }, async (req, res) => {
  const { challengeToken, code } = req.valid.body;
  let payload;
  try {
    payload = jwt.verify(challengeToken, env.jwtSecret, { issuer: 'flowsuite' });
    if (payload.typ !== '2fa') throw new Error('wrong token type');
  } catch {
    throw unauthorized('INVALID_CHALLENGE', 'This sign-in step expired. Enter your password again.');
  }
  const user = await User.findById(payload.sub);
  if (!user?.twoFactor?.enabled) throw unauthorized('INVALID_CHALLENGE', 'This sign-in step expired. Enter your password again.');
  assertNotLocked(user, res);

  const result = await checkSecondFactor(user, code);
  if (!result) {
    await registerFailedAttempt(user, req);
    throw unauthorized('INVALID_2FA_CODE', 'That code is not correct. Try the newest code, or use a recovery code.');
  }
  await User.updateOne({ _id: user._id }, { failedLogins: 0, lockUntil: null, lastLoginAt: new Date() });
  const tokens = await startSession(req, res, user);
  const left = result.method === 'recovery' ? user.twoFactor.recoveryHashes.length - 1 : undefined;
  res.json({ ...tokens, ...(left !== undefined ? { recoveryCodesLeft: left } : {}) });
});

// ------------------------------------------------------------------ self-service
r.get('/me', { summary: 'Current user, organization, role, permissions and effective plan', auth: 'user-no-org' }, async (req, res) => {
  const { user, org, role, billing } = req.auth;
  res.json(buildSession({ user, org, role, billing }));
});

r.patch('/me', { summary: 'Update your display name', auth: 'user-no-org', body: profileBody }, async (req, res) => {
  req.auth.user.name = req.valid.body.name;
  await req.auth.user.save();
  res.json({ user: { id: String(req.auth.user._id), name: req.auth.user.name, email: req.auth.user.email } });
});

r.post('/change-password', { summary: 'Change your password (signs out all other sessions)', auth: 'user-no-org', body: changePasswordBody }, async (req, res) => {
  const { currentPassword, newPassword } = req.valid.body;
  const { user } = req.auth;
  if (!(await bcrypt.compare(currentPassword, user.passwordHash))) throw badRequest('WRONG_PASSWORD', 'Your current password is incorrect');
  user.passwordHash = await bcrypt.hash(newPassword, env.bcryptRounds);
  user.passwordChangedAt = new Date();
  await user.save();
  await revokeAllForUser(user._id);
  if (req.auth.org) {
    await audit(
      { organizationId: req.auth.org._id, actor: req.actor, ip: req.ip },
      { action: 'user.password_changed', targetType: 'user', targetId: user._id, targetLabel: user.email },
    );
  }
  const tokens = await startSession(req, res, user);
  res.json({ ok: true, ...tokens });
});

r.get('/sessions', { summary: 'List your active sessions (devices)', auth: 'user-no-org' }, async (req, res) => {
  const currentHash = req.cookies?.[REFRESH_COOKIE] ? sha256(req.cookies[REFRESH_COOKIE]) : null;
  const rows = await RefreshToken.find({ userId: req.auth.user._id, revokedAt: null, expiresAt: { $gt: new Date() } }).sort({ lastUsedAt: -1 });
  res.json({
    items: rows.map((t) => ({
      id: String(t._id),
      userAgent: t.userAgent || 'Unknown device',
      ip: t.ip,
      createdAt: t.createdAt,
      lastUsedAt: t.lastUsedAt,
      current: currentHash === t.tokenHash,
    })),
  });
});

r.delete('/sessions/:id', { summary: 'Sign out one session', auth: 'user-no-org', params: idParams }, async (req, res) => {
  const t = await RefreshToken.findOne({ _id: req.valid.params.id, userId: req.auth.user._id });
  if (!t) throw notFound('Session');
  await RefreshToken.updateMany({ familyId: t.familyId, userId: req.auth.user._id, revokedAt: null }, { revokedAt: new Date() });
  res.json({ ok: true });
});

export default r;
