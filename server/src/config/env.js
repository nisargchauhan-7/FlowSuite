import { existsSync } from 'node:fs';

// Load server/.env when present (Node 20.12+). Real environment variables always win.
if (existsSync('.env') && typeof process.loadEnvFile === 'function') {
  try {
    process.loadEnvFile('.env');
  } catch {
    /* ignore a malformed .env; validation below reports what is missing */
  }
}

const e = process.env;
const num = (v, d) => (v === undefined || v === '' ? d : Number(v));
const nodeEnv = e.NODE_ENV || 'development';
const DEV_SECRET = 'dev-only-secret-change-me-dev-only-secret-change-me';

export const env = {
  nodeEnv,
  isProd: nodeEnv === 'production',
  isTest: nodeEnv === 'test',
  port: num(e.PORT, 4000),
  mongoUri: e.MONGO_URI || 'mongodb://127.0.0.1:27017/flowsuite',
  jwtSecret: e.JWT_SECRET || DEV_SECRET,
  accessTtlMin: num(e.ACCESS_TOKEN_TTL_MIN, 15),
  refreshTtlDays: num(e.REFRESH_TOKEN_TTL_DAYS, 30),
  resetTtlMin: num(e.RESET_TOKEN_TTL_MIN, 60),
  inviteTtlDays: num(e.INVITE_TTL_DAYS, 7),
  appUrl: (e.APP_URL || 'http://localhost:5173').replace(/\/$/, ''),
  corsOrigins: (e.CORS_ORIGINS || e.APP_URL || 'http://localhost:5173').split(',').map((s) => s.trim()),
  bcryptRounds: num(e.BCRYPT_ROUNDS, nodeEnv === 'test' ? 4 : 12),
  // Reset/invite links are shown in API responses (and logged) because email delivery is out of scope.
  exposeDevLinks: e.EXPOSE_DEV_LINKS ? e.EXPOSE_DEV_LINKS === 'true' : nodeEnv !== 'production',
  cookieSecure: e.COOKIE_SECURE ? e.COOKIE_SECURE === 'true' : nodeEnv === 'production',
  maxFailedLogins: num(e.MAX_FAILED_LOGINS, 5),
  lockMinutes: num(e.LOCK_MINUTES, 15),
  graceDays: num(e.PAST_DUE_GRACE_DAYS, 7),
  trustProxy: num(e.TRUST_PROXY, 0),
  globalRateLimit: num(e.RATE_LIMIT_PER_MIN, 600),
  authRateLimit: num(e.AUTH_RATE_LIMIT_PER_15MIN, 40),
  stripe: {
    secretKey: e.STRIPE_SECRET_KEY || '',
    webhookSecret: e.STRIPE_WEBHOOK_SECRET || '',
  },
  // "stripe" uses Stripe test-mode keys; "sandbox" is the built-in simulator (no keys needed).
  billingMode: e.BILLING_MODE || (e.STRIPE_SECRET_KEY ? 'stripe' : 'sandbox'),
  seedPlans: e.SEED_PLANS !== 'false',
  // Email: with no SMTP_HOST the mailer logs messages instead of sending (and dev links stay in API responses).
  smtp: {
    host: e.SMTP_HOST || '',
    port: num(e.SMTP_PORT, 587),
    secure: e.SMTP_SECURE === 'true',
    user: e.SMTP_USER || '',
    pass: e.SMTP_PASS || '',
    from: e.MAIL_FROM || 'FlowSuite <no-reply@flowsuite.local>',
  },
  verifyTtlHours: num(e.VERIFY_TOKEN_TTL_HOURS, 48),
  logLevel: e.LOG_LEVEL || (nodeEnv === 'test' ? 'silent' : 'info'),
  sentryDsn: e.SENTRY_DSN || '',
  // Single-service deployment: when set, the API also serves the built web app from this folder.
  webDir: e.SERVE_WEB_DIR || '',
};

if (env.isProd && (env.jwtSecret === DEV_SECRET || env.jwtSecret.length < 32)) {
  throw new Error('JWT_SECRET must be set to a random string of at least 32 characters in production');
}
if (env.billingMode === 'stripe' && !env.stripe.secretKey.startsWith('sk_test_') && !env.isTest) {
  throw new Error('Only Stripe TEST keys (sk_test_...) are allowed for this project');
}
