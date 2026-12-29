// One error type for everything the API intentionally rejects.
// The error handler turns it into: { error: { code, message, status, details?, requestId } }

export class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (code, message, details) => new AppError(400, code, message, details);
export const unauthorized = (code = 'UNAUTHENTICATED', message = 'Authentication required') =>
  new AppError(401, code, message);
export const forbidden = (code = 'FORBIDDEN', message = 'You do not have permission to do this', details) =>
  new AppError(403, code, message, details);
export const notFound = (what = 'Resource') => new AppError(404, 'NOT_FOUND', `${what} not found`);
export const conflict = (code, message, details) => new AppError(409, code, message, details);
// 402 = "upgrade required": plan limits and plan-gated features.
export const upgradeRequired = (code, message, details) => new AppError(402, code, message, details);
export const tooMany = (code, message, details) => new AppError(429, code, message, details);
