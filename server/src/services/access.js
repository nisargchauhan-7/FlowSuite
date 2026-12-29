// Row-level visibility rules (PRD FR-23): Members only ever see work they are assigned to.
// API keys and Owner/Admin/Manager see the whole organization.
export const isMemberRole = (req) => req.auth.role === 'Member';

export const projectScope = (req) => ({
  organizationId: req.auth.org._id,
  ...(isMemberRole(req) ? { memberIds: req.auth.user._id } : {}),
});

export const taskScope = (req) => ({
  organizationId: req.auth.org._id,
  ...(isMemberRole(req) ? { assigneeId: req.auth.user._id } : {}),
});
