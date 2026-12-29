import { AuditLog } from '../models/index.js';

// Action names are dotted: "<area>.<verb>". The UI filters on the area prefix.
export const AUDIT_ACTIONS = [
  'org.created',
  'org.updated',
  'member.invited',
  'invite.revoked',
  'invite.regenerated',
  'invite.accepted',
  'member.role_changed',
  'member.removed',
  'plan.changed',
  'billing.payment_failed',
  'project.created',
  'project.archived',
  'project.restored',
  'customer.archived',
  'apikey.created',
  'apikey.revoked',
  'user.password_changed',
  'user.password_reset',
  'user.locked',
];

export const auditContext = (req) => ({ organizationId: req.auth.org._id, actor: req.actor, ip: req.ip });

export function audit(ctx, { action, targetType, targetId, targetLabel, metadata = {} }) {
  const actor = ctx.actor || { type: 'system', name: 'FlowSuite' };
  return AuditLog.create({
    organizationId: ctx.organizationId,
    actor: { id: actor.id, type: actor.type || 'user', name: actor.name, email: actor.email },
    action,
    targetType,
    targetId: targetId ? String(targetId) : undefined,
    targetLabel,
    metadata,
    ip: ctx.ip,
  });
}

export const SYSTEM_ACTOR = { type: 'system', name: 'FlowSuite' };
