import { createRoutes } from '../lib/routes.js';
import { subscribe } from '../services/events.js';

const r = createRoutes('/events', 'Realtime');

// Server-sent events stream. Browsers cannot set an Authorization header on EventSource, so the web app
// reads this stream with fetch(); either way the access token is verified exactly like any other request.
r.get('/', { summary: 'Live updates stream (text/event-stream). Sends {type, resource} hints, never record data.', auth: 'user', meter: false }, async (req, res) => {
  res.status(200).set({
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no', // tell nginx not to buffer this response
  });
  res.flushHeaders();
  res.write('retry: 5000\n\n');
  res.write(`data: ${JSON.stringify({ type: 'hello' })}\n\n`);

  const unsubscribe = subscribe(req.auth.org._id, req.auth.user._id, res);
  const heartbeat = setInterval(() => res.write(': ping\n\n'), 25_000);
  req.on('close', () => {
    clearInterval(heartbeat);
    unsubscribe();
  });
});

export default r;
