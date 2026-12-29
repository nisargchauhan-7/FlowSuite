import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env.js';
import { tooMany } from './lib/errors.js';
import { buildOpenApi } from './lib/openapi.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { requestId, requestLogger, sanitizeBody } from './middleware/security.js';
import { broadcastChanges } from './services/events.js';
import { apiRouter } from './routes/index.js';

// The web app has one small inline script (it sets the theme before first paint). Allow exactly that script
// by its hash, so the strict Content-Security-Policy still blocks any other inline script.
function webCsp(webDir) {
  const html = readFileSync(path.join(webDir, 'index.html'), 'utf8');
  const hashes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);
  return { directives: { ...helmet.contentSecurityPolicy.getDefaultDirectives(), 'script-src': ["'self'", ...hashes], 'upgrade-insecure-requests': null } };
}

const limiter = (limit, windowMs, message) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: () => env.isTest && !process.env.TEST_RATE_LIMITS,
    handler: (_req, _res, next) => next(tooMany('RATE_LIMITED', message)),
  });

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', env.trustProxy);
  app.set('query parser', 'simple'); // flat query strings only: no nested objects reach zod

  app.use(requestId);
  app.use(requestLogger);
  app.use(broadcastChanges);

  // Swagger UI needs inline scripts, so it is mounted before the strict helmet defaults.
  const spec = buildOpenApi();
  app.get('/api/openapi.json', (_req, res) => res.json(spec));
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(spec, { customSiteTitle: 'FlowSuite API docs' }));

  app.use(helmet(env.webDir ? { contentSecurityPolicy: webCsp(env.webDir) } : undefined));
  app.use(cors({ origin: env.corsOrigins, credentials: true }));
  app.use('/api', limiter(env.globalRateLimit, 60_000, 'Too many requests. Slow down and try again shortly.'));

  // Stripe signs the raw bytes, so this path must be parsed raw, before express.json().
  app.use('/api/billing/webhook', express.raw({ type: '*/*', limit: '1mb' }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use(sanitizeBody);

  const authLimit = limiter(env.authRateLimit, 15 * 60_000, 'Too many attempts. Please wait a few minutes and try again.');
  app.use(['/api/auth/login', '/api/auth/register', '/api/auth/forgot-password', '/api/auth/reset-password', '/api/auth/2fa/verify', '/api/auth/verify-email'], authLimit);

  app.use('/api', apiRouter());

  // Single-service deployment: serve the built web app and fall back to index.html for client-side routes.
  if (env.webDir) {
    app.use(express.static(env.webDir, {
      index: false,
      setHeaders: (res, file) => res.setHeader('Cache-Control', file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache'),
    }));
    app.get(/^\/(?!api(\/|$)|assets\/).*/, (_req, res) => res.sendFile(path.join(path.resolve(env.webDir), 'index.html')));
  }

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
