import { ZodError } from 'zod';
import { AppError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { captureException } from '../lib/monitoring.js';

export function notFoundHandler(req, _res, next) {
  next(new AppError(404, 'ROUTE_NOT_FOUND', `No route for ${req.method} ${req.originalUrl.split('?')[0]}`));
}

// Every failure leaves the API in one shape: { error: { code, message, status, details?, requestId } }.
// Raw stack traces, driver messages and Stripe errors never reach the client.
export function errorHandler(err, req, res, _next) {
  let status = 500;
  let code = 'INTERNAL_ERROR';
  let message = 'Something went wrong on our side. Please try again.';
  let details;

  if (err instanceof AppError) {
    ({ status, code, message, details } = err);
  } else if (err instanceof ZodError) {
    status = 400;
    code = 'VALIDATION_ERROR';
    message = 'Some fields are invalid';
    details = err.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
  } else if (err?.type === 'entity.parse.failed') {
    status = 400;
    code = 'INVALID_JSON';
    message = 'Request body is not valid JSON';
  } else if (err?.type === 'entity.too.large') {
    status = 413;
    code = 'PAYLOAD_TOO_LARGE';
    message = 'Request body is too large';
  } else if (err?.name === 'CastError') {
    status = 400;
    code = 'INVALID_ID';
    message = 'One of the supplied ids is not valid';
  } else if (err?.name === 'ValidationError' && err.errors) {
    status = 400;
    code = 'VALIDATION_ERROR';
    message = 'Some fields are invalid';
    details = Object.values(err.errors).map((e) => ({ path: e.path, message: e.message }));
  } else if (err?.code === 11000) {
    status = 409;
    code = 'DUPLICATE';
    message = 'A record with these details already exists';
  } else if (err?.name === 'TenantGuardError') {
    // Programming error: a query forgot its tenant filter. Never expose, always log loudly.
    logger.error('TENANT GUARD: a query forgot its tenant filter', { message: err.message, requestId: req.id });
    captureException(err, { requestId: req.id, kind: 'tenant-guard' });
  } else if (err?.type?.startsWith?.('Stripe')) {
    status = 502;
    code = 'PAYMENT_PROVIDER_ERROR';
    message = 'The payment provider could not complete this request. Please try again.';
  }

  if (status >= 500 && !(err instanceof AppError)) {
    logger.error('unhandled error', { requestId: req.id, method: req.method, path: req.originalUrl.split('?')[0], error: err });
    captureException(err, { requestId: req.id });
  }

  res.status(status).json({ error: { code, message, status, ...(details ? { details } : {}), requestId: req.id } });
}
