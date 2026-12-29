import { z } from 'zod';
import { notFound } from '../lib/errors.js';
import { objectId, pageQuery, paginate } from '../lib/pagination.js';
import { createRoutes } from '../lib/routes.js';
import { Notification } from '../models/index.js';

const r = createRoutes('/notifications', 'Notifications');
const idParams = z.object({ id: objectId });

// In-app notifications (the PRD's stand-in for email/SMS). Never metered; always scoped to
// (organization, user), so one member can never read another member's list.
r.get('/', { summary: 'Your notifications, newest first', auth: 'user', meter: false, query: pageQuery }, async (req, res) => {
  const { page, limit } = req.valid.query;
  const scope = { organizationId: req.auth.org._id, userId: req.auth.user._id };
  const [result, unread] = await Promise.all([
    paginate(Notification, scope, { page, limit }),
    Notification.countDocuments({ ...scope, readAt: null }),
  ]);
  res.json({ ...result, unread });
});

r.post('/read-all', { summary: 'Mark all notifications as read', auth: 'user', meter: false }, async (req, res) => {
  await Notification.updateMany(
    { organizationId: req.auth.org._id, userId: req.auth.user._id, readAt: null },
    { readAt: new Date() },
  );
  res.json({ ok: true });
});

r.post('/:id/read', { summary: 'Mark one notification as read', auth: 'user', meter: false, params: idParams }, async (req, res) => {
  const n = await Notification.findOneAndUpdate(
    { _id: req.valid.params.id, organizationId: req.auth.org._id, userId: req.auth.user._id },
    { readAt: new Date() },
  );
  if (!n) throw notFound('Notification');
  res.json({ ok: true });
});

export default r;
