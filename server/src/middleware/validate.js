import { AppError } from '../lib/errors.js';

// Validates req.body / req.query / req.params with a zod schema and exposes the parsed
// (coerced, defaulted, unknown-keys-stripped) result as req.valid[part].
export const validate = (part, schema) => (req, _res, next) => {
  const result = schema.safeParse(req[part] ?? {});
  if (!result.success) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Some fields are invalid',
      result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    );
  }
  req.valid = req.valid || {};
  req.valid[part] = result.data;
  next();
};
