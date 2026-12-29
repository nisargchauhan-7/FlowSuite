import { TaskActivity } from '../models/index.js';
import { publish } from './events.js';

const STATUS = { TODO: 'To do', IN_PROGRESS: 'In progress', DONE: 'Done' };
const PRIORITY = { LOW: 'Low', MEDIUM: 'Medium', HIGH: 'High' };
const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
const pretty = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

// Turns "what the client asked to change" into short human sentences for the task history.
// Only fields that really changed produce a line. `nameOf(id)` resolves a user id to a display name.
export function describeTaskChanges(before, patch, nameOf = () => 'someone') {
  const out = [];
  if ('title' in patch && patch.title !== before.title) out.push('renamed the task');
  if ('description' in patch && patch.description !== before.description) out.push('edited the description');
  if ('status' in patch && patch.status !== before.status) out.push(`changed status from ${STATUS[before.status]} to ${STATUS[patch.status]}`);
  if ('priority' in patch && patch.priority !== before.priority) out.push(`changed priority from ${PRIORITY[before.priority]} to ${PRIORITY[patch.priority]}`);
  if ('assigneeId' in patch) {
    const from = before.assigneeId ? String(before.assigneeId) : '';
    const to = patch.assigneeId ? String(patch.assigneeId) : '';
    if (from !== to) out.push(to ? `assigned the task to ${nameOf(to)}` : 'unassigned the task');
  }
  if ('dueDate' in patch && day(patch.dueDate) !== day(before.dueDate)) {
    out.push(patch.dueDate ? `set the due date to ${pretty(patch.dueDate)}` : 'removed the due date');
  }
  if ('labels' in patch && JSON.stringify([...(patch.labels ?? [])].sort()) !== JSON.stringify([...(before.labels ?? [])].sort())) out.push('updated the labels');
  if ('checklist' in patch) {
    const a = (before.checklist ?? []).length;
    const b = (patch.checklist ?? []).length;
    if (a !== b) out.push(b > a ? `added ${b - a} checklist item${b - a > 1 ? 's' : ''}` : `removed ${a - b} checklist item${a - b > 1 ? 's' : ''}`);
  }
  return out;
}

const authorFields = (actor) => (actor?.type === 'user' ? { authorId: actor.id } : { authorName: actor?.name || 'API key' });

export async function recordEvents(organizationId, taskId, actor, lines) {
  if (!lines.length) return;
  await TaskActivity.insertMany(lines.map((body) => ({ organizationId, taskId, kind: 'event', body, ...authorFields(actor) })));
  publish(organizationId, { type: 'changed', resource: 'tasks' });
}

export const createComment = (organizationId, taskId, actor, body) =>
  TaskActivity.create({ organizationId, taskId, kind: 'comment', body, ...authorFields(actor) });
