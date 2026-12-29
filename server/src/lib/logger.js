import { env } from '../config/env.js';

// Tiny structured logger: one JSON object per line in production (easy to ship to any log tool),
// readable single lines in development. No dependency, honours LOG_LEVEL.
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 99 };
const threshold = LEVELS[env.logLevel] ?? LEVELS.info;

const REDACT = /pass(word)?|token|secret|authorization|cookie|key/i;
const safe = (value, depth = 0) => {
  if (value instanceof Error) return { name: value.name, message: value.message, stack: env.isProd ? undefined : value.stack };
  if (depth > 3 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => safe(v, depth + 1));
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, REDACT.test(k) ? '[redacted]' : safe(v, depth + 1)]));
};

function write(level, msg, fields) {
  if (LEVELS[level] < threshold) return;
  const entry = { time: new Date().toISOString(), level, msg, ...(fields ? safe(fields) : {}) };
  const line = env.isProd
    ? JSON.stringify(entry)
    : `${entry.time.slice(11, 23)} ${level.toUpperCase().padEnd(5)} ${msg}${fields ? ` ${JSON.stringify(safe(fields))}` : ''}`;
  (level === 'error' || level === 'warn' ? process.stderr : process.stdout).write(`${line}\n`);
}

export const logger = {
  debug: (msg, fields) => write('debug', msg, fields),
  info: (msg, fields) => write('info', msg, fields),
  warn: (msg, fields) => write('warn', msg, fields),
  error: (msg, fields) => write('error', msg, fields),
  safe,
};
