import { tooMany, upgradeRequired } from '../lib/errors.js';
import { Invite, Membership, Project, UsageCounter } from '../models/index.js';

export const currentPeriod = (d = new Date()) => d.toISOString().slice(0, 7);

const LABELS = { seats: 'seats', projects: 'active projects', apiRequests: 'API requests this month' };

// Lowest plan whose limit for `resource` still has room above `used` (or is unlimited).
export function suggestPlan(plans, resource, used) {
  return Object.values(plans)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .find((p) => p.limits?.[resource] == null || p.limits[resource] > used);
}

export function limitError(resource, used, billing) {
  const limit = billing.plan.limits[resource];
  const next = suggestPlan(billing.plans, resource, used);
  const upgradeHint = next
    ? ` Upgrade to ${next.name}${next.limits[resource] == null ? ' for unlimited' : ` (${next.limits[resource]})`} to continue.`
    : '';
  const make = resource === 'apiRequests' ? tooMany : upgradeRequired;
  return make(
    resource === 'apiRequests' ? 'API_LIMIT_EXCEEDED' : 'PLAN_LIMIT_REACHED',
    `Your ${billing.plan.name} plan includes ${limit} ${LABELS[resource]} and ${used >= limit ? 'all are in use' : 'you are at the limit'}.${upgradeHint}`,
    {
      resource,
      limit,
      used,
      currentPlan: billing.plan.key,
      suggestedPlan: next?.key ?? null,
      upgradeUrl: '/billing',
    },
  );
}

export function assertWithinLimit(resource, used, billing) {
  const limit = billing.plan.limits?.[resource];
  if (limit == null) return; // unlimited
  if (used >= limit) throw limitError(resource, used, billing);
}

export async function countSeats(organizationId, { now = new Date() } = {}) {
  const [members, pending] = await Promise.all([
    Membership.countDocuments({ organizationId }),
    Invite.countDocuments({ organizationId, status: 'PENDING', expiresAt: { $gt: now } }),
  ]);
  return { members, pending, used: members + pending };
}

export const countActiveProjects = (organizationId) =>
  Project.countDocuments({ organizationId, status: { $ne: 'ARCHIVED' } });

export async function assertCanAddSeat(organizationId, billing) {
  const { used } = await countSeats(organizationId);
  assertWithinLimit('seats', used, billing);
}

export async function assertCanAddProject(organizationId, billing) {
  assertWithinLimit('projects', await countActiveProjects(organizationId), billing);
}

export async function getUsage(organizationId, billing) {
  const period = currentPeriod();
  const [seats, projects, counter] = await Promise.all([
    countSeats(organizationId),
    countActiveProjects(organizationId),
    UsageCounter.findOne({ organizationId, period }),
  ]);
  const { limits } = billing.plan;
  const meter = (used, limit) => ({
    used,
    limit,
    percent: limit == null ? null : Math.min(100, Math.round((used / limit) * 100)),
  });
  return {
    period,
    seats: { ...meter(seats.used, limits.seats), members: seats.members, pendingInvites: seats.pending },
    projects: meter(projects, limits.projects),
    apiRequests: meter(counter?.apiRequests ?? 0, limits.apiRequests),
  };
}

// Atomic increment. Returns { count, allowed }. When a finite limit is reached the counter is
// NOT incremented further, so "used" never overshoots the plan and blocked calls are free.
export async function recordApiRequest(organizationId, limit, period = currentPeriod()) {
  if (limit == null) {
    const doc = await UsageCounter.findOneAndUpdate(
      { organizationId, period },
      { $inc: { apiRequests: 1 } },
      { upsert: true, new: true },
    );
    return { count: doc.apiRequests, allowed: true };
  }
  const attempt = () =>
    UsageCounter.findOneAndUpdate(
      { organizationId, period, apiRequests: { $lt: limit } },
      { $inc: { apiRequests: 1 } },
      { new: true },
    );
  let doc = await attempt();
  if (!doc) {
    try {
      await UsageCounter.updateOne({ organizationId, period }, { $setOnInsert: { apiRequests: 0 } }, { upsert: true });
    } catch (e) {
      if (e?.code !== 11000) throw e; // concurrent first request created it: fine
    }
    doc = await attempt();
  }
  return doc ? { count: doc.apiRequests, allowed: true } : { count: limit, allowed: false };
}
