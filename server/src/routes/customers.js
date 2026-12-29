import { z } from 'zod';
import { notFound } from '../lib/errors.js';
import { escapeRegex } from '../lib/crypto.js';
import { objectId, pageQuery, paginate } from '../lib/pagination.js';
import { createRoutes } from '../lib/routes.js';
import { Customer, Project } from '../models/index.js';
import { audit, auditContext } from '../services/audit.js';
import { assertOrgProjects } from '../services/lookup.js';

const r = createRoutes('/customers', 'Customers');

const idParams = z.object({ id: objectId });
const listQuery = pageQuery.extend({
  status: z.enum(['ACTIVE', 'ARCHIVED', 'ALL']).default('ACTIVE'),
  q: z.string().trim().max(100).optional(),
});
const fields = {
  name: z.string().trim().min(2, 'Enter a name').max(120),
  email: z.union([z.literal(''), z.string().trim().toLowerCase().email('Enter a valid email').max(200)]),
  phone: z.string().trim().max(40),
  company: z.string().trim().max(120),
  notes: z.string().trim().max(4000),
  projectIds: z.array(objectId).max(50),
};
const createBody = z
  .object({
    name: fields.name,
    email: fields.email.default(''),
    phone: fields.phone.default(''),
    company: fields.company.default(''),
    notes: fields.notes.default(''),
    projectIds: fields.projectIds.default([]),
  })
  .strict();
const updateBody = z.object(fields).partial().strict();

// CSV import: the browser parses the file and sends rows; every row is validated on its own, so one bad
// line never blocks the rest. Limited to 250 rows per upload (request bodies are capped at 100 KB).
const importRow = z.object({
  name: fields.name,
  email: fields.email.default(''),
  phone: fields.phone.default(''),
  company: fields.company.default(''),
  notes: z.string().trim().max(500).default(''),
});
const importBody = z.object({ rows: z.array(z.record(z.string().max(500))).min(1, 'The file has no rows').max(250, 'Import up to 250 rows at a time') }).strict();

async function present(req, customers) {
  const ids = [...new Set(customers.flatMap((c) => c.projectIds.map(String)))];
  const projects = ids.length ? await Project.find({ organizationId: req.auth.org._id, _id: { $in: ids } }).select('name') : [];
  const map = new Map(projects.map((p) => [String(p._id), { id: String(p._id), name: p.name }]));
  return customers.map((c) => ({ ...c.toJSON(), projects: c.projectIds.map((id) => map.get(String(id))).filter(Boolean) }));
}

const findCustomer = async (req, id) => {
  const c = await Customer.findOne({ _id: id, organizationId: req.auth.org._id });
  if (!c) throw notFound('Customer');
  return c;
};

r.get('/', { summary: 'List customers (paginated, searchable)', perm: 'customer:read', query: listQuery }, async (req, res) => {
  const { page, limit, status, q } = req.valid.query;
  const filter = { organizationId: req.auth.org._id };
  if (status !== 'ALL') filter.status = status;
  if (q) {
    const rx = { $regex: escapeRegex(q), $options: 'i' };
    filter.$or = [{ name: rx }, { email: rx }, { company: rx }];
  }
  const result = await paginate(Customer, filter, { page, limit });
  res.json({ ...result, items: await present(req, result.items) });
});

r.post('/', { summary: 'Create a customer record', perm: 'customer:write', body: createBody, status: 201 }, async (req, res) => {
  const body = req.valid.body;
  await assertOrgProjects(req.auth.org._id, body.projectIds);
  const customer = await Customer.create({ ...body, organizationId: req.auth.org._id, createdBy: req.actor.id });
  res.status(201).json((await present(req, [customer]))[0]);
});

r.post('/import', { summary: 'Import customers from parsed CSV rows (skips invalid rows and duplicate emails, reports each)', perm: 'customer:write', body: importBody }, async (req, res) => {
  const organizationId = req.auth.org._id;
  const errors = [];
  const valid = [];
  req.valid.body.rows.forEach((raw, i) => {
    const parsed = importRow.safeParse(raw);
    const rowNo = i + 2; // row 1 is the header
    if (!parsed.success) errors.push({ row: rowNo, message: parsed.error.issues[0].message });
    else valid.push({ row: rowNo, ...parsed.data });
  });

  const emails = valid.map((v) => v.email).filter(Boolean);
  const existing = emails.length ? await Customer.find({ organizationId, email: { $in: emails } }).select('email') : [];
  const seen = new Set(existing.map((c) => c.email));
  const toCreate = [];
  for (const v of valid) {
    if (v.email && seen.has(v.email)) {
      errors.push({ row: v.row, message: `${v.email} already exists` });
      continue;
    }
    if (v.email) seen.add(v.email);
    const { row: _row, ...data } = v;
    toCreate.push({ ...data, organizationId, createdBy: req.actor.id });
  }
  if (toCreate.length) await Customer.insertMany(toCreate);
  await audit(auditContext(req), { action: 'customer.imported', targetType: 'customer', targetLabel: `${toCreate.length} customers`, metadata: { created: toCreate.length, skipped: errors.length } });
  res.status(201).json({ created: toCreate.length, skipped: errors.length, errors: errors.sort((a, b) => a.row - b.row).slice(0, 50) });
});

r.get('/:id', { summary: 'Get one customer', perm: 'customer:read', params: idParams }, async (req, res) => {
  res.json((await present(req, [await findCustomer(req, req.valid.params.id)]))[0]);
});

r.patch('/:id', { summary: 'Update a customer record', perm: 'customer:write', params: idParams, body: updateBody }, async (req, res) => {
  const customer = await findCustomer(req, req.valid.params.id);
  const patch = req.valid.body;
  if (patch.projectIds) await assertOrgProjects(req.auth.org._id, patch.projectIds);
  Object.assign(customer, patch);
  await customer.save();
  res.json((await present(req, [customer]))[0]);
});

r.post('/:id/archive', { summary: 'Archive a customer', perm: 'customer:write', params: idParams }, async (req, res) => {
  const customer = await findCustomer(req, req.valid.params.id);
  if (customer.status !== 'ARCHIVED') {
    customer.status = 'ARCHIVED';
    await customer.save();
    await audit(auditContext(req), { action: 'customer.archived', targetType: 'customer', targetId: customer._id, targetLabel: customer.name });
  }
  res.json((await present(req, [customer]))[0]);
});

r.post('/:id/restore', { summary: 'Restore an archived customer', perm: 'customer:write', params: idParams }, async (req, res) => {
  const customer = await findCustomer(req, req.valid.params.id);
  customer.status = 'ACTIVE';
  await customer.save();
  res.json((await present(req, [customer]))[0]);
});

export default r;
