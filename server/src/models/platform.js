import { makeSchema, model, oid } from './base.js';

// Append-only: update/delete operations throw unless an org purge explicitly allows it.
const auditSchema = makeSchema(
  {
    actor: {
      id: oid('User'),
      type: { type: String, enum: ['user', 'apikey', 'system'], default: 'user' },
      name: String,
      email: String,
    },
    action: { type: String, required: true, index: true },
    targetType: String,
    targetId: String,
    targetLabel: String,
    metadata: { type: Object, default: {} },
    ip: String,
  },
  { tenant: true, timestamps: { createdAt: true, updatedAt: false } },
);
auditSchema.index({ organizationId: 1, createdAt: -1 });

const IMMUTABLE_OPS = ['updateOne', 'updateMany', 'findOneAndUpdate', 'findOneAndReplace', 'replaceOne', 'deleteOne', 'deleteMany', 'findOneAndDelete'];
auditSchema.pre(IMMUTABLE_OPS, { document: false, query: true }, function blockMutation() {
  if (this.getOptions().allowAuditPurge) return;
  throw new Error('Audit log entries are immutable');
});
auditSchema.pre('save', function blockResave() {
  if (!this.isNew) throw new Error('Audit log entries are immutable');
});
export const AuditLog = model('AuditLog', auditSchema);

const notificationSchema = makeSchema(
  {
    userId: oid('User', { required: true }),
    type: { type: String, required: true },
    title: { type: String, required: true },
    body: { type: String, default: '' },
    link: String,
    readAt: Date,
  },
  { tenant: true, timestamps: { createdAt: true, updatedAt: false } },
);
notificationSchema.index({ organizationId: 1, userId: 1, createdAt: -1 });
export const Notification = model('Notification', notificationSchema);

// Organization API keys: stored hashed, shown once, scoped read/write.
const apiKeySchema = makeSchema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    prefix: { type: String, required: true },
    keyHash: { type: String, required: true, unique: true },
    scope: { type: String, enum: ['read', 'write'], default: 'read' },
    createdBy: oid('User', { required: true }),
    lastUsedAt: Date,
    revokedAt: Date,
  },
  { tenant: true },
);
export const ApiKey = model('ApiKey', apiKeySchema);
