import { ROLES } from '../config/permissions.js';
import { makeSchema, model, oid } from './base.js';

// Accounts are global (a person logs in before we know the tenant); everything they
// can touch is tenant-owned and linked through Membership.
const userSchema = makeSchema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true },
  failedLogins: { type: Number, default: 0 },
  lockUntil: Date,
  lastLoginAt: Date,
  passwordChangedAt: Date,
  emailVerifiedAt: Date,
  // Two-factor sign-in (TOTP). The seed is stored encrypted; recovery codes only as hashes.
  twoFactor: {
    enabled: { type: Boolean, default: false },
    secretEnc: String,
    pendingSecretEnc: String,
    recoveryHashes: [String],
    lastStep: { type: Number, default: 0 },
    enabledAt: Date,
  },
});
export const User = model('User', userSchema);

// The tenant record itself.
const organizationSchema = makeSchema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  slug: { type: String, required: true, unique: true },
  ownerId: oid('User', { required: true }),
  status: { type: String, enum: ['ACTIVE'], default: 'ACTIVE' },
});
export const Organization = model('Organization', organizationSchema);

// One membership per user (FR-13): the unique index on userId enforces it in the database.
const membershipSchema = makeSchema(
  {
    userId: oid('User', { required: true, unique: true }),
    role: { type: String, enum: ROLES, required: true },
    invitedBy: oid('User'),
    joinedAt: { type: Date, default: Date.now },
  },
  { tenant: true },
);
membershipSchema.index({ organizationId: 1, role: 1 });
export const Membership = model('Membership', membershipSchema);

const inviteSchema = makeSchema(
  {
    email: { type: String, required: true, lowercase: true, trim: true },
    role: { type: String, enum: ['Admin', 'Manager', 'Member'], required: true },
    tokenHash: { type: String, required: true, unique: true },
    invitedBy: oid('User', { required: true }),
    status: { type: String, enum: ['PENDING', 'ACCEPTED', 'REVOKED'], default: 'PENDING' },
    expiresAt: { type: Date, required: true },
    acceptedAt: Date,
  },
  { tenant: true },
);
inviteSchema.index({ organizationId: 1, status: 1, email: 1 });
export const Invite = model('Invite', inviteSchema);

// Refresh tokens are opaque, hashed at rest, rotated on use and revocable (sessions list).
const refreshTokenSchema = makeSchema({
  userId: oid('User', { required: true, index: true }),
  tokenHash: { type: String, required: true, unique: true },
  familyId: { type: String, required: true, index: true },
  expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
  revokedAt: Date,
  rotatedAt: Date, // set only when the token was exchanged for a new one (not on logout/reset)
  lastUsedAt: Date,
  userAgent: String,
  ip: String,
});
export const RefreshToken = model('RefreshToken', refreshTokenSchema);

const passwordResetSchema = makeSchema({
  userId: oid('User', { required: true, index: true }),
  tokenHash: { type: String, required: true, unique: true },
  expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
  usedAt: Date,
});
export const PasswordReset = model('PasswordReset', passwordResetSchema);

const emailVerificationSchema = makeSchema({
  userId: oid('User', { required: true, index: true }),
  tokenHash: { type: String, required: true, unique: true },
  expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
  usedAt: Date,
});
export const EmailVerification = model('EmailVerification', emailVerificationSchema);
