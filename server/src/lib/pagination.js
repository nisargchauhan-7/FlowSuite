import { z } from 'zod';

export const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'Must be a valid id');

export const pageQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

// Runs find + count with the same (tenant-scoped) filter and returns a stable envelope.
export async function paginate(Model, filter, { page = 1, limit = 20, sort = { createdAt: -1 }, select } = {}) {
  const query = Model.find(filter).sort(sort).skip((page - 1) * limit).limit(limit);
  if (select) query.select(select);
  const [items, total] = await Promise.all([query.exec(), Model.countDocuments(filter)]);
  return { items, page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) };
}
