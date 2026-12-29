import { zodToJsonSchema } from 'zod-to-json-schema';
import { PERMISSIONS } from '../config/permissions.js';
import { registry } from './routes.js';

const schemaOf = (zodSchema) => {
  const { $schema: _ignored, ...rest } = zodToJsonSchema(zodSchema, { $refStrategy: 'none', target: 'openApi3' });
  return rest;
};

const err = (description) => ({
  description,
  content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
});

// Generated from the same route declarations that build the Express routers, so the
// documentation matches the implementation by construction (PRD §9 criterion 8).
export function buildOpenApi() {
  const paths = {};
  for (const route of registry) {
    let p = `/api${route.path}`.replace(/\/$/, '').replace(/:([A-Za-z]+)/g, '{$1}');
    if (!p) p = '/api';
    const pathParams = [...p.matchAll(/\{(\w+)\}/g)].map((m) => ({
      name: m[1], in: 'path', required: true, schema: { type: 'string' },
    }));

    const parameters = [...pathParams];
    if (route.query) {
      const s = schemaOf(route.query);
      for (const [name, schema] of Object.entries(s.properties ?? {})) {
        parameters.push({ name, in: 'query', required: (s.required ?? []).includes(name), schema });
      }
    }

    const secured = route.auth !== 'public';
    const responses = { [route.status ?? 200]: { description: 'Success' } };
    if (route.body || route.query || route.params) responses[400] = err('Validation error');
    if (secured) responses[401] = err('Not authenticated');
    if (route.perm) responses[403] = err(`Role not permitted. Allowed roles: ${PERMISSIONS[route.perm]?.join(', ')}`);
    if (route.entitlement) responses[402] = err(`Plan does not include ${route.entitlement}`);
    else if (secured && route.meter !== false && route.auth !== 'user-no-org') responses[402] = err('Plan limit reached');
    if (secured && route.meter !== false && route.auth !== 'user-no-org') responses[429] = err('Monthly API request limit reached');

    const op = {
      tags: [route.tag],
      summary: route.summary,
      operationId: `${route.method}_${p.replace(/[^a-zA-Z0-9]+/g, '_')}`.replace(/_+$/, ''),
      security: secured ? [{ bearerAuth: [] }, { apiKeyAuth: [] }] : [],
      parameters,
      responses,
    };
    if (route.perm) op['x-permission'] = { name: route.perm, roles: PERMISSIONS[route.perm] };
    if (route.entitlement) op['x-entitlement'] = route.entitlement;
    if (secured) op['x-counts-against-api-limit'] = route.meter !== false && route.auth !== 'user-no-org';
    if (route.body) op.requestBody = { required: true, content: { 'application/json': { schema: schemaOf(route.body) } } };

    (paths[p] ??= {})[route.method] = op;
  }

  return {
    openapi: '3.0.3',
    info: {
      title: 'FlowSuite API',
      version: '1.0.0',
      description:
        'Multi-tenant workspace API. Every request is authenticated, resolved to an organization and role on the server, and every database query is tenant-scoped.\n\n' +
        'Errors always use `{ "error": { "code", "message", "status", "details?", "requestId" } }`. HTTP 402 means "upgrade required" (plan limit or plan-gated feature).',
    },
    servers: [{ url: '/' }],
    tags: [...new Set(registry.map((r) => r.tag))].map((name) => ({ name })),
    paths,
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: 'Access token from /api/auth/login' },
        apiKeyAuth: { type: 'apiKey', in: 'header', name: 'X-API-Key', description: 'Organization API key (fsk_...), Starter plan and above' },
      },
      schemas: {
        ErrorResponse: {
          type: 'object',
          properties: {
            error: {
              type: 'object',
              properties: {
                code: { type: 'string', example: 'PLAN_LIMIT_REACHED' },
                message: { type: 'string' },
                status: { type: 'integer', example: 402 },
                details: {},
                requestId: { type: 'string' },
              },
              required: ['code', 'message', 'status'],
            },
          },
        },
      },
    },
  };
}
