import { describe, expect, it } from 'vitest';
import { computeAnalytics } from '../../src/services/insights.js';

const now = new Date('2026-06-15T12:00:00Z');
const day = (n) => new Date(now.getTime() + n * 86400000);
let n = 0;
const t = (over) => ({ _id: `t${(n += 1)}`, projectId: 'p1', status: 'TODO', priority: 'MEDIUM', assigneeId: 'u1', createdAt: day(-5), updatedAt: day(-1), ...over });
const members = [
  { userId: 'u1', name: 'Asha', role: 'Member' },
  { userId: 'u2', name: 'Bilal', role: 'Member' },
  { userId: 'u3', name: 'Chen', role: 'Member' },
];

describe('computeAnalytics (Workspace Pulse rules)', () => {
  it('handles an empty workspace', () => {
    const a = computeAnalytics({ projects: [], tasks: [], members, now });
    expect(a.totals).toMatchObject({ tasks: 0, completionRate: 0, overdue: 0 });
    expect(a.throughput).toHaveLength(14);
    expect(a.insights).toEqual([]);
  });

  it('counts totals, overdue and completion rate', () => {
    const tasks = [t({ status: 'DONE', completedAt: day(-1) }), t({ dueDate: day(-2) }), t({ dueDate: day(5) }), t({ status: 'DONE', completedAt: day(-2) })];
    const a = computeAnalytics({ projects: [{ _id: 'p1', name: 'P', status: 'ACTIVE' }], tasks, members, now });
    expect(a.totals).toMatchObject({ tasks: 4, done: 2, open: 2, overdue: 1, completionRate: 50 });
  });

  it('flags overdue tasks per project, escalating at 3', () => {
    const projects = [{ _id: 'p1', name: 'Alpha', status: 'ACTIVE' }];
    const one = computeAnalytics({ projects, tasks: [t({ dueDate: day(-1) })], members, now });
    expect(one.insights.find((i) => i.title.includes('overdue')).severity).toBe('warning');
    const three = computeAnalytics({ projects, tasks: [1, 2, 3].map(() => t({ dueDate: day(-1) })), members, now });
    expect(three.insights.find((i) => i.title.includes('overdue')).severity).toBe('critical');
  });

  it('scores project health and orders worst first', () => {
    const projects = [
      { _id: 'p1', name: 'Healthy', status: 'ACTIVE' },
      { _id: 'p2', name: 'Struggling', status: 'ACTIVE', dueDate: day(-3) },
    ];
    const tasks = [t({ projectId: 'p1', status: 'DONE', completedAt: day(-1) }), ...[1, 2, 3].map(() => t({ projectId: 'p2', dueDate: day(-2) }))];
    const a = computeAnalytics({ projects, tasks, members, now });
    expect(a.projectHealth[0]).toMatchObject({ name: 'Struggling', level: 'OFF_TRACK', pastDue: true });
    expect(a.projectHealth[1]).toMatchObject({ name: 'Healthy', level: 'ON_TRACK', score: 100, progress: 100 });
    expect(a.insights[0].severity).toBe('critical');
  });

  it('detects an overloaded teammate (>=5 open and more than 2x the average)', () => {
    const tasks = [...Array(8)].map(() => t({ assigneeId: 'u1' })).concat([t({ assigneeId: 'u2' }), t({ assigneeId: 'u3' })]);
    const a = computeAnalytics({ projects: [{ _id: 'p1', name: 'P', status: 'ACTIVE' }], tasks, members, now });
    expect(a.insights.some((i) => i.title.includes('Asha is carrying 8 open tasks'))).toBe(true);
    expect(a.workload[0]).toMatchObject({ name: 'Asha', open: 8 });
  });

  it('detects stalled projects and unowned work', () => {
    const tasks = [1, 2, 3].map(() => t({ assigneeId: undefined, updatedAt: day(-30), createdAt: day(-40) }));
    const a = computeAnalytics({ projects: [{ _id: 'p1', name: 'Quiet', status: 'ACTIVE' }], tasks, members, now });
    expect(a.projectHealth[0].stalled).toBe(true);
    expect(a.insights.some((i) => i.title.includes('gone quiet'))).toBe(true);
    expect(a.insights.some((i) => i.title.includes('3 open tasks have no owner'))).toBe(true);
  });

  it('reports weekly velocity versus the previous week', () => {
    const tasks = [t({ status: 'DONE', completedAt: day(-1) }), t({ status: 'DONE', completedAt: day(-2) }), t({ status: 'DONE', completedAt: day(-10) })];
    const a = computeAnalytics({ projects: [{ _id: 'p1', name: 'P', status: 'ACTIVE' }], tasks, members, now });
    const velocity = a.insights.find((i) => i.title.includes('closed 2 tasks'));
    expect(velocity.detail).toMatch(/Up 1/);
  });
});
