import crypto from 'node:crypto';
import { env } from '../config/env.js';

// AES-256-GCM for secrets that must be recoverable (the 2FA seed). The key is derived from JWT_SECRET,
// so rotating JWT_SECRET also invalidates stored seeds: users would need to set 2FA up again.
const key = () => crypto.createHash('sha256').update(`flowsuite:secretbox:${env.jwtSecret}`).digest();

export function seal(plain) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString('base64')).join('.');
}

export function open(boxed) {
  const [iv, tag, enc] = String(boxed).split('.').map((p) => Buffer.from(p, 'base64'));
  const d = crypto.createDecipheriv('aes-256-gcm', key(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
}
