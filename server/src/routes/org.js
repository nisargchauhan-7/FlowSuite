import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { env } from '../config/env.js';
import { INVITABLE_ROLES, can } from '../config/permissions.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { randomToken, sha256, slugify } from '../lib/crypto.js';
import { objectId } from '../lib/pagination.js';
import { createRoutes } from '../lib/routes.js';
import {
  ApiKey, AuditLog, BillingEvent, CheckoutSession, Customer, Invite, Invoice, Membership, Notification,
  Organization, Project, Subscription, Task, UsageCounter, User,
} from '../models/index.js';
import { audit, auditContext } from '../services/audit.js';
import { cancelProviderSubscription } from '../services/billing.js';
import { userMap } from '../services/lookup.js';
import { invite as inviteEmail } from '../services/emailTemplates.js';
import { sendMailInBackground } from '../services/mailer.js';
import { notifyUsers } from '../services/notify.js';
import { revokeAllForUser } from '../services/tokens.js';
import { membershipForUser } from '../services/tenantResolver.js';
import { assertCanAddSeat } from '../services/usage.js';

const r = createRoutes('/org', 'Organization');

const idParams = z.object({ id: objectId });
const userParams = z.object({ userId: objectId });
const nameBody = z.object({ name: z.string().trim().min(2).max(80) }).strict();
const inviteBody = z
  .object({
    email: z.string().trim().toLowerCase().email('Enter a valid email address').max(200),
    role: z.enum(['Admin', 'Manager', 'Member']),
  })
  .strict();
const roleBody = z.object({ role: z.enum(['Admin', 'Manager', 'Member']) }).strict();
const deleteBody = z.object({ password: z.string().min(1).max(128), confirmName: z.string().min(1).max(80) }).strict();

const inviteUrl = (raw) => `${env.appUrl}/accept-invite?token=${raw}`;
const inviteView = (i, raw) => ({
  id: String(i._id),
  email: i.email,
  role: i.role,
  status: i.status,
  expiresAt: i.expiresAt,
  expired: i.expiresAt < new Date(),
  createdAt: i.createdAt,
  ...(raw ? { inviteUrl: inviteUrl(raw) } : {}),
});

// --------------------------------------------------------------------- the organization
r.get('/', { summary: 'The current organization', auth: 'user', meter: false }, async (req, res) => {
  const { org, role } = req.auth;
  res.json({ id: String(org._id), name: org.name, slug: org.slug, createdAt: org.createdAt, role });
});

r.post('/', { summary: 'Create a workspace (only for signed-in users who currently have none)', auth: 'user-no-org', body: nameBody, status: 201 }, async (req, res) => {
  if (req.auth.membership) throw conflict('ALREADY_IN_ORG', 'You already belong to a workspace');
  const { user } = req.auth;
  const org = await Organization.create({
    name: req.valid.body.name,
    slug: `${slugify(req.valid.body.name)}-${crypto.randomBytes(3).toString('hex')}`,
    ownerId: user._id,
  });
  await Membership.create({ organizationId: org._id, userId: user._id, role: 'Owner' });
  await Subscription.create({ organizationId: org._id, planKey: 'free', status: 'ACTIVE', provider: 'none' });
  await audit(
    { organizationId: org._id, actor: req.actor, ip: req.ip },
    { action: 'org.created', targetType: 'organization', targetId: org._id, targetLabel: org.name },
  );
  res.status(201).json({ id: String(org._id), name: org.name });
});

r.patch('/', { summary: 'Rename the organization (Owner)', perm: 'org:update', body: nameBody }, async (req, res) => {
  const before = req.auth.org.name;
  req.auth.org.name = req.valid.body.name;
  await req.auth.org.save();
  await audit(auditContext(req), {
    action: 'org.updated', targetType: 'organization', targetId: req.auth.org._id,
    targetLabel: req.auth.org.name, metadata: { from: before, to: req.auth.org.name },
  });
  res.json({ id: String(req.auth.org._id), name: req.auth.org.name });
});

r.delete('/', { summary: 'Permanently delete the organization and all of its data (Owner, password required)', perm: 'org:delete', body: deleteBody }, async (req, res) => {
  const { org, user } = req.auth;
  const { password, confirmName } = req.valid.body;
  if (confirmName !== org.name) throw badRequest('CONFIRMATION_MISMATCH', 'Type the organization name exactly to confirm');
  if (!(await bcrypt.compare(password, user.passwordHash))) throw badRequest('WRONG_PASSWORD', 'Your password is incorrect');

  const organizationId = org._id;
  const sub = await Subscription.findOne({ organizationId });
  await cancelProviderSubscription(sub).catch(() => {}); // best effort: never block deletion on Stripe

  const memberIds = (await Membership.find({ organizationId }).select('userId')).map((m) => m.userId);
  for (const Model of [Task, Project, Customer, Invite, Notification, ApiKey, Invoice, CheckoutSession, BillingEvent, UsageCounter, Subscription, Membership]) {
    await Model.deleteMany({ organizationId });
  }
  await AuditLog.deleteMany({ organizationId }).setOptions({ allowAuditPurge: true });
  await Organization.deleteOne({ _id: organizationId });
  await Promise.all(memberIds.map((id) => revokeAllForUser(id)));
  res.json({ ok: true });
});

// --------------------------------------------------------------------- members (FR-10..14)
r.get('/members', { summary: 'List members (and pending invites for Owner/Admin)', perm: 'members:read' }, async (req, res) => {
  const organizationId = req.auth.org._id;
  const memberships = await Membership.find({ organizationId }).sort({ createdAt: 1 });
  const users = await userMap(memberships.map((m) => m.userId));
  const members = memberships.map((m) => ({
    userId: String(m.userId),
    name: users.get(String(m.userId))?.name ?? 'Unknown',
    email: users.get(String(m.userId))?.email ?? '',
    role: m.role,
    joinedAt: m.joinedAt,
    isYou: String(m.userId) === String(req.auth.user?._id),
  }));
  let invites = [];
  if (can(req.auth.role, 'members:invite')) {
    const rows = await Invite.find({ organizationId, status: 'PENDING' }).sort({ createdAt: -1 });
    invites = rows.map((i) => inviteView(i));
  }
  res.json({ members, invites });
});

r.post('/invites', { summary: 'Invite someone by email (Owner/Admin). Counts against the seat limit.', perm: 'members:invite', body: inviteBody, status: 201 }, async (req, res) => {
  const { email, role } = req.valid.body;
  const { org, user, billing } = req.auth;
  if (!INVITABLE_ROLES[req.auth.role]?.includes(role)) {
    throw forbidden('ROLE_NOT_INVITABLE', `A ${req.auth.role} cannot invite someone as ${role}`);
  }

  const existing = await User.findOne({ email });
  if (existing) {
    const m = await membershipForUser(existing._id);
    if (m && String(m.organizationId) === String(org._id)) throw conflict('ALREADY_MEMBER', 'This person is already in your workspace');
    if (m) throw conflict('EMAIL_IN_ANOTHER_ORG', 'This email already belongs to a different workspace (one workspace per person)');
  }
  const pending = await Invite.findOne({ organizationId: org._id, email, status: 'PENDING', expiresAt: { $gt: new Date() } });
  if (pending) throw conflict('INVITE_EXISTS', 'There is already a pending invite for this email. Regenerate its link instead.');

  await assertCanAddSeat(org._id, billing); // FR-43: blocked with an actionable message

  const raw = randomToken(32);
  const invite = await Invite.create({
    organizationId: org._id,
    email,
    role,
    tokenHash: sha256(raw),
    invitedBy: user._id,
    expiresAt: new Date(Date.now() + env.inviteTtlDays * 86400000),
  });
  await audit(auditContext(req), {
    action: 'member.invited', targetType: 'invite', targetId: invite._id, targetLabel: email, metadata: { role },
  });
  sendMailInBackground({ to: email, ...inviteEmail({ organizationName: org.name, invitedBy: user.name, role, url: inviteUrl(raw) }) });
  res.status(201).json(inviteView(invite, raw));
});

r.post('/invites/:id/regenerate', { summary: 'Issue a fresh link for a pending invite', perm: 'members:invite', params: idParams }, async (req, res) => {
  const invite = await Invite.findOne({ _id: req.valid.params.id, organizationId: req.auth.org._id, status: 'PENDING' });
  if (!invite) throw notFound('Invite');
  const raw = randomToken(32);
  invite.tokenHash = sha256(raw);
  invite.expiresAt = new Date(Date.now() + env.inviteTtlDays * 86400000);
  await invite.save();
  await audit(auditContext(req), { action: 'invite.regenerated', targetType: 'invite', targetId: invite._id, targetLabel: invite.email });
  sendMailInBackground({ to: invite.email, ...inviteEmail({ organizationName: req.auth.org.name, invitedBy: req.auth.user.name, role: invite.role, url: inviteUrl(raw) }) });
  res.json(inviteView(invite, raw));
});

r.delete('/invites/:id', { summary: 'Revoke a pending invite', perm: 'members:invite', params: idParams }, async (req, res) => {
  const invite = await Invite.findOneAndUpdate(
    { _id: req.valid.params.id, organizationId: req.auth.org._id, status: 'PENDING' },
    { status: 'REVOKED' },
  );
  if (!invite) throw notFound('Invite');
  await audit(auditContext(req), { action: 'invite.revoked', targetType: 'invite', targetId: invite._id, targetLabel: invite.email });
  res.json({ ok: true });
});

r.patch('/members/:userId', { summary: 'Change a member\'s role (Owner only)', perm: 'members:manage', params: userParams, body: roleBody }, async (req, res) => {
  const { userId } = req.valid.params;
  const organizationId = req.auth.org._id;
  const target = await Membership.findOne({ organizationId, userId });
  if (!target) throw notFound('Member');
  if (target.role === 'Owner') throw badRequest('CANNOT_MODIFY_OWNER', 'The Owner\'s role cannot be changed');

  const from = target.role;
  const to = req.valid.body.role;
  if (from !== to) {
    target.role = to;
    await target.save();
    const targetUser = await User.findById(userId);
    await audit(auditContext(req), {
      action: 'member.role_changed', targetType: 'user', targetId: userId,
      targetLabel: targetUser?.email, metadata: { from, to },
    });
    await notifyUsers(organizationId, [userId], {
      type: 'member.role_changed', title: `Your role is now ${to}`, body: `${req.auth.user.name} changed your role from ${from} to ${to}.`,
    });
  }
  res.json({ userId: String(userId), role: target.role });
});

r.delete('/members/:userId', { summary: 'Remove a member (Owner only); their tasks become unassigned', perm: 'members:manage', params: userParams }, async (req, res) => {
  const { userId } = req.valid.params;
  const organizationId = req.auth.org._id;
  const target = await Membership.findOne({ organizationId, userId });
  if (!target) throw notFound('Member');
  if (target.role === 'Owner') throw badRequest('CANNOT_MODIFY_OWNER', 'The Owner cannot be removed');

  const targetUser = await User.findById(userId);
  await Membership.deleteOne({ organizationId, userId });
  await Task.updateMany({ organizationId, assigneeId: userId }, { $unset: { assigneeId: '' } });
  await Project.updateMany({ organizationId, memberIds: userId }, { $pull: { memberIds: userId } });
  await Notification.deleteMany({ organizationId, userId });
  await revokeAllForUser(userId);
  await audit(auditContext(req), {
    action: 'member.removed', targetType: 'user', targetId: userId, targetLabel: targetUser?.email, metadata: { role: target.role },
  });
  res.json({ ok: true });
});

export { inviteView };
export default r;
