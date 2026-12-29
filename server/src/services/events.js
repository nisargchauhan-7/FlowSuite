// In-process realtime hub for server-sent events (SSE).
// Each open browser tab is one subscriber, tagged with its organization and user. Events carry only a
// type and a resource name (never record contents): clients react by refetching through the normal,
// permission-checked API, so nothing leaks to someone who should not see it.
//
// This is in memory, so it works for a single API process. To run several API instances, swap the Map
// for Redis pub/sub (the publish() signature stays the same).
const subscribers = new Map(); // organizationId -> Set<{ res, userId }>

export function subscribe(organizationId, userId, res) {
  const key = String(organizationId);
  const entry = { res, userId: String(userId) };
  if (!subscribers.has(key)) subscribers.set(key, new Set());
  subscribers.get(key).add(entry);
  return () => {
    const set = subscribers.get(key);
    set?.delete(entry);
    if (set && !set.size) subscribers.delete(key);
  };
}

// userIds (optional) limits delivery to specific people; otherwise the whole organization gets it.
export function publish(organizationId, event, { userIds } = {}) {
  const set = subscribers.get(String(organizationId));
  if (!set) return 0;
  const only = userIds ? new Set(userIds.map(String)) : null;
  const frame = `data: ${JSON.stringify({ ...event, at: Date.now() })}\n\n`;
  let n = 0;
  for (const s of set) {
    if (only && !only.has(s.userId)) continue;
    try {
      s.res.write(frame);
      n += 1;
    } catch {
      /* the close handler removes dead connections */
    }
  }
  return n;
}

export const subscriberCount = () => [...subscribers.values()].reduce((a, s) => a + s.size, 0);

const RESOURCES = new Set(['projects', 'tasks', 'customers', 'org', 'billing', 'notifications', 'saved-filters']);

// Express middleware: after any successful mutating request, tell the organization what changed.
// Placed before the routes; req.auth is filled in by the route's own auth step before the response ends.
export function broadcastChanges(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  res.on('finish', () => {
    const org = req.auth?.org?._id;
    if (!org || res.statusCode >= 400) return;
    const resource = req.originalUrl.split('?')[0].split('/')[2];
    if (!RESOURCES.has(resource)) return;
    publish(org, { type: 'changed', resource, actor: String(req.auth.user?._id ?? '') });
  });
  next();
}
