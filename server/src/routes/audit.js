import { z } from 'zod';
import { ENTITLEMENTS } from '../config/plans.js';
import { escapeRegex } from '../lib/crypto.js';
import { toCsv } from '../lib/csv.js';
import { objectId, pageQuery, paginate } from '../lib/pagination.js';
import { createRoutes } from '../lib/routes.js';
import { AuditLog } from '../models/index.js';
import { AUDIT_ACTIONS } from '../services/audit.js';

const r = createRoutes('/audit', 'Audit log');

const filters = z.object({
  action: z.string().trim().max(60).optional(), // exact ("member.removed") or area ("member")
  actorId: objectId.optional(),
  q: z.string().trim().max(100).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});
const listQuery = pageQuery.merge(filters);

function buildFilter(req, { action, actorId, q, from, to }) {
  const filter = { organizationId: req.auth.org._id };
  if (action) filter.action = action.includes('.') ? action : { $regex: `^${escapeRegex(action)}\\.` };
  if (actorId) filter['actor.id'] = actorId;
  if (q) filter.targetLabel = { $regex: escapeRegex(q), $options: 'i' };
  if (from || to) filter.createdAt = { ...(from && { $gte: from }), ...(to && { $lte: to }) };
  return filter;
}

r.get('/', { summary: 'Paginated, filterable audit log (Owner, Admin)', perm: 'audit:read', query: listQuery }, async (req, res) => {
  const { page, limit, ...f } = req.valid.query;
  res.json(await paginate(AuditLog, buildFilter(req, f), { page, limit }));
});

r.get('/actions', { summary: 'Known audit action names (for the filter dropdown)', perm: 'audit:read', meter: false }, (_req, res) => {
  res.json({ items: AUDIT_ACTIONS });
});

r.get('/export', { summary: 'Download the filtered audit log as CSV (plan entitlement AUDIT_EXPORT)', perm: 'audit:read', entitlement: ENTITLEMENTS.AUDIT_EXPORT, query: filters }, async (req, res) => {
  const rows = await AuditLog.find(buildFilter(req, req.valid.query)).sort({ createdAt: -1 }).limit(5000);
  const csv = toCsv(
    [
      { label: 'When (UTC)', value: (x) => x.createdAt },
      { label: 'Actor', value: (x) => x.actor?.name },
      { label: 'Actor email', value: (x) => x.actor?.email },
      { label: 'Action', value: (x) => x.action },
      { label: 'Target', value: (x) => x.targetLabel },
      { label: 'Details', value: (x) => x.metadata },
      { label: 'IP', value: (x) => x.ip },
    ],
    rows,
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="flowsuite-audit-log.csv"');
  res.send(csv);
});

export default r;
