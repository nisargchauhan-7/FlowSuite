import express from 'express';
import analytics from './analytics.js';
import apiKeys from './apiKeys.js';
import audit from './audit.js';
import auth from './auth.js';
import billing from './billing.js';
import clientErrors from './clientErrors.js';
import customers from './customers.js';
import events from './events.js';
import health from './health.js';
import invites from './invites.js';
import notifications from './notifications.js';
import org from './org.js';
import projects from './projects.js';
import savedFilters from './savedFilters.js';
import search from './search.js';
import tasks from './tasks.js';
import usage from './usage.js';

// Each route module exports { prefix, router }; the same prefix is used by the OpenAPI generator.
export const modules = [health, auth, invites, org, projects, tasks, customers, search, notifications, billing, usage, audit, analytics, apiKeys, savedFilters, events, clientErrors];

export function apiRouter() {
  const router = express.Router();
  for (const m of modules) router.use(m.prefix, m.router);
  return router;
}
