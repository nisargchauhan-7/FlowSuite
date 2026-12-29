import { z } from 'zod';
import { badRequest, notFound } from '../lib/errors.js';
import { objectId } from '../lib/pagination.js';
import { createRoutes } from '../lib/routes.js';
import { SavedFilter } from '../models/index.js';

const r = createRoutes('/saved-filters', 'Saved filters');

const idParams = z.object({ id: objectId });
const body = z
  .object({
    name: z.string().trim().min(1, 'Give the filter a name').max(40),
    query: z
      .object({
        q: z.string().trim().max(100).default(''),
        status: z.enum(['', 'TODO', 'IN_PROGRESS', 'DONE']).default(''),
        scope: z.enum(['', 'all', 'mine', 'overdue']).default(''),
        label: z.string().trim().toLowerCase().max(24).default(''),
      })
      .strict(),
  })
  .strict();
const MAX_PER_USER = 20;

const view = (f) => ({ id: String(f._id), name: f.name, query: f.query });

// Saved filters belong to one person and are never visible to teammates.
r.get('/', { summary: 'Your saved task filters', auth: 'user', perm: 'task:read', meter: false }, async (req, res) => {
  const rows = await SavedFilter.find({ organizationId: req.auth.org._id, userId: req.auth.user._id }).sort({ createdAt: 1 });
  res.json({ items: rows.map(view) });
});

r.post('/', { summary: 'Save the current task filter under a name', auth: 'user', perm: 'task:read', meter: false, body, status: 201 }, async (req, res) => {
  const filter = { organizationId: req.auth.org._id, userId: req.auth.user._id };
  if ((await SavedFilter.countDocuments(filter)) >= MAX_PER_USER) throw badRequest('TOO_MANY_FILTERS', `You can save up to ${MAX_PER_USER} filters. Delete one first.`);
  const row = await SavedFilter.create({ ...filter, ...req.valid.body });
  res.status(201).json(view(row));
});

r.delete('/:id', { summary: 'Delete one of your saved filters', auth: 'user', perm: 'task:read', meter: false, params: idParams }, async (req, res) => {
  const gone = await SavedFilter.findOneAndDelete({ _id: req.valid.params.id, organizationId: req.auth.org._id, userId: req.auth.user._id });
  if (!gone) throw notFound('Saved filter');
  res.json({ ok: true });
});

export default r;
