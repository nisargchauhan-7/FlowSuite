import { createRoutes } from '../lib/routes.js';
import { getUsage } from '../services/usage.js';

const r = createRoutes('/usage', 'Usage');

// FR-50. Not metered: an org that hit its limit must still be able to see why.
r.get('/', { summary: 'Plan, seats / projects / API usage versus limits (Owner, Admin)', perm: 'usage:read', meter: false }, async (req, res) => {
  const { billing, org } = req.auth;
  const usage = await getUsage(org._id, billing);
  const warnings = [];
  for (const [key, label] of [['seats', 'seats'], ['projects', 'projects'], ['apiRequests', 'API requests']]) {
    const m = usage[key];
    if (m.percent !== null && m.percent >= 80) {
      warnings.push({ resource: key, level: m.percent >= 100 ? 'limit' : 'warning', message: m.percent >= 100 ? `You have reached your ${label} limit.` : `You have used ${m.percent}% of your ${label}.` });
    }
  }
  if (billing.effective.inGrace) {
    warnings.push({ resource: 'billing', level: 'warning', message: `Payment failed. Features stay on until ${billing.subscription.graceEndsAt.toDateString()}.` });
  }
  if (billing.effective.reason) {
    warnings.push({ resource: 'billing', level: 'limit', message: 'Your subscription ended, so the workspace is on Free-plan limits.' });
  }
  res.json({
    ...usage,
    plan: { key: billing.plan.key, name: billing.plan.name, priceMonthly: billing.plan.priceMonthly, entitlements: billing.plan.entitlements },
    status: billing.effective.status,
    graceEndsAt: billing.subscription?.graceEndsAt ?? null,
    currentPeriodEnd: billing.subscription?.currentPeriodEnd ?? null,
    warnings,
  });
});

export default r;
