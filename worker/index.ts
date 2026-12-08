/**
 * Shop Worker: orders and payments API. The site stays static - the Worker only receives paths
 * from `assets.run_worker_first` in wrangler.jsonc (/api/*, /catalog.json); Cloudflare serves the rest from the CDN.
 *
 * Every request: correlationId (the request's `correlation-id` header or a new UUID; returned in the response
 * and in error bodies) → rate limit / authorization (per route) → handler → central error handling → log.
 */
import type { Env } from './config/env.ts';
import { checkPrerequisites } from './config/prerequisites.ts';
import { LogKey } from './constants/logKeys.ts';
import { AppError, RateLimitedError, ValidationError } from './errors/AppError.ts';
import {
  AdminCheckPaymentHandler,
  AdminHoldsHandler,
  AdminListOrdersHandler,
  AdminOrderHandler,
  AdminReleaseHoldsHandler,
  AdminRetryOrderHandler,
} from './handlers/AdminOrdersHandler.ts';
import { CatalogHandler } from './handlers/CatalogHandler.ts';
import { DevPaymentHandler } from './handlers/DevPaymentHandler.ts';
import { CreateOrderHandler, OrderStatusHandler, PaymentWebhookHandler } from './handlers/OrderHandlers.ts';
import { CheckPromoHandler } from './handlers/PromoHandler.ts';
import type { Handler } from './handlers/types.ts';
import { isPurgeSlot, purgeOldHistory } from './jobs/PurgeHistoryJob.ts';
import { reconcileOrders } from './jobs/ReconcileOrdersJob.ts';
import { createServices, type Services } from './services/init.ts';
import { WEBHOOK_PATH } from './services/PlaceOrderService.ts';
import type { ExecutionContext, ScheduledController } from './storage/d1.ts';
import { requireAdminAuth } from './security/AdminAuth.ts';
import { clientIp, CORRELATION_HEADER, json } from './utils/http.ts';
import { createLogger, type LoggerPort } from './utils/logger.ts';
import { CryptoIdProvider, isUuid, Stopwatch, SystemClock } from './utils/ports.ts';

interface Route {
  method: string;
  pattern: RegExp;
  handler: Handler;
  /** Admin panel: Cloudflare Access or password (security/AdminAuth.ts). Every /api/admin* path is protected regardless. */
  admin?: boolean;
  /**
   * Per-IP rate limit: `write` (RATE_LIMITER, strict) - orders and the admin panel (reserving items with bulk
   * orders, password guessing); `read` (READ_LIMITER, lenient) - reads polled by carts.
   */
  rateLimit?: { kind: 'write' | 'read'; key: string };
  /** Do not log successful, fast responses (polled every minute by every cart). */
  quiet?: boolean;
}

const ROUTES: Route[] = [
  { method: 'GET', pattern: /^\/catalog\.json$/, handler: CatalogHandler, quiet: true, rateLimit: { kind: 'read', key: 'catalog' } },
  { method: 'POST', pattern: /^\/api\/orders\/?$/, handler: CreateOrderHandler, rateLimit: { kind: 'write', key: 'orders' } },
  { method: 'POST', pattern: /^\/api\/promo\/?$/, handler: CheckPromoHandler, rateLimit: { kind: 'write', key: 'promo' } },
  { method: 'GET', pattern: /^\/api\/orders\/(?<id>[^/]+)\/?$/, handler: OrderStatusHandler, rateLimit: { kind: 'read', key: 'status' } },
  { method: 'POST', pattern: new RegExp(`^${WEBHOOK_PATH}/?$`), handler: PaymentWebhookHandler },
  { method: 'GET', pattern: /^\/api\/dev\/payments\/(?<id>[^/]+)\/complete\/?$/, handler: DevPaymentHandler },
  { method: 'GET', pattern: /^\/api\/admin\/orders\/?$/, handler: AdminListOrdersHandler, admin: true, rateLimit: { kind: 'write', key: 'admin' } },
  { method: 'GET', pattern: /^\/api\/admin\/orders\/(?<key>[^/]+)\/?$/, handler: AdminOrderHandler, admin: true, rateLimit: { kind: 'write', key: 'admin' } },
  { method: 'POST', pattern: /^\/api\/admin\/orders\/(?<key>[^/]+)\/retry\/?$/, handler: AdminRetryOrderHandler, admin: true, rateLimit: { kind: 'write', key: 'admin' } },
  { method: 'POST', pattern: /^\/api\/admin\/orders\/(?<key>[^/]+)\/check-payment\/?$/, handler: AdminCheckPaymentHandler, admin: true, rateLimit: { kind: 'write', key: 'admin' } },
  { method: 'GET', pattern: /^\/api\/admin\/holds\/?$/, handler: AdminHoldsHandler, admin: true, rateLimit: { kind: 'write', key: 'admin' } },
  { method: 'POST', pattern: /^\/api\/admin\/holds\/release\/?$/, handler: AdminReleaseHoldsHandler, admin: true, rateLimit: { kind: 'write', key: 'admin' } },
];

const SLOW_MS = 1000;

function errorResponse(error: unknown, logger: LoggerPort): Response {
  const e = error instanceof AppError ? error : new AppError('Internal error', { isOperational: false });
  const level = e.isOperational && e.statusCode < 500 ? 'warn' : 'error';
  logger[level]({ message: `Request failed: ${e.code}`, metadata: { [LogKey.STATUS_CODE]: e.statusCode }, error });
  // The browser only needs the fields to highlight; the remaining details stay in the logs.
  const fields = e instanceof ValidationError ? { fields: e.fields, reasons: e.reasons } : {};
  return json({ error: e.code, correlationId: logger.correlationId, ...fields }, e.statusCode);
}

async function guard(route: Route, request: Request, url: URL, env: Env, s: Services): Promise<void> {
  // Limit per full IP address - cost protection, not security (Cloudflare counts it per location).
  const limiter = route.rateLimit && (route.rateLimit.kind === 'write' ? env.RATE_LIMITER : env.READ_LIMITER);
  if (limiter) {
    const { success } = await limiter.limit({ key: `${route.rateLimit!.key}:${clientIp(request)}` });
    if (!success) throw new RateLimitedError();
  }
  // By path, not only by the route flag - a new panel route cannot bypass authentication.
  if (route.admin || url.pathname.startsWith('/api/admin')) await requireAdminAuth(request, s.config.admin, env.ADMIN_FAIL_LIMITER);
}

let prerequisitesLogged = false;

function logPrerequisitesOnce(s: Services): void {
  if (prerequisitesLogged) return;
  prerequisitesLogged = true;
  const r = checkPrerequisites(s.config);
  if (!r.errors.length && !r.warnings.length) return;
  s.logger[r.passed ? 'warn' : 'error']({ message: 'Configuration check', metadata: { [LogKey.ERRORS]: r.errors, [LogKey.WARNINGS]: r.warnings } });
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const route = ROUTES.find((r) => r.method === request.method && r.pattern.test(url.pathname));
    // Path outside the API (e.g. HEAD /catalog.json) - a plain static file.
    if (!route && !url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);

    const incoming = request.headers.get(CORRELATION_HEADER);
    const correlationId = isUuid(incoming) ? incoming : CryptoIdProvider.uuid();
    const logger = createLogger(correlationId, 'http');
    const timer = new Stopwatch(SystemClock);

    let response: Response;
    try {
      if (!route) throw new AppError('Route not found', { statusCode: 404, code: 'not_found' });
      const services = createServices(env, logger, url.origin);
      logPrerequisitesOnce(services);
      await guard(route, request, url, env, services);
      const defer = (task: Promise<unknown>) => ctx.waitUntil(task);
      response = await route.handler({ request, url, env, services, defer, params: { ...url.pathname.match(route.pattern)!.groups } });
    } catch (error) {
      response = errorResponse(error, logger);
    }

    response = new Response(response.body, response);
    response.headers.set(CORRELATION_HEADER, correlationId);
    const { durationMs } = timer.stop();
    if (!(route?.quiet && response.status < 400 && durationMs < SLOW_MS)) {
      logger.info({
        message: 'API response',
        metadata: { [LogKey.METHOD]: request.method, [LogKey.PATH]: url.pathname, [LogKey.STATUS_CODE]: response.status, [LogKey.DURATION_MS]: durationMs },
      });
    }
    return response;
  },

  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const logger = createLogger(CryptoIdProvider.uuid(), 'job');
    const services = createServices(env, logger);
    ctx.waitUntil(
      reconcileOrders(services).catch((error) => logger.error({ message: 'Reconcile job failed', metadata: { [LogKey.JOB]: 'reconcile-orders' }, error })),
    );
    if (isPurgeSlot(controller.scheduledTime)) {
      ctx.waitUntil(purgeOldHistory(services).catch((error) => logger.error({ message: 'History purge failed', metadata: { [LogKey.JOB]: 'purge-history' }, error })));
    }
  },
};
