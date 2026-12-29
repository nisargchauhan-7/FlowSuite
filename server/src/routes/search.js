import { z } from 'zod';
import { can } from '../config/permissions.js';
import { escapeRegex } from '../lib/crypto.js';
import { createRoutes } from '../lib/routes.js';
import { Customer, Project, Task } from '../models/index.js';
import { projectScope, taskScope } from '../services/access.js';

const r = createRoutes('/search', 'Search');

const query = z.object({ q: z.string().trim().min(2, 'Type at least 2 characters').max(80) });

// Powers the command palette. Results respect the same row-level rules as the list endpoints.
r.get('/', { summary: 'Search projects, tasks and customers you are allowed to see', perm: 'search:use', query }, async (req, res) => {
  const rx = { $regex: escapeRegex(req.valid.query.q), $options: 'i' };
  const orgId = req.auth.org._id;

  const [projects, tasks, customers] = await Promise.all([
    Project.find({ ...projectScope(req), status: { $ne: 'ARCHIVED' }, name: rx }).limit(6).select('name status'),
    Task.find({ ...taskScope(req), title: rx }).limit(6).select('title status projectId'),
    can(req.auth.role, 'customer:read')
      ? Customer.find({ organizationId: orgId, status: 'ACTIVE', $or: [{ name: rx }, { company: rx }, { email: rx }] }).limit(6).select('name company')
      : [],
  ]);

  res.json({
    projects: projects.map((p) => ({ id: String(p._id), name: p.name, status: p.status })),
    tasks: tasks.map((t) => ({ id: String(t._id), title: t.title, status: t.status, projectId: String(t.projectId) })),
    customers: customers.map((c) => ({ id: String(c._id), name: c.name, company: c.company })),
  });
});

export default r;
