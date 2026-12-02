/**
 * Application errors. `code` goes into the JSON response (the browser picks the message),
 * `isOperational` = expected (warn in the logs), otherwise an error with a stack trace.
 */
export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly isOperational: boolean;
  readonly details?: unknown;

  constructor(message: string, opts: { statusCode?: number; code?: string; isOperational?: boolean; details?: unknown } = {}) {
    super(message);
    this.name = new.target.name;
    this.statusCode = opts.statusCode ?? 500;
    this.code = opts.code ?? 'internal';
    this.isOperational = opts.isOperational ?? true;
    this.details = opts.details;
  }
}

/** Invalid form fields; `reasons` refines the message (e.g. locker: 'not_found' - the parcel locker does not exist). */
export class ValidationError extends AppError {
  readonly fields: string[];
  readonly reasons: Record<string, string>;
  constructor(fields: string[], reasons: Record<string, string> = {}) {
    super(`Invalid fields: ${fields.join(', ')}`, { statusCode: 400, code: 'invalid', details: { fields, reasons } });
    this.fields = fields;
    this.reasons = reasons;
  }
}

/** The client already has MAX_PENDING_PER_CLIENT unpaid reservations. */
export class TooManyPendingOrdersError extends AppError {
  constructor() {
    super('Too many unpaid orders from this client', { statusCode: 429, code: 'pending_limit' });
  }
}

/** Failed "I am not a robot" verification (Turnstile). */
export class CaptchaError extends AppError {
  constructor(reason: string) {
    super(`Captcha failed: ${reason}`, { statusCode: 400, code: 'captcha', details: { reason } });
  }
}

export class RateLimitedError extends AppError {
  constructor() {
    super('Too many requests', { statusCode: 429, code: 'rate_limited' });
  }
}

/** We require application/json: it forces a CORS preflight, so a third-party site cannot place an order on behalf of a visitor. */
export class UnsupportedMediaTypeError extends AppError {
  constructor() {
    super('Expected application/json', { statusCode: 415, code: 'unsupported_media_type' });
  }
}

export class NotFoundError extends AppError {
  constructor(resource: string) {
    super(`${resource} not found`, { statusCode: 404, code: 'not_found' });
  }
}

export class UnauthorizedError extends AppError {
  constructor() {
    super('Unauthorized', { statusCode: 401, code: 'unauthorized' });
  }
}

/** Missing / invalid Cloudflare Access token or an identity outside ADMIN_EMAILS. */
export class AccessDeniedError extends AppError {
  constructor(reason: string) {
    super(`Access denied: ${reason}`, { statusCode: 403, code: 'access_denied', details: { reason } });
  }
}

/** Admin panel disabled by configuration or temporarily without Access keys - orders work normally. */
export class AdminUnavailableError extends AppError {
  constructor(code: 'admin_disabled' | 'access_unavailable', reason: string) {
    super(`Admin unavailable: ${reason}`, { statusCode: 503, code, details: { reason } });
  }
}

export class InsufficientStockError extends AppError {
  constructor(productIds: string[] = []) {
    super(`Insufficient stock${productIds.length ? `: ${productIds.join(', ')}` : ''}`, { statusCode: 409, code: 'stock', details: { productIds } });
  }
}

/** An external provider (HotPay, ShipX, Resend) responded with an error or did not respond. */
export class ProviderError extends AppError {
  constructor(provider: string, message: string, details?: unknown) {
    super(`${provider}: ${message}`, { statusCode: 502, code: 'provider', details: { provider, ...((details as object) ?? {}) } });
  }
}

/** Required configuration (secrets) is missing - the shop does not accept orders rather than accepting them incorrectly. */
export class ConfigurationError extends AppError {
  constructor(errors: string[]) {
    super(`Configuration: ${errors.join('; ')}`, { statusCode: 503, code: 'unavailable', isOperational: false, details: { errors } });
  }
}

/** For logs: Error → plain object (JSON.stringify drops message and stack). */
export function serializeError(error: unknown): Record<string, unknown> {
  if (error instanceof AppError) return { name: error.name, message: error.message, code: error.code, details: error.details, stack: error.stack };
  if (error instanceof Error) return { name: error.name, message: error.message, stack: error.stack };
  return { message: String(error) };
}
