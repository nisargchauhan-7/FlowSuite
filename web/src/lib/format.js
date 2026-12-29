export const fmtDate = (d, opts = { day: 'numeric', month: 'short', year: 'numeric' }) =>
  d ? new Date(d).toLocaleDateString('en-IN', opts) : '—';

export const fmtDateTime = (d) =>
  d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';

export function timeAgo(d) {
  const s = Math.round((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return 'just now';
  let out = `${Math.floor(s / 86400)} days ago`;
  if (s < 3600) out = `${Math.floor(s / 60)} min ago`;
  else if (s < 86400) out = `${Math.floor(s / 3600)} hr ago`;
  else if (Math.floor(s / 86400) === 1) out = 'yesterday';
  return out;
}

export const inr = (n) => (n === 0 ? '₹0' : `₹${Number(n).toLocaleString('en-IN', Number.isInteger(Number(n)) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
export const initials = (name = '?') => name.split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
export const firstName = (name = '') => name.split(/\s+/)[0];
export const compactNum = (n) => new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
export const limitText = (n) => (n == null ? 'Unlimited' : n.toLocaleString('en-IN'));
export const isOverdue = (task) => task.dueDate && task.status !== 'DONE' && new Date(task.dueDate) < new Date();
export const toInputDate = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');

export const STATUS_LABEL = { TODO: 'To do', IN_PROGRESS: 'In progress', DONE: 'Done' };
export const PROJECT_STATUS_LABEL = { ACTIVE: 'Active', ON_HOLD: 'On hold', COMPLETED: 'Completed', ARCHIVED: 'Archived' };
export const PRIORITY_LABEL = { LOW: 'Low', MEDIUM: 'Medium', HIGH: 'High' };
export const SUB_STATUS_LABEL = { ACTIVE: 'Active', TRIALING: 'Trial', PAST_DUE: 'Past due', CANCELLED: 'Cancelling', EXPIRED: 'Expired' };

export const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};

export const ACTION_LABEL = {
  'org.created': 'Created the workspace',
  'org.updated': 'Renamed the workspace',
  'member.invited': 'Invited',
  'invite.revoked': 'Revoked invite for',
  'invite.regenerated': 'Regenerated invite for',
  'invite.accepted': 'Joined the workspace',
  'member.role_changed': 'Changed role of',
  'member.removed': 'Removed',
  'plan.changed': 'Plan changed',
  'billing.payment_failed': 'Payment failed',
  'project.created': 'Created project',
  'project.archived': 'Archived project',
  'project.restored': 'Restored project',
  'customer.archived': 'Archived customer',
  'apikey.created': 'Created API key',
  'apikey.revoked': 'Revoked API key',
  'user.password_changed': 'Changed password',
  'user.password_reset': 'Reset password',
  'customer.imported': 'Imported customers',
  'user.2fa_enabled': 'Turned on two-factor sign-in',
  'user.2fa_disabled': 'Turned off two-factor sign-in',
  'user.locked': 'Account locked after failed logins',
};

export const dayKey = (d) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
export const checklistProgress = (task) => {
  const total = task.checklist?.length ?? 0;
  return { total, done: total ? task.checklist.filter((c) => c.done).length : 0 };
};
