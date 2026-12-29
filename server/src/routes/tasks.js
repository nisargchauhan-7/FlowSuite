import { z } from 'zod';
import { can } from '../config/permissions.js';
import { badRequest, forbidden, notFound } from '../lib/errors.js';
import { escapeRegex } from '../lib/crypto.js';
import { objectId, pageQuery, paginate } from '../lib/pagination.js';
import { createRoutes } from '../lib/routes.js';
import { boolString, optDate } from '../lib/zod.js';
import { Project, Task, TaskActivity } from '../models/index.js';
import { taskScope } from '../services/access.js';
import { assertOrgMembers, userMap } from '../services/lookup.js';
import { notifyUsers } from '../services/notify.js';
import { createComment, describeTaskChanges, recordEvents } from '../services/taskActivity.js';

const r = createRoutes('/tasks', 'Tasks');

const STATUS = z.enum(['TODO', 'IN_PROGRESS', 'DONE']);
const PRIORITY = z.enum(['LOW', 'MEDIUM', 'HIGH']);
const idParams = z.object({ id: objectId });
const activityParams = z.object({ id: objectId, activityId: objectId });
const itemParams = z.object({ id: objectId, itemId: objectId });
const commentBody = z.object({ body: z.string().trim().min(1, 'Write something first').max(2000) }).strict();
const checklistSchema = z
  .array(z.object({ title: z.string().trim().min(1).max(120), done: z.boolean().default(false) }).strict())
  .max(30);
const labelsSchema = z
  .array(z.string().trim().toLowerCase().min(1).max(24))
  .max(6)
  .transform((a) => [...new Set(a)]);
const listQuery = pageQuery.extend({
  projectId: objectId.optional(),
  assigneeId: objectId.optional(),
  status: STATUS.optional(),
  mine: boolString.optional(),
  overdue: boolString.optional(),
  q: z.string().trim().max(100).optional(),
  label: z.string().trim().toLowerCase().max(24).optional(),
  dueFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  dueTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});
const createBody = z
  .object({
    projectId: objectId,
    title: z.string().trim().min(1, 'Give the task a title').max(200),
    description: z.string().trim().max(4000).default(''),
    status: STATUS.default('TODO'),
    priority: PRIORITY.default('MEDIUM'),
    assigneeId: objectId.nullable().optional(),
    dueDate: optDate,
    checklist: checklistSchema.default([]),
    labels: labelsSchema.default([]),
  })
  .strict();
const updateBody = z
  .object({
    title: z.string().trim().min(1).max(200),
    description: z.string().trim().max(4000),
    status: STATUS,
    priority: PRIORITY,
    assigneeId: objectId.nullable(),
    dueDate: optDate,
    checklist: checklistSchema,
    labels: labelsSchema,
  })
  .partial()
  .strict();

async function present(req, tasks) {
  const organizationId = req.auth.org._id;
  const projectIds = [...new Set(tasks.map((t) => String(t.projectId)))];
  const [users, projects] = await Promise.all([
    userMap(tasks.map((t) => t.assigneeId)),
    projectIds.length ? Project.find({ organizationId, _id: { $in: projectIds } }).select('name status') : [],
  ]);
  const pmap = new Map(projects.map((p) => [String(p._id), { id: String(p._id), name: p.name, status: p.status }]));
  return tasks.map((t) => ({
    ...t.toJSON(),
    assignee: users.get(String(t.assigneeId)) ?? null,
    project: pmap.get(String(t.projectId)) ?? null,
  }));
}

const findTask = async (req, id) => {
  const task = await Task.findOne({ _id: id, ...taskScope(req) });
  if (!task) throw notFound('Task');
  return task;
};

// Assigning someone to a task also makes them a project member, which is what grants a Member
// visibility of the project (FR-23).
async function grantProjectAccess(organizationId, projectId, userId) {
  if (userId) await Project.updateOne({ organizationId, _id: projectId }, { $addToSet: { memberIds: userId } });
}

r.get('/', { summary: 'List tasks (paginated, filterable). Members see only tasks assigned to them.', perm: 'task:read', query: listQuery }, async (req, res) => {
  const { page, limit, projectId, assigneeId, status, mine, overdue, q, label, dueFrom, dueTo } = req.valid.query;
  const filter = { ...taskScope(req) };
  if (projectId) filter.projectId = projectId;
  if (assigneeId && !filter.assigneeId) filter.assigneeId = assigneeId;
  if (mine && req.auth.user) filter.assigneeId = req.auth.user._id;
  if (status) filter.status = status;
  if (overdue) Object.assign(filter, { dueDate: { $lt: new Date() }, status: { $ne: 'DONE' } });
  if (q) filter.title = { $regex: escapeRegex(q), $options: 'i' };
  if (label) filter.labels = label;
  if (dueFrom || dueTo) {
    filter.dueDate = {
      ...(filter.dueDate ?? {}),
      ...(dueFrom ? { $gte: new Date(`${dueFrom}T00:00:00.000Z`) } : {}),
      ...(dueTo ? { $lte: new Date(`${dueTo}T23:59:59.999Z`) } : {}),
    };
  }
  const result = await paginate(Task, filter, { page, limit, sort: dueFrom || dueTo ? { dueDate: 1 } : { createdAt: -1 } });
  res.json({ ...result, items: await present(req, result.items) });
});

r.get('/labels', { summary: 'Labels in use across the tasks you can see (for autocomplete and filters)', perm: 'task:read' }, async (req, res) => {
  const rows = await Task.find({ ...taskScope(req), 'labels.0': { $exists: true } }).select('labels').limit(2000);
  const counts = new Map();
  for (const t of rows) for (const l of t.labels) counts.set(l, (counts.get(l) ?? 0) + 1);
  res.json({ items: [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)) });
});

r.post('/', { summary: 'Create a task in a project and optionally assign it to a member', perm: 'task:create', body: createBody, status: 201 }, async (req, res) => {
  const body = req.valid.body;
  const organizationId = req.auth.org._id;
  const project = await Project.findOne({ _id: body.projectId, organizationId });
  if (!project) throw badRequest('INVALID_PROJECT', 'That project does not exist in this workspace');
  if (project.status === 'ARCHIVED') throw badRequest('PROJECT_ARCHIVED', 'This project is archived. Restore it to add tasks.');
  if (body.assigneeId) await assertOrgMembers(organizationId, [body.assigneeId]);

  const task = await Task.create({
    organizationId,
    projectId: project._id,
    title: body.title,
    description: body.description,
    status: body.status,
    priority: body.priority,
    assigneeId: body.assigneeId || undefined,
    dueDate: body.dueDate ?? undefined,
    completedAt: body.status === 'DONE' ? new Date() : undefined,
    checklist: body.checklist,
    labels: body.labels,
    createdBy: req.actor.id,
  });
  await recordEvents(organizationId, task._id, req.actor, ['created this task']);
  await grantProjectAccess(organizationId, project._id, task.assigneeId);
  if (task.assigneeId && String(task.assigneeId) !== String(req.actor.id)) {
    await notifyUsers(organizationId, [task.assigneeId], {
      type: 'task.assigned', title: 'New task assigned to you', body: `${task.title} (${project.name})`, link: `/projects/${project._id}`,
    });
  }
  res.status(201).json((await present(req, [task]))[0]);
});

r.get('/:id', { summary: 'Get one task', perm: 'task:read', params: idParams }, async (req, res) => {
  res.json((await present(req, [await findTask(req, req.valid.params.id)]))[0]);
});

// task:status is held by every role; Members are further narrowed to "status of my own tasks".
r.patch('/:id', { summary: 'Update a task. Members may only change the status of tasks assigned to them.', perm: 'task:status', params: idParams, body: updateBody }, async (req, res) => {
  const organizationId = req.auth.org._id;
  const task = await findTask(req, req.valid.params.id); // Members: 404 unless assigned to them
  const patch = req.valid.body;

  if (!can(req.auth.role, 'task:update')) {
    if (Object.keys(patch).some((k) => k !== 'status')) {
      throw forbidden('FORBIDDEN', `Your role (${req.auth.role}) can only update the status of your own tasks`);
    }
  }
  if (patch.assigneeId) await assertOrgMembers(organizationId, [patch.assigneeId]);

  const previousAssignee = task.assigneeId ? String(task.assigneeId) : null;
  const before = task.toObject();
  const names = await userMap([previousAssignee, patch.assigneeId]);
  const lines = describeTaskChanges(before, patch, (id) => names.get(String(id))?.name ?? 'a teammate');
  for (const [k, v] of Object.entries(patch)) task[k] = v === null ? undefined : v;
  if (patch.status) task.completedAt = patch.status === 'DONE' ? task.completedAt ?? new Date() : undefined;
  await task.save();
  await recordEvents(organizationId, task._id, req.actor, lines);

  if (patch.assigneeId && String(patch.assigneeId) !== previousAssignee) {
    await grantProjectAccess(organizationId, task.projectId, patch.assigneeId);
    if (String(patch.assigneeId) !== String(req.actor.id)) {
      await notifyUsers(organizationId, [patch.assigneeId], {
        type: 'task.assigned', title: 'A task was assigned to you', body: task.title, link: `/projects/${task.projectId}`,
      });
    }
  }
  res.json((await present(req, [task]))[0]);
});

// ------------------------------------------------------------------ checklist, comments, history
r.post('/:id/checklist/:itemId/toggle', { summary: 'Tick or untick one checklist item. Allowed for anyone who can update the task status (Members: own tasks).', perm: 'task:status', params: itemParams }, async (req, res) => {
  const task = await findTask(req, req.valid.params.id);
  const item = task.checklist.id(req.valid.params.itemId);
  if (!item) throw notFound('Checklist item');
  item.done = !item.done;
  await task.save();
  res.json((await present(req, [task]))[0]);
});

async function activityView(rows) {
  const users = await userMap(rows.map((a) => a.authorId));
  return rows.map((a) => ({
    id: String(a._id),
    kind: a.kind,
    body: a.body,
    createdAt: a.createdAt,
    author: a.authorId ? users.get(String(a.authorId)) ?? { id: String(a.authorId), name: 'Former member' } : { id: null, name: a.authorName || 'FlowSuite' },
  }));
}

r.get('/:id/activity', { summary: 'Comments and change history for a task, oldest first', perm: 'task:read', params: idParams }, async (req, res) => {
  const task = await findTask(req, req.valid.params.id);
  const rows = await TaskActivity.find({ organizationId: req.auth.org._id, taskId: task._id }).sort({ createdAt: 1 }).limit(300);
  res.json({ items: await activityView(rows) });
});

r.post('/:id/comments', { summary: 'Add a comment. Members can comment on tasks assigned to them.', perm: 'task:comment', params: idParams, body: commentBody, status: 201 }, async (req, res) => {
  const organizationId = req.auth.org._id;
  const task = await findTask(req, req.valid.params.id);
  const comment = await createComment(organizationId, task._id, req.actor, req.valid.body.body);
  const audience = [task.assigneeId, task.createdBy].filter((id) => id && String(id) !== String(req.actor.id));
  await notifyUsers(organizationId, audience, {
    type: 'task.comment', title: `${req.actor.name} commented on "${task.title}"`, body: req.valid.body.body.slice(0, 140), link: `/projects/${task.projectId}`,
  });
  res.status(201).json((await activityView([comment]))[0]);
});

r.delete('/:id/comments/:activityId', { summary: 'Delete a comment (its author, or an Owner/Admin/Manager)', perm: 'task:comment', params: activityParams }, async (req, res) => {
  const organizationId = req.auth.org._id;
  const task = await findTask(req, req.valid.params.id);
  const row = await TaskActivity.findOne({ _id: req.valid.params.activityId, organizationId, taskId: task._id, kind: 'comment' });
  if (!row) throw notFound('Comment');
  const mine = row.authorId && String(row.authorId) === String(req.actor.id);
  if (!mine && !can(req.auth.role, 'task:update')) throw forbidden('FORBIDDEN', 'You can only delete your own comments');
  await TaskActivity.deleteOne({ _id: row._id, organizationId });
  res.json({ ok: true });
});

r.delete('/:id', { summary: 'Delete a task', perm: 'task:delete', params: idParams }, async (req, res) => {
  const task = await findTask(req, req.valid.params.id);
  await Task.deleteOne({ _id: task._id, organizationId: req.auth.org._id });
  await TaskActivity.deleteMany({ organizationId: req.auth.org._id, taskId: task._id });
  res.json({ ok: true });
});

export default r;
