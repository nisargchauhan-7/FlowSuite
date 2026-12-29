import { z } from 'zod';
import { ENTITLEMENTS } from '../config/plans.js';
import { notFound } from '../lib/errors.js';
import { randomToken, sha256 } from '../lib/crypto.js';
import { objectId } from '../lib/pagination.js';
import { createRoutes } from '../lib/routes.js';
import { ApiKey } from '../models/index.js';
import { audit, auditContext } from '../services/audit.js';

const r = createRoutes('/api-keys', 'API keys');

const idParams = z.object({ id: objectId });
const createBody = z.object({ name: z.string().trim().min(2).max(80), scope: z.enum(['read', 'write']).default('read') }).strict();

const view = (k) => ({
  id: String(k._id), name: k.name, prefix: k.prefix, scope: k.scope, createdAt: k.createdAt,
  lastUsedAt: k.lastUsedAt ?? null, revokedAt: k.revokedAt ?? null,
});

r.get('/', { summary: 'List API keys (secrets are never shown again)', perm: 'apikeys:manage', meter: false, auth: 'user' }, async (req, res) => {
  const keys = await ApiKey.find({ organizationId: req.auth.org._id }).sort({ createdAt: -1 });
  res.json({ items: keys.map(view) });
});

// Machine access is a plan entitlement (API_ACCESS), checked by name.
r.post('/', { summary: 'Create an API key. The secret is returned once.', perm: 'apikeys:manage', entitlement: ENTITLEMENTS.API_ACCESS, meter: false, auth: 'user', body: createBody, status: 201 }, async (req, res) => {
  const secret = `fsk_${randomToken(24)}`;
  const key = await ApiKey.create({
    organizationId: req.auth.org._id,
    name: req.valid.body.name,
    scope: req.valid.body.scope,
    prefix: secret.slice(0, 11),
    keyHash: sha256(secret),
    createdBy: req.auth.user._id,
  });
  await audit(auditContext(req), { action: 'apikey.created', targetType: 'apikey', targetId: key._id, targetLabel: key.name, metadata: { scope: key.scope } });
  res.status(201).json({ ...view(key), secret });
});

r.delete('/:id', { summary: 'Revoke an API key immediately', perm: 'apikeys:manage', meter: false, auth: 'user', params: idParams }, async (req, res) => {
  const key = await ApiKey.findOneAndUpdate(
    { _id: req.valid.params.id, organizationId: req.auth.org._id, revokedAt: null },
    { revokedAt: new Date() },
  );
  if (!key) throw notFound('API key');
  await audit(auditContext(req), { action: 'apikey.revoked', targetType: 'apikey', targetId: key._id, targetLabel: key.name });
  res.json({ ok: true });
});

export default r;
