import { z } from 'zod';
import { logger } from '../lib/logger.js';
import { captureException } from '../lib/monitoring.js';
import { createRoutes } from '../lib/routes.js';

const r = createRoutes('/client-errors', 'Monitoring');

const body = z
  .object({
    message: z.string().max(500),
    stack: z.string().max(4000).optional(),
    componentStack: z.string().max(4000).optional(),
    url: z.string().max(300).optional(),
  })
  .strict();

// The web app reports render crashes here so they show up in the server logs (and Sentry, if enabled).
r.post('/', { summary: 'Report a browser-side crash (logged; no personal data stored)', auth: 'public', body, status: 202 }, async (req, res) => {
  const { message, stack, componentStack, url } = req.valid.body;
  logger.error('client error', { message, url, stack, componentStack, requestId: req.id });
  captureException(new Error(`[web] ${message}`), { source: 'web', url: url ?? '' });
  res.status(202).json({ ok: true });
});

export default r;
