import express from 'express';
import { authenticate, requireEntitlement, requirePermission } from '../middleware/auth.js';
import { apiUsage } from '../middleware/apiUsage.js';
import { validate } from '../middleware/validate.js';

// Route registry: every endpoint is declared ONCE, declaratively. The same declaration
//   - builds the middleware chain (auth -> permission -> entitlement -> usage meter -> validation)
//   - feeds the OpenAPI generator, so the API docs can never drift from the implemented routes.
//
// meta = {
//   summary, description?,
//   auth: 'any' (user or API key, default) | 'user' (human only) | 'user-no-org' | 'public',
//   perm?: 'project:write',  entitlement?: 'ADVANCED_ANALYTICS',
//   meter?: false            // do not count against the monthly API limit
//   params?/query?/body?: zod schemas,   status?: success status code
// }
export const registry = [];

export function createRoutes(prefix, tag) {
  const router = express.Router();

  const add =
    (method) =>
    (path, meta, ...handlers) => {
      const auth = meta.auth ?? 'any';
      const chain = [];
      if (auth !== 'public') {
        chain.push(authenticate({ human: auth !== 'any', requireOrg: auth !== 'user-no-org' }));
        if (meta.perm) chain.push(requirePermission(meta.perm));
        if (meta.entitlement) chain.push(requireEntitlement(meta.entitlement));
        if (auth !== 'user-no-org' && meta.meter !== false) chain.push(apiUsage);
      }
      if (meta.params) chain.push(validate('params', meta.params));
      if (meta.query) chain.push(validate('query', meta.query));
      if (meta.body) chain.push(validate('body', meta.body));

      registry.push({ method, path: prefix + path, tag, auth, ...meta });
      router[method](path, ...chain, ...handlers);
    };

  return {
    prefix,
    router,
    get: add('get'),
    post: add('post'),
    patch: add('patch'),
    put: add('put'),
    delete: add('delete'),
  };
}
