import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';

export function requestId(req, res, next) {
  req.id = req.headers['x-request-id']?.toString().slice(0, 64) || crypto.randomUUID();
  res.setHeader('X-Request-Id', req.id);
  next();
}

export function requestLogger(req, res, next) {
  if (env.isTest) return next();
  const start = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    const level = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info';
    // Path only (no query string): reset and invite tokens never end up in logs.
    logger[level]('request', {
      method: req.method, path: req.originalUrl.split('?')[0], status: res.statusCode, ms: Math.round(ms),
      requestId: req.id, org: req.auth?.org ? String(req.auth.org._id) : undefined, user: req.auth?.user ? String(req.auth.user._id) : undefined,
    });
  });
  next();
}

// Defence in depth against NoSQL operator injection: drop any key that starts with "$"
// or contains "." from request bodies. (zod validation is the primary control.)
const clean = (value) => {
  if (Array.isArray(value)) return value.map(clean);
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (k.startsWith('$') || k.includes('.')) continue;
      out[k] = clean(v);
    }
    return out;
  }
  return value;
};

export function sanitizeBody(req, _res, next) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) req.body = clean(req.body);
  next();
}

export const sanitizeValue = clean;
