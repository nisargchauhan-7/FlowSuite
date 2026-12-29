import { env } from '../config/env.js';
import { permissionsFor } from '../config/permissions.js';
import { issueRefreshToken, signAccessToken } from './tokens.js';

export const REFRESH_COOKIE = 'fs_rt';

const cookieOptions = () => ({
  httpOnly: true,
  sameSite: 'lax',
  secure: env.cookieSecure,
  path: '/api/auth',
  maxAge: env.refreshTtlDays * 86400000,
});

export const setRefreshCookie = (res, raw) => res.cookie(REFRESH_COOKIE, raw, cookieOptions());
export const clearRefreshCookie = (res) => res.clearCookie(REFRESH_COOKIE, { ...cookieOptions(), maxAge: undefined });

export const clientMeta = (req) => ({ ip: req.ip, userAgent: req.headers['user-agent'] });

// Issues an access token + a rotated refresh token and sets the httpOnly refresh cookie.
export async function startSession(req, res, user, { raw: existingRaw } = {}) {
  let raw = existingRaw;
  if (!raw) ({ raw } = await issueRefreshToken(user, clientMeta(req)));
  setRefreshCookie(res, raw);
  return { accessToken: signAccessToken(user._id), refreshToken: raw, expiresInSeconds: env.accessTtlMin * 60 };
}

export const publicUser = (u) => ({
  id: String(u._id), name: u.name, email: u.email,
  emailVerified: Boolean(u.emailVerifiedAt), twoFactorEnabled: Boolean(u.twoFactor?.enabled),
});

// Shape returned by /auth/me and after login: everything the SPA needs to render the right UI.
// The frontend uses `permissions` only to hide controls; the server still enforces every one.
export function buildSession({ user, org, role, billing }) {
  if (!org) return { user: publicUser(user), organization: null, role: null, permissions: [], plan: null, subscription: null };
  const { plan, effective, subscription } = billing;
  return {
    user: publicUser(user),
    organization: { id: String(org._id), name: org.name, slug: org.slug },
    role,
    permissions: permissionsFor(role),
    plan: {
      key: plan.key,
      name: plan.name,
      limits: plan.limits,
      entitlements: plan.entitlements,
    },
    subscription: {
      status: effective.status,
      inGrace: effective.inGrace,
      graceEndsAt: subscription?.graceEndsAt ?? null,
      currentPeriodEnd: subscription?.currentPeriodEnd ?? null,
      cancelAtPeriodEnd: Boolean(subscription?.cancelAtPeriodEnd),
    },
  };
}
