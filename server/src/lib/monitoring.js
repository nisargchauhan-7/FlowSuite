import { env } from '../config/env.js';
import { logger } from './logger.js';

// Optional error tracking. Without SENTRY_DSN this is a no-op, so nothing is sent anywhere by default.
let sentry = null;

export async function initMonitoring() {
  if (!env.sentryDsn) return false;
  try {
    const mod = await import('@sentry/node');
    mod.init({ dsn: env.sentryDsn, environment: env.nodeEnv, tracesSampleRate: 0, sendDefaultPii: false });
    sentry = mod;
    logger.info('error tracking enabled (Sentry)');
    return true;
  } catch (e) {
    logger.warn('SENTRY_DSN is set but @sentry/node could not be loaded', { error: e });
    return false;
  }
}

export function captureException(err, context = {}) {
  if (!sentry) return;
  sentry.withScope((scope) => {
    for (const [k, v] of Object.entries(context)) scope.setTag(k, String(v));
    sentry.captureException(err);
  });
}
