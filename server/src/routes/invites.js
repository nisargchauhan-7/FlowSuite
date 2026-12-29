import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { env } from '../config/env.js';
import { badRequest, conflict, notFound, unauthorized } from '../lib/errors.js';
import { sha256 } from '../lib/crypto.js';
import { createRoutes } from '../lib/routes.js';
import { Invite, Membership, Organization, User } from '../models/index.js';
import { audit } from '../services/audit.js';
import { resolveOrgPlan } from '../services/entitlements.js';
import { notifyUsers } from '../services/notify.js';
import { startSession } from '../services/session.js';
import { inviteByTokenHash, membershipForUser } from '../services/tenantResolver.js';
import { assertWithinLimit, countSeats } from '../services/usage.js';

const r = createRoutes('/invites', 'Invites');

const tokenParams = z.object({ token: z.string().min(20).max(200) });
const acceptBody = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    password: z
      .string()
      .min(8, 'Use at least 8 characters')
      .max(128)
      .regex(/[A-Za-z]/, 'Include at least one letter')
      .regex(/\d/, 'Include at least one number'),
  })
  .strict();

async function loadPendingInvite(token) {
  const invite = await inviteByTokenHash(sha256(token));
  if (!invite || invite.status !== 'PENDING' || invite.expiresAt < new Date()) {
    throw notFound('Invite');
  }
  return invite;
}

// FR-11: public preview so the invitee sees where they are joining before they sign up.
r.get('/:token', { summary: 'Preview an invitation (public)', auth: 'public', params: tokenParams }, async (req, res) => {
  const invite = await loadPendingInvite(req.valid.params.token);
  const [org, inviter, existing] = await Promise.all([
    Organization.findById(invite.organizationId),
    User.findById(invite.invitedBy),
    User.findOne({ email: invite.email }),
  ]);
  res.json({
    organizationName: org?.name,
    invitedBy: inviter?.name,
    email: invite.email,
    role: invite.role,
    existingAccount: Boolean(existing),
    expiresAt: invite.expiresAt,
  });
});

r.post('/:token/accept', { summary: 'Accept an invitation: creates the account (or signs in an existing workspace-less account) and joins the organization', auth: 'public', params: tokenParams, body: acceptBody, status: 201 }, async (req, res) => {
  const invite = await loadPendingInvite(req.valid.params.token);
  const { name, password } = req.valid.body;
  const organizationId = invite.organizationId;

  const billing = await resolveOrgPlan(organizationId);
  const { members } = await countSeats(organizationId);
  assertWithinLimit('seats', members, billing); // the invite itself already reserved a seat

  let user = await User.findOne({ email: invite.email });
  if (user) {
    if (await membershipForUser(user._id)) {
      throw conflict('EMAIL_IN_ANOTHER_ORG', 'This account already belongs to a workspace (one workspace per person)');
    }
    if (!(await bcrypt.compare(password, user.passwordHash))) throw unauthorized('INVALID_CREDENTIALS', 'Incorrect password for this account');
  } else if (!name) {
    throw badRequest('NAME_REQUIRED', 'Enter your name to create your account');
  }

  // Claim the invite atomically so a link can be used exactly once.
  const claimed = await Invite.findOneAndUpdate(
    { _id: invite._id, organizationId, status: 'PENDING' },
    { status: 'ACCEPTED', acceptedAt: new Date() },
  );
  if (!claimed) throw notFound('Invite');

  let createdUser = false;
  try {
    if (!user) {
      user = await User.create({ name, email: invite.email, passwordHash: await bcrypt.hash(password, env.bcryptRounds), emailVerifiedAt: new Date() });
      createdUser = true;
    }
    await Membership.create({ organizationId, userId: user._id, role: invite.role, invitedBy: invite.invitedBy });
  } catch (err) {
    await Invite.updateOne({ _id: invite._id, organizationId }, { status: 'PENDING', acceptedAt: null });
    if (createdUser) await User.deleteOne({ _id: user._id });
    throw err;
  }

  await audit(
    { organizationId, actor: { id: user._id, type: 'user', name: user.name, email: user.email }, ip: req.ip },
    { action: 'invite.accepted', targetType: 'user', targetId: user._id, targetLabel: user.email, metadata: { role: invite.role } },
  );
  await notifyUsers(organizationId, [invite.invitedBy], {
    type: 'invite.accepted', title: `${user.name} joined your workspace`, body: `${user.email} accepted the invite as ${invite.role}.`, link: '/team',
  });

  const tokens = await startSession(req, res, user);
  res.status(201).json({ ...tokens, user: { id: String(user._id), name: user.name, email: user.email } });
});

export default r;
