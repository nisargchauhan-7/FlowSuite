// Default plan catalogue. These are only SEED values: plans live in the `plans`
// collection and limits are always read from there, never hard-coded in logic (PRD §7).

export const ENTITLEMENTS = {
  ADVANCED_ANALYTICS: 'ADVANCED_ANALYTICS',
  API_ACCESS: 'API_ACCESS',
  AUDIT_EXPORT: 'AUDIT_EXPORT',
};

// `null` means unlimited.
export const DEFAULT_PLANS = [
  {
    key: 'free',
    name: 'Free',
    tagline: 'Try FlowSuite with a small team',
    priceMonthly: 0,
    currency: 'INR',
    limits: { seats: 3, projects: 2, apiRequests: 1000 },
    entitlements: [],
    sortOrder: 0,
  },
  {
    key: 'starter',
    name: 'Starter',
    tagline: 'For growing teams',
    priceMonthly: 499,
    currency: 'INR',
    limits: { seats: 10, projects: 20, apiRequests: 10000 },
    entitlements: [ENTITLEMENTS.API_ACCESS, ENTITLEMENTS.AUDIT_EXPORT],
    sortOrder: 1,
  },
  {
    key: 'professional',
    name: 'Professional',
    tagline: 'Unlimited projects and advanced analytics',
    priceMonthly: 999,
    currency: 'INR',
    limits: { seats: 50, projects: null, apiRequests: 100000 },
    entitlements: [ENTITLEMENTS.ADVANCED_ANALYTICS, ENTITLEMENTS.API_ACCESS, ENTITLEMENTS.AUDIT_EXPORT],
    sortOrder: 2,
  },
];

export const SUBSCRIPTION_STATUSES = ['TRIALING', 'ACTIVE', 'PAST_DUE', 'CANCELLED', 'EXPIRED'];
