import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { unauthorized } from '../lib/errors.js';
import { randomToken, sha256 } from '../lib/crypto.js';
import { RefreshToken, User } from '../models/index.js';

const ISSUER = 'flowsuite';

export const signAccessToken = (userId) =>
  jwt.sign({ sub: String(userId), typ: 'access' }, env.jwtSecret, {
    expiresIn: `${env.accessTtlMin}m`,
    issuer: ISSUER,
  });

export function verifyAccessToken(token) {
  const payload = jwt.verify(token, env.jwtSecret, { issuer: ISSUER });
  if (payload.typ !== 'access') throw new Error('wrong token type');
  return payload;
}

export async function issueRefreshToken(user, meta = {}, familyId) {
  const raw = randomToken(48);
  const doc = await RefreshToken.create({
    userId: user._id,
    tokenHash: sha256(raw),
    familyId: familyId || crypto.randomUUID(),
    expiresAt: new Date(Date.now() + env.refreshTtlDays * 86400000),
    userAgent: meta.userAgent?.slice(0, 200),
    ip: meta.ip,
    lastUsedAt: new Date(),
  });
  return { raw, doc };
}

// Rotation with reuse detection: presenting an already-rotated token (outside a short
// race window for parallel tabs) revokes the whole token family — the thief and the
// victim are both signed out, which is the safe default.
const RACE_WINDOW_MS = 10_000;

export async function rotateRefreshToken(raw, meta = {}) {
  if (!raw) throw unauthorized('NO_REFRESH_TOKEN', 'Please sign in again');
  const doc = await RefreshToken.findOne({ tokenHash: sha256(raw) });
  if (!doc) throw unauthorized('INVALID_REFRESH_TOKEN', 'Please sign in again');

  if (doc.revokedAt) {
    // Revoked by logout / password reset / session removal: never usable again.
    if (!doc.rotatedAt) throw unauthorized('REFRESH_TOKEN_REVOKED', 'Please sign in again');
    // Already exchanged once. Only a replay inside the short race window (two tabs
    // refreshing together) is tolerated; later replays mean the token was stolen.
    if (Date.now() - doc.rotatedAt.getTime() > RACE_WINDOW_MS) {
      await RefreshToken.updateMany({ familyId: doc.familyId, revokedAt: null }, { revokedAt: new Date() });
      throw unauthorized('REFRESH_TOKEN_REUSED', 'This session was signed out for your safety. Please sign in again.');
    }
  } else {
    doc.revokedAt = new Date();
    doc.rotatedAt = doc.revokedAt;
    await doc.save();
  }
  if (doc.expiresAt < new Date()) throw unauthorized('REFRESH_TOKEN_EXPIRED', 'Your session expired. Please sign in again.');

  const user = await User.findById(doc.userId);
  if (!user) throw unauthorized('INVALID_REFRESH_TOKEN', 'Please sign in again');
  const next = await issueRefreshToken(user, meta, doc.familyId);
  return { user, raw: next.raw };
}

export async function revokeRefreshToken(raw) {
  if (!raw) return;
  await RefreshToken.updateOne({ tokenHash: sha256(raw), revokedAt: null }, { revokedAt: new Date() });
}

export const revokeAllForUser = (userId) =>
  RefreshToken.updateMany({ userId, revokedAt: null }, { revokedAt: new Date() });
