import { env } from '../config/env.js';
import { Subscription } from '../models/index.js';
import { audit, SYSTEM_ACTOR } from '../services/audit.js';
import { notifyRoles } from '../services/notify.js';
import { pruneUsageCountersBefore, subscriptionsMatching } from '../services/tenantResolver.js';
import { currentPeriod } from '../services/usage.js';

// The single scheduled job (PRD §3.2). Monthly API counters reset by themselves (the month is
// part of the counter key), so this job does the two things that need a clock:
//   1. moves subscriptions whose paid period / grace period / trial ended into EXPIRED (Free limits)
//   2. prunes usage counters older than 13 months
export async function runMaintenance(now = new Date()) {
  const due = await subscriptionsMatching({
    $or: [
      { status: 'CANCELLED', currentPeriodEnd: { $lt: now } },
      { status: 'PAST_DUE', graceEndsAt: { $lt: now } },
      { status: 'TRIALING', trialEndsAt: { $lt: now } },
    ],
  });

  for (const sub of due) {
    const from = sub.planKey;
    await Subscription.updateOne(
      { _id: sub._id, organizationId: sub.organizationId },
      { status: 'EXPIRED', planKey: 'free', cancelAtPeriodEnd: false, graceEndsAt: null },
    );
    await audit(
      { organizationId: sub.organizationId, actor: SYSTEM_ACTOR },
      { action: 'plan.changed', targetType: 'subscription', targetId: sub._id, targetLabel: 'free', metadata: { from, to: 'free', via: 'maintenance_job' } },
    );
    await notifyRoles(sub.organizationId, ['Owner'], {
      type: 'billing.expired', title: 'Your subscription ended', body: 'The workspace is now on Free-plan limits.', link: '/billing',
    });
  }

  const cutoff = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 13, 1));
  const pruned = await pruneUsageCountersBefore(currentPeriod(cutoff));
  return { expired: due.length, prunedCounters: pruned.deletedCount ?? 0 };
}

export function startMaintenanceJob(intervalMs = 60 * 60 * 1000) {
  if (env.isTest) return () => {};
  const tick = () => runMaintenance().catch((e) => console.error('[maintenance]', e.message));
  const first = setTimeout(tick, 15_000);
  const timer = setInterval(tick, intervalMs);
  first.unref();
  timer.unref();
  return () => {
    clearTimeout(first);
    clearInterval(timer);
  };
}
