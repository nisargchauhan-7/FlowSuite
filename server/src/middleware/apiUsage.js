import { notifyRoles } from '../services/notify.js';
import { limitError, recordApiRequest } from '../services/usage.js';

// Counts one API request against the org's monthly plan limit (FR-42 / FR-43).
// Runs after authentication and the role check, before the handler.
// Self-service and billing endpoints opt out (meter: false) so an org that hit its limit can still
// see its usage and upgrade.
export async function apiUsage(req, res, next) {
  if (!req.auth?.org) return next();
  const { billing, org } = req.auth;
  const limit = billing.plan.limits.apiRequests;
  const { count, allowed } = await recordApiRequest(org._id, limit);

  res.setHeader('X-Plan-Limit', limit == null ? 'unlimited' : String(limit));
  res.setHeader('X-Plan-Remaining', limit == null ? 'unlimited' : String(Math.max(0, limit - count)));

  if (!allowed) throw limitError('apiRequests', count, billing);

  // One heads-up at 80% usage (equality, so it fires exactly once per month).
  if (limit != null && count === Math.ceil(limit * 0.8)) {
    notifyRoles(org._id, ['Owner', 'Admin'], {
      type: 'usage.warning',
      title: 'You have used 80% of your API requests',
      body: `${count} of ${limit} requests used on the ${billing.plan.name} plan this month.`,
      link: '/billing',
    }).catch(() => {});
  }
  next();
}
