import { ApiKey, Invite, Membership, Subscription, UsageCounter } from '../models/index.js';

// ---------------------------------------------------------------------------
// The ONLY place (besides jobs/maintenance.js) allowed to bypass the tenant guard.
// These lookups start from an identity (user id, API key, invite token, Stripe
// customer) and exist precisely to answer "which tenant is this?".
// tests/unit/tenantGuard.test.js fails if skipTenantGuard appears anywhere else.
// ---------------------------------------------------------------------------
const skip = { skipTenantGuard: true };

export const membershipForUser = (userId) => Membership.findOne({ userId }).setOptions(skip);
export const apiKeyByHash = (keyHash) => ApiKey.findOne({ keyHash }).setOptions(skip);
export const inviteByTokenHash = (tokenHash) => Invite.findOne({ tokenHash }).setOptions(skip);
export const subscriptionByStripeCustomer = (stripeCustomerId) =>
  Subscription.findOne({ stripeCustomerId }).setOptions(skip);
export const subscriptionsMatching = (filter) => Subscription.find(filter).setOptions(skip);
export const pruneUsageCountersBefore = (period) =>
  UsageCounter.deleteMany({ period: { $lt: period } }).setOptions(skip);
