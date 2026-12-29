import { Membership, Notification, User } from '../models/index.js';
import { publish } from './events.js';
import { sendMailInBackground } from './mailer.js';

export async function notifyUsers(organizationId, userIds, { type, title, body = '', link }) {
  const unique = [...new Set(userIds.filter(Boolean).map(String))];
  if (!unique.length) return;
  await Notification.insertMany(unique.map((userId) => ({ organizationId, userId, type, title, body, link })));
  publish(organizationId, { type: 'notifications' }, { userIds: unique });
}

// Email everyone in the given roles (best effort, never throws).
export async function emailRoles(organizationId, roles, message) {
  const members = await Membership.find({ organizationId, role: { $in: roles } }).select('userId');
  const users = await User.find({ _id: { $in: members.map((m) => m.userId) } }).select('email');
  for (const u of users) sendMailInBackground({ to: u.email, ...message });
}

export async function notifyRoles(organizationId, roles, payload, { exceptUserId } = {}) {
  const members = await Membership.find({ organizationId, role: { $in: roles } }).select('userId');
  const ids = members.map((m) => String(m.userId)).filter((id) => id !== String(exceptUserId));
  await notifyUsers(organizationId, ids, payload);
}
