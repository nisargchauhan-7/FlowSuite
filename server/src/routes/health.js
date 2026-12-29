import mongoose from 'mongoose';
import { createRoutes } from '../lib/routes.js';

const r = createRoutes('/health', 'System');

r.get('/', { summary: 'Public health check (liveness + database state)', auth: 'public' }, (_req, res) => {
  const dbUp = mongoose.connection.readyState === 1;
  res.status(dbUp ? 200 : 503).json({ status: dbUp ? 'ok' : 'degraded', database: dbUp ? 'up' : 'down', uptimeSeconds: Math.round(process.uptime()) });
});

export default r;
