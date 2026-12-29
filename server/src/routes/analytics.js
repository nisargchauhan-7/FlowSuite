import { ENTITLEMENTS } from '../config/plans.js';
import { createRoutes } from '../lib/routes.js';
import { buildAnalytics } from '../services/insights.js';

const r = createRoutes('/analytics', 'Analytics');

// Gated by the ADVANCED_ANALYTICS entitlement (granted by the Professional plan), never by plan name.
r.get('/', { summary: 'Advanced analytics and Workspace Pulse insights (Owner, Admin; plan entitlement ADVANCED_ANALYTICS)', perm: 'analytics:read', entitlement: ENTITLEMENTS.ADVANCED_ANALYTICS }, async (req, res) => {
  res.json(await buildAnalytics(req.auth.org._id));
});

export default r;
