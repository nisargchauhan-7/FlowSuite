import { Membership, Project, Task } from '../models/index.js';
import { userMap } from './lookup.js';

const DAY = 86400000;
const dayKey = (d) => new Date(d).toISOString().slice(0, 10);
const SEVERITY_ORDER = { critical: 0, warning: 1, info: 2 };

// ---------------------------------------------------------------------------------------
// "Workspace Pulse": deterministic, rule-based insights (no external AI service involved).
// computeAnalytics is a pure function over plain objects so every rule is unit-tested.
// ---------------------------------------------------------------------------------------
export function computeAnalytics({ projects, tasks, members, now = new Date() }) {
  const t0 = now.getTime();
  const open = tasks.filter((t) => t.status !== 'DONE');
  const overdue = open.filter((t) => t.dueDate && new Date(t.dueDate).getTime() < t0);
  const done = tasks.filter((t) => t.status === 'DONE');

  const statusBreakdown = ['TODO', 'IN_PROGRESS', 'DONE'].map((status) => ({ status, count: tasks.filter((t) => t.status === status).length }));
  const priorityBreakdown = ['HIGH', 'MEDIUM', 'LOW'].map((priority) => ({ priority, count: open.filter((t) => t.priority === priority).length }));

  // 14-day throughput
  const days = [];
  for (let i = 13; i >= 0; i -= 1) days.push(dayKey(t0 - i * DAY));
  const throughput = days.map((date) => ({
    date,
    completed: done.filter((t) => t.completedAt && dayKey(t.completedAt) === date).length,
    created: tasks.filter((t) => t.createdAt && dayKey(t.createdAt) === date).length,
  }));
  const last7 = throughput.slice(7).reduce((s, d) => s + d.completed, 0);
  const prev7 = throughput.slice(0, 7).reduce((s, d) => s + d.completed, 0);

  // Workload per person
  const workload = members
    .map((m) => {
      const mine = tasks.filter((t) => String(t.assigneeId) === String(m.userId));
      const mineOpen = mine.filter((t) => t.status !== 'DONE');
      return {
        userId: String(m.userId),
        name: m.name,
        role: m.role,
        open: mineOpen.length,
        overdue: mineOpen.filter((t) => t.dueDate && new Date(t.dueDate).getTime() < t0).length,
        done: mine.length - mineOpen.length,
      };
    })
    .sort((a, b) => b.open - a.open);

  // Per-project health score (0-100)
  const projectHealth = projects.map((p) => {
    const pt = tasks.filter((t) => String(t.projectId) === String(p._id));
    const pOpen = pt.filter((t) => t.status !== 'DONE');
    const pOverdue = pOpen.filter((t) => t.dueDate && new Date(t.dueDate).getTime() < t0);
    const dueSoon = pOpen.filter((t) => t.dueDate && new Date(t.dueDate).getTime() >= t0 && new Date(t.dueDate).getTime() < t0 + 3 * DAY);
    const unassigned = pOpen.filter((t) => !t.assigneeId);
    const progress = pt.length ? Math.round(((pt.length - pOpen.length) / pt.length) * 100) : 0;
    const lastTouch = pt.reduce((m, t) => Math.max(m, new Date(t.updatedAt || t.createdAt || 0).getTime()), 0);
    const stalled = pOpen.length > 0 && lastTouch > 0 && t0 - lastTouch > 14 * DAY;
    const pastDue = p.dueDate && new Date(p.dueDate).getTime() < t0 && p.status !== 'COMPLETED' && progress < 100;

    let score = 100 - pOverdue.length * 15 - unassigned.length * 5 - (pastDue ? 25 : 0) - (stalled ? 15 : 0);
    score = Math.max(0, Math.min(100, score));
    const level = score >= 75 ? 'ON_TRACK' : score >= 50 ? 'AT_RISK' : 'OFF_TRACK';
    return {
      id: String(p._id), name: p.name, status: p.status, total: pt.length, done: pt.length - pOpen.length, progress,
      overdue: pOverdue.length, dueSoon: dueSoon.length, unassigned: unassigned.length, stalled, pastDue: Boolean(pastDue), score, level,
    };
  }).sort((a, b) => a.score - b.score);

  // Insights
  const insights = [];
  for (const p of projectHealth) {
    if (p.pastDue) insights.push({ severity: 'critical', title: `${p.name} is past its due date`, detail: `${p.progress}% complete with ${p.total - p.done} tasks still open.`, projectId: p.id });
    if (p.overdue > 0) {
      insights.push({ severity: p.overdue >= 3 ? 'critical' : 'warning', title: `${p.overdue} overdue task${p.overdue > 1 ? 's' : ''} in ${p.name}`, detail: 'Re-plan the dates or reassign the work to clear the backlog.', projectId: p.id });
    }
    if (p.stalled) insights.push({ severity: 'warning', title: `${p.name} has gone quiet`, detail: 'No task activity for over 14 days while work is still open.', projectId: p.id });
    if (p.dueSoon > 0) insights.push({ severity: 'info', title: `${p.dueSoon} task${p.dueSoon > 1 ? 's' : ''} due within 3 days in ${p.name}`, detail: 'Worth a quick check-in with the assignees.', projectId: p.id });
  }
  const staffed = workload.filter((w) => w.open > 0);
  if (staffed.length >= 2) {
    const avg = staffed.reduce((s, w) => s + w.open, 0) / staffed.length;
    for (const w of staffed) {
      if (w.open >= 5 && w.open > avg * 2) {
        insights.push({ severity: 'warning', title: `${w.name} is carrying ${w.open} open tasks`, detail: `That is ${(w.open / avg).toFixed(1)}x the team average. Consider rebalancing.` });
      }
    }
  }
  const unassignedOpen = open.filter((t) => !t.assigneeId).length;
  if (unassignedOpen >= 3) insights.push({ severity: 'info', title: `${unassignedOpen} open tasks have no owner`, detail: 'Unowned work tends to slip. Assign it from the project board.' });
  if (last7 + prev7 > 0) {
    const delta = last7 - prev7;
    insights.push({
      severity: 'info',
      title: `Your team closed ${last7} task${last7 === 1 ? '' : 's'} in the last 7 days`,
      detail: delta === 0 ? 'Same pace as the week before.' : `${delta > 0 ? 'Up' : 'Down'} ${Math.abs(delta)} versus the previous 7 days.`,
    });
  }
  insights.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);

  return {
    totals: {
      projects: projects.length,
      tasks: tasks.length,
      open: open.length,
      done: done.length,
      overdue: overdue.length,
      completionRate: tasks.length ? Math.round((done.length / tasks.length) * 100) : 0,
    },
    statusBreakdown,
    priorityBreakdown,
    throughput,
    workload,
    projectHealth,
    insights,
    generatedAt: now.toISOString(),
  };
}

export async function buildAnalytics(organizationId, now = new Date()) {
  const [projects, tasks, memberships] = await Promise.all([
    Project.find({ organizationId, status: { $ne: 'ARCHIVED' } }).select('name status dueDate').lean(),
    Task.find({ organizationId }).select('projectId status priority assigneeId dueDate completedAt createdAt updatedAt').limit(10000).lean(),
    Membership.find({ organizationId }).select('userId role').lean(),
  ]);
  const users = await userMap(memberships.map((m) => m.userId));
  const members = memberships.map((m) => ({ userId: m.userId, role: m.role, name: users.get(String(m.userId))?.name ?? 'Unknown' }));
  const activeIds = new Set(projects.map((p) => String(p._id)));
  return computeAnalytics({ projects, tasks: tasks.filter((t) => activeIds.has(String(t.projectId))), members, now });
}
