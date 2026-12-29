import { z } from 'zod';
import { badRequest, notFound } from '../lib/errors.js';
import { escapeRegex } from '../lib/crypto.js';
import { objectId, pageQuery, paginate } from '../lib/pagination.js';
import { createRoutes } from '../lib/routes.js';
import { optDate } from '../lib/zod.js';
import { Project, Task } from '../models/index.js';
import { isMemberRole, projectScope } from '../services/access.js';
import { audit, auditContext } from '../services/audit.js';
import { assertOrgMembers, userMap } from '../services/lookup.js';
import { assertCanAddProject } from '../services/usage.js';

const r = createRoutes('/projects', 'Projects');

const idParams = z.object({ id: objectId });
const listQuery = pageQuery.extend({
  status: z.enum(['ACTIVE', 'ON_HOLD', 'COMPLETED', 'ARCHIVED']).optional(),
  q: z.string().trim().max(100).optional(),
});
const createBody = z
  .object({
    name: z.string().trim().min(2, 'Give the project a name').max(120),
    description: z.string().trim().max(2000).default(''),
    dueDate: optDate,
    memberIds: z.array(objectId).max(100).default([]),
  })
  .strict();
const updateBody = z
  .object({
    name: z.string().trim().min(2).max(120),
    description: z.string().trim().max(2000),
    status: z.enum(['ACTIVE', 'ON_HOLD', 'COMPLETED']),
    dueDate: optDate,
    memberIds: z.array(objectId).max(100),
  })
  .partial()
  .strict();

// Adds per-project task counts and member names. Members only count their own tasks.
async function present(req, projects) {
  const organizationId = req.auth.org._id;
  const ids = projects.map((p) => p._id);
  const match = { organizationId, projectId: { $in: ids } };
  if (isMemberRole(req)) match.assigneeId = req.auth.user._id;

  const [rows, users] = await Promise.all([
    ids.length
      ? Task.aggregate([{ $match: match }, { $group: { _id: { p: '$projectId', s: '$status' }, n: { $sum: 1 } } }])
      : [],
    userMap(projects.flatMap((p) => p.memberIds)),
  ]);

  const stats = new Map();
  for (const row of rows) {
    const key = String(row._id.p);
    const s = stats.get(key) ?? { total: 0, todo: 0, inProgress: 0, done: 0 };
    s.total += row.n;
    if (row._id.s === 'TODO') s.todo += row.n;
    if (row._id.s === 'IN_PROGRESS') s.inProgress += row.n;
    if (row._id.s === 'DONE') s.done += row.n;
    stats.set(key, s);
  }
  return projects.map((p) => ({
    ...p.toJSON(),
    members: p.memberIds.map((id) => users.get(String(id))).filter(Boolean),
    taskStats: stats.get(String(p._id)) ?? { total: 0, todo: 0, inProgress: 0, done: 0 },
  }));
}

const findProject = async (req, id) => {
  const project = await Project.findOne({ _id: id, ...projectScope(req) });
  if (!project) throw notFound('Project');
  return project;
};

r.get('/', { summary: 'List projects (paginated). Members see only projects they are assigned to.', perm: 'project:read', query: listQuery }, async (req, res) => {
  const { page, limit, status, q } = req.valid.query;
  const filter = { ...projectScope(req) };
  filter.status = status ?? { $ne: 'ARCHIVED' };
  if (q) filter.name = { $regex: escapeRegex(q), $options: 'i' };
  const result = await paginate(Project, filter, { page, limit });
  res.json({ ...result, items: await present(req, result.items) });
});

r.post('/', { summary: 'Create a project (blocked when the plan\'s project limit is reached)', perm: 'project:write', body: createBody, status: 201 }, async (req, res) => {
  const { name, description, dueDate, memberIds } = req.valid.body;
  const organizationId = req.auth.org._id;
  await assertCanAddProject(organizationId, req.auth.billing); // FR-21
  await assertOrgMembers(organizationId, memberIds);

  const project = await Project.create({
    organizationId, name, description, dueDate: dueDate ?? undefined, memberIds, createdBy: req.actor.id,
  });
  await audit(auditContext(req), { action: 'project.created', targetType: 'project', targetId: project._id, targetLabel: name });
  res.status(201).json((await present(req, [project]))[0]);
});

r.get('/:id', { summary: 'Get one project with task counts', perm: 'project:read', params: idParams }, async (req, res) => {
  const project = await findProject(req, req.valid.params.id);
  res.json((await present(req, [project]))[0]);
});

r.patch('/:id', { summary: 'Update a project', perm: 'project:write', params: idParams, body: updateBody }, async (req, res) => {
  const project = await findProject(req, req.valid.params.id);
  if (project.status === 'ARCHIVED') throw badRequest('PROJECT_ARCHIVED', 'Restore this project before editing it');
  const patch = req.valid.body;
  if (patch.memberIds) await assertOrgMembers(req.auth.org._id, patch.memberIds);
  for (const [k, v] of Object.entries(patch)) project[k] = v === null ? undefined : v;
  await project.save();
  res.json((await present(req, [project]))[0]);
});

r.post('/:id/archive', { summary: 'Archive a project (frees a project slot on limited plans)', perm: 'project:write', params: idParams }, async (req, res) => {
  const project = await findProject(req, req.valid.params.id);
  if (project.status !== 'ARCHIVED') {
    project.status = 'ARCHIVED';
    project.archivedAt = new Date();
    await project.save();
    await audit(auditContext(req), { action: 'project.archived', targetType: 'project', targetId: project._id, targetLabel: project.name });
  }
  res.json((await present(req, [project]))[0]);
});

r.post('/:id/restore', { summary: 'Restore an archived project (re-checks the project limit)', perm: 'project:write', params: idParams }, async (req, res) => {
  const project = await findProject(req, req.valid.params.id);
  if (project.status === 'ARCHIVED') {
    await assertCanAddProject(req.auth.org._id, req.auth.billing);
    project.status = 'ACTIVE';
    project.archivedAt = undefined;
    await project.save();
    await audit(auditContext(req), { action: 'project.restored', targetType: 'project', targetId: project._id, targetLabel: project.name });
  }
  res.json((await present(req, [project]))[0]);
});

export default r;
