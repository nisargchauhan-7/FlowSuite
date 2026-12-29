import { badRequest } from '../lib/errors.js';
import { Membership, Project, User } from '../models/index.js';

// id -> { id, name, email } for a batch of user ids (used to label assignees, creators, members).
export async function userMap(ids) {
  const unique = [...new Set(ids.filter(Boolean).map(String))];
  if (!unique.length) return new Map();
  const users = await User.find({ _id: { $in: unique } }).select('name email');
  return new Map(users.map((u) => [String(u._id), { id: String(u._id), name: u.name, email: u.email }]));
}

// Every id supplied by a client must belong to the caller's organization. Ids from another
// tenant are indistinguishable from non-existent ones, so nothing about other tenants leaks.
export async function assertOrgMembers(organizationId, ids) {
  const unique = [...new Set(ids.map(String))];
  if (!unique.length) return;
  const found = await Membership.countDocuments({ organizationId, userId: { $in: unique } });
  if (found !== unique.length) throw badRequest('INVALID_MEMBER', 'One or more people are not members of this workspace');
}

export async function assertOrgProjects(organizationId, ids) {
  const unique = [...new Set(ids.map(String))];
  if (!unique.length) return;
  const found = await Project.countDocuments({ organizationId, _id: { $in: unique } });
  if (found !== unique.length) throw badRequest('INVALID_PROJECT', 'One or more projects do not exist in this workspace');
}
