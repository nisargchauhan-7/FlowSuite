import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';
import { hasTenantFilter } from '../../src/db/tenantPlugin.js';
import { AuditLog, Customer, Invite, Membership, Project, Task } from '../../src/models/index.js';

const orgId = new mongoose.Types.ObjectId();

// The guard runs before the driver is touched, so these assertions need no database.
describe('tenant guard: unscoped queries are refused before reaching MongoDB', () => {
  it.each([
    ['Project.find', () => Project.find({}).exec()],
    ['Project.findOne by id only', () => Project.findOne({ _id: new mongoose.Types.ObjectId() }).exec()],
    ['Task.updateMany', () => Task.updateMany({ status: 'TODO' }, { status: 'DONE' }).exec()],
    ['Customer.deleteMany', () => Customer.deleteMany({}).exec()],
    ['Membership.countDocuments', () => Membership.countDocuments({}).exec()],
    ['Invite.findOneAndUpdate', () => Invite.findOneAndUpdate({ email: 'a@b.c' }, { status: 'REVOKED' }).exec()],
    ['Task.aggregate', () => Task.aggregate([{ $match: { status: 'TODO' } }]).exec()],
    ['null organizationId', () => Project.find({ organizationId: null }).exec()],
    ['undefined organizationId', () => Project.find({ organizationId: undefined }).exec()],
  ])('%s', async (_name, run) => {
    await expect(run()).rejects.toThrow(/Tenant guard/);
  });

  it('the guard recognises a proper tenant filter', () => {
    expect(hasTenantFilter({ organizationId: orgId, status: 'ACTIVE' })).toBe(true);
    expect(hasTenantFilter({})).toBe(false);
    expect(hasTenantFilter({ organizationId: null })).toBe(false);
    expect(hasTenantFilter(undefined)).toBe(false);
  });

  it('organizationId is required on every tenant-owned document', async () => {
    for (const Model of [Project, Task, Customer, Membership, Invite]) {
      const err = Model.hydrate({}).validateSync();
      expect(err.errors.organizationId, Model.modelName).toBeDefined();
    }
  });

  it('organizationId is immutable once set', () => {
    expect(Project.schema.path('organizationId').options.immutable).toBe(true);
  });
});

describe('audit log is append-only', () => {
  it.each([
    ['updateOne', () => AuditLog.updateOne({ organizationId: orgId }, { action: 'x' }).exec()],
    ['deleteMany', () => AuditLog.deleteMany({ organizationId: orgId }).exec()],
    ['findOneAndDelete', () => AuditLog.findOneAndDelete({ organizationId: orgId }).exec()],
  ])('%s is rejected', async (_n, run) => {
    await expect(run()).rejects.toThrow(/immutable/);
  });
});

// Every tenant-guard bypass must live in a known file, so a reviewer can audit them all in one place.
describe('skipTenantGuard allow-list', () => {
  it('is only used in tenantResolver.js and the maintenance job (plus the plugin itself)', () => {
    const root = path.resolve(__dirname, '../../src');
    const hits = [];
    const walk = (dir) => {
      for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, f.name);
        if (f.isDirectory()) walk(full);
        else if (fs.readFileSync(full, 'utf8').includes('skipTenantGuard')) hits.push(path.relative(root, full));
      }
    };
    walk(root);
    expect(hits.sort()).toEqual(['db/tenantPlugin.js', 'services/tenantResolver.js']);
  });
});
