// Single source of truth for role-based access control.
// Every route declares the permission it needs; the middleware looks it up here.
// Roles ApiRead / ApiWrite are the pseudo-roles used by organization API keys.

export const ROLES = ['Owner', 'Admin', 'Manager', 'Member'];
export const API_ROLES = ['ApiRead', 'ApiWrite'];

const OA = ['Owner', 'Admin'];
const OAM = ['Owner', 'Admin', 'Manager'];
const ALL = ['Owner', 'Admin', 'Manager', 'Member'];

export const PERMISSIONS = {
  'org:update': ['Owner'],
  'org:delete': ['Owner'],

  'members:read': OAM,
  'members:invite': OA,
  'members:manage': ['Owner'], // change role / remove (FR-12)

  'project:read': [...ALL, 'ApiRead', 'ApiWrite'], // Members only see assigned ones (handler narrows)
  'project:write': [...OAM, 'ApiWrite'],

  'task:read': [...ALL, 'ApiRead', 'ApiWrite'], // Members only see assigned ones
  'task:create': [...OAM, 'ApiWrite'],
  'task:update': [...OAM, 'ApiWrite'],
  'task:status': [...ALL, 'ApiWrite'], // Members: own tasks only (handler narrows)
  'task:delete': [...OAM, 'ApiWrite'],
  'task:comment': [...ALL, 'ApiWrite'], // Members: only on tasks assigned to them (handler narrows)

  'customer:read': [...OAM, 'ApiRead', 'ApiWrite'],
  'customer:write': [...OAM, 'ApiWrite'],

  'billing:read': ['Owner'],
  'billing:manage': ['Owner'],
  'usage:read': OA,
  'audit:read': OA,
  'analytics:read': OA,
  'apikeys:manage': OA,
  'search:use': [...ALL, 'ApiRead', 'ApiWrite'],
};

export const can = (role, permission) => Boolean(PERMISSIONS[permission]?.includes(role));

export const permissionsFor = (role) => Object.keys(PERMISSIONS).filter((p) => can(role, p));

// Who may invite whom (prevents an Admin from minting another Admin).
export const INVITABLE_ROLES = {
  Owner: ['Admin', 'Manager', 'Member'],
  Admin: ['Manager', 'Member'],
};
