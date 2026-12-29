import mongoose from 'mongoose';

// ---------------------------------------------------------------------------
// Tenant guard: isolation enforced at the data-access layer, not just in routes.
//
//  1. Every tenant-owned collection gets a required, immutable `organizationId`.
//  2. Every query/aggregate on those collections MUST include `organizationId`
//     in its filter, otherwise the query is refused before it reaches MongoDB.
//     A forgotten filter therefore fails loudly in development and tests instead
//     of silently leaking another company's data.
//  3. The few legitimate cross-tenant lookups (resolving a tenant from an
//     identity, webhooks, maintenance) opt out explicitly with
//     `.setOptions({ skipTenantGuard: true })`. A test pins the allowed files.
// ---------------------------------------------------------------------------

export class TenantGuardError extends Error {
  constructor(model, op) {
    super(`Tenant guard: ${op} on "${model}" was blocked because the filter has no organizationId`);
    this.name = 'TenantGuardError';
    this.code = 'TENANT_GUARD';
  }
}

const QUERY_OPS = [
  'find',
  'findOne',
  'findOneAndUpdate',
  'findOneAndDelete',
  'findOneAndReplace',
  'updateOne',
  'updateMany',
  'replaceOne',
  'deleteOne',
  'deleteMany',
  'countDocuments',
];

export const hasTenantFilter = (filter) =>
  Boolean(filter) && Object.prototype.hasOwnProperty.call(filter, 'organizationId') && filter.organizationId != null;

export function tenantPlugin(schema, { unique = false } = {}) {
  schema.add({
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      immutable: true,
      index: unique ? { unique: true } : true,
    },
  });

  schema.pre(QUERY_OPS, { document: false, query: true }, function guardQuery() {
    if (this.getOptions().skipTenantGuard) return;
    if (!hasTenantFilter(this.getFilter())) {
      throw new TenantGuardError(this.model.modelName, this.op);
    }
  });

  schema.pre('aggregate', function guardAggregate() {
    if (this.options?.skipTenantGuard) return;
    const first = this.pipeline()[0]?.$match;
    if (!hasTenantFilter(first)) {
      throw new TenantGuardError(this.model().modelName, 'aggregate');
    }
  });
}
