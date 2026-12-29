import { describe, expect, it } from 'vitest';
import { INVITABLE_ROLES, PERMISSIONS, can, permissionsFor } from '../../src/config/permissions.js';

// PRD §4: the documented role matrix, asserted permission by permission.
describe('role permissions (PRD section 4)', () => {
  it('Owner is the only role that can delete the org, manage billing, and change roles', () => {
    for (const p of ['org:delete', 'billing:manage', 'billing:read', 'members:manage', 'org:update']) {
      expect(PERMISSIONS[p]).toEqual(['Owner']);
    }
  });

  it('Admin manages people, projects, customers, tasks and sees analytics, but not billing', () => {
    for (const p of ['members:invite', 'project:write', 'customer:write', 'task:create', 'analytics:read', 'usage:read', 'audit:read']) {
      expect(can('Admin', p), p).toBe(true);
    }
    expect(can('Admin', 'billing:manage')).toBe(false);
    expect(can('Admin', 'org:delete')).toBe(false);
    expect(can('Admin', 'members:manage')).toBe(false);
  });

  it('Manager runs projects, tasks and customers but cannot invite, see audit, usage or billing', () => {
    for (const p of ['project:write', 'task:create', 'task:update', 'customer:write', 'members:read']) {
      expect(can('Manager', p), p).toBe(true);
    }
    for (const p of ['members:invite', 'audit:read', 'usage:read', 'billing:read', 'analytics:read', 'apikeys:manage']) {
      expect(can('Manager', p), p).toBe(false);
    }
  });

  it('Member can only read their work, comment on it and update task status', () => {
    expect(permissionsFor('Member').sort()).toEqual(['project:read', 'search:use', 'task:comment', 'task:read', 'task:status'].sort());
  });

  it('API keys never get org, member, billing, audit or usage permissions', () => {
    for (const role of ['ApiRead', 'ApiWrite']) {
      for (const p of ['org:update', 'org:delete', 'members:read', 'members:invite', 'members:manage', 'billing:read', 'billing:manage', 'usage:read', 'audit:read', 'analytics:read', 'apikeys:manage']) {
        expect(can(role, p), `${role} ${p}`).toBe(false);
      }
    }
    expect(can('ApiRead', 'project:write')).toBe(false);
    expect(can('ApiWrite', 'project:write')).toBe(true);
  });

  it('unknown permissions and roles are denied by default', () => {
    expect(can('Owner', 'nope:nope')).toBe(false);
    expect(can('Intern', 'project:read')).toBe(false);
  });

  it('an Admin cannot mint another Admin; nobody can invite an Owner', () => {
    expect(INVITABLE_ROLES.Admin).toEqual(['Manager', 'Member']);
    expect(INVITABLE_ROLES.Owner).not.toContain('Owner');
    expect(INVITABLE_ROLES.Manager).toBeUndefined();
  });
});
