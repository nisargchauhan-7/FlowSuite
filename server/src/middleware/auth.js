import { PERMISSIONS, can } from '../config/permissions.js';
import { forbidden, unauthorized, upgradeRequired } from '../lib/errors.js';
import { sha256 } from '../lib/crypto.js';
import { Organization, User } from '../models/index.js';
import { hasEntitlement, planThatGrants, resolveOrgPlan } from '../services/entitlements.js';
import { apiKeyByHash, membershipForUser } from '../services/tenantResolver.js';
import { verifyAccessToken } from '../services/tokens.js';
import { ENTITLEMENTS } from '../config/plans.js';
import { ApiKey } from '../models/index.js';

const KEY_PREFIX = 'fsk_';

function extractCredential(req) {
  const header = req.headers.authorization || '';
  const raw = req.headers['x-api-key'] || (header.startsWith('Bearer ') ? header.slice(7).trim() : '');
  return raw ? String(raw) : null;
}

// ---------------------------------------------------------------------------
// authenticate answers the first three questions of PRD §4.1 for every request:
//   1. Who is the authenticated user (or API key)?
//   2. Which organization do they belong to?   (resolved from the DB, never from the token)
//   3. What is that organization's effective plan?
// The role is read fresh on every request, so a role change or removal applies immediately.
//
//   human: reject API keys (self-service endpoints)
//   requireOrg: false lets a signed-in user with no workspace through (create-workspace flow)
// ---------------------------------------------------------------------------
export const authenticate =
  ({ human = false, requireOrg = true } = {}) =>
  async (req, _res, next) => {
    const credential = extractCredential(req);
    if (!credential) throw unauthorized('UNAUTHENTICATED', 'Sign in to continue');

    if (credential.startsWith(KEY_PREFIX)) {
      if (human) throw forbidden('HUMAN_ONLY', 'This endpoint cannot be used with an API key');
      return authenticateApiKey(req, credential, next);
    }

    let payload;
    try {
      payload = verifyAccessToken(credential);
    } catch (e) {
      throw unauthorized(
        e?.name === 'TokenExpiredError' ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN',
        e?.name === 'TokenExpiredError' ? 'Your session expired' : 'Invalid authentication token',
      );
    }

    const user = await User.findById(payload.sub);
    if (!user) throw unauthorized('INVALID_TOKEN', 'Invalid authentication token');

    const membership = await membershipForUser(user._id);
    if (!membership) {
      if (requireOrg) throw forbidden('NO_ORGANIZATION', 'You are not a member of any workspace');
      req.auth = { via: 'jwt', user, membership: null, org: null, role: null, billing: null };
      req.actor = { id: user._id, type: 'user', name: user.name, email: user.email };
      return next();
    }

    const org = await Organization.findById(membership.organizationId);
    if (!org) throw forbidden('NO_ORGANIZATION', 'Your workspace no longer exists');
    const billing = await resolveOrgPlan(org._id);

    req.auth = { via: 'jwt', user, membership, org, role: membership.role, billing };
    req.actor = { id: user._id, type: 'user', name: user.name, email: user.email };
    next();
  };

async function authenticateApiKey(req, credential, next) {
  const key = await apiKeyByHash(sha256(credential));
  if (!key || key.revokedAt) throw unauthorized('INVALID_API_KEY', 'Invalid or revoked API key');

  const org = await Organization.findById(key.organizationId);
  if (!org) throw unauthorized('INVALID_API_KEY', 'Invalid or revoked API key');
  const billing = await resolveOrgPlan(org._id);
  if (!hasEntitlement(billing.plan, ENTITLEMENTS.API_ACCESS)) {
    throw upgradeRequired('FEATURE_LOCKED', 'API access is not included in your current plan', {
      entitlement: ENTITLEMENTS.API_ACCESS,
      requiredPlan: planThatGrants(billing.plans, ENTITLEMENTS.API_ACCESS)?.key ?? null,
    });
  }

  // Throttled "last used" stamp; best effort.
  if (!key.lastUsedAt || Date.now() - key.lastUsedAt.getTime() > 60_000) {
    ApiKey.updateOne({ _id: key._id, organizationId: key.organizationId }, { lastUsedAt: new Date() }).catch(() => {});
  }

  req.auth = {
    via: 'apikey',
    apiKey: key,
    user: null,
    membership: null,
    org,
    role: key.scope === 'write' ? 'ApiWrite' : 'ApiRead',
    billing,
  };
  req.actor = { id: key.createdBy, type: 'apikey', name: `API key "${key.name}"`, email: null };
  next();
}

// Question 4 of PRD §4.1: does this role permit this specific action?
export const requirePermission = (permission) => (req, _res, next) => {
  if (!PERMISSIONS[permission]) throw new Error(`Unknown permission "${permission}"`);
  if (!can(req.auth.role, permission)) {
    throw forbidden('FORBIDDEN', `Your role (${req.auth.role}) is not allowed to perform this action`, {
      permission,
      allowedRoles: PERMISSIONS[permission],
    });
  }
  next();
};

// Feature gates use entitlement NAMES resolved from the plan, never plan names (PRD §7.1).
export const requireEntitlement = (entitlement) => (req, _res, next) => {
  const { plan, plans } = req.auth.billing;
  if (!hasEntitlement(plan, entitlement)) {
    const required = planThatGrants(plans, entitlement);
    throw upgradeRequired(
      'FEATURE_LOCKED',
      `This feature is not included in the ${plan.name} plan.${required ? ` Upgrade to ${required.name} to unlock it.` : ''}`,
      { entitlement, currentPlan: plan.key, requiredPlan: required?.key ?? null, upgradeUrl: '/billing' },
    );
  }
  next();
};
