/**
 * Order inspection for the shop / developer (Basic auth and rate limit - in the router, worker/index.ts):
 *
 *   GET  /api/admin/orders?status=PAID&limit=20   list of recent orders with problems
 *   GET  /api/admin/orders/BN-7K3Q9X              order + items + journal + raw payment notifications
 *   POST /api/admin/orders/BN-7K3Q9X/retry        retry missing steps (shipment, emails) after fixing the cause
 *   POST /api/admin/orders/BN-7K3Q9X/check-payment  ask HotPay for the payment status ("the customer says they paid")
 *   GET  /api/admin/holds                          who holds unpaid items (pressure on the shop)
 *   POST /api/admin/holds/release?client=<hash>    release one client's reservations
 *
 * `correlationIds` in the response = filters for Cloudflare → Workers → Logs (full logs with error stack traces).
 */
import * as z from 'zod/mini';
import { LogKey } from '../constants/logKeys.ts';
import { isAwaitingPayment, orderProblems, OrderStatus, RESERVATION_MS, type Order } from '../domain/order.ts';
import { AppError, NotFoundError } from '../errors/AppError.ts';
import { admin as t } from '../../src/i18n/pl.ts';
import { json } from '../utils/http.ts';
import { isUuid } from '../utils/ports.ts';
import type { Services } from '../services/init.ts';
import type { Handler, HandlerContext } from './types.ts';

/** Without ShipX (kind 'disabled') parcels are created by hand; 'noop' (sandbox mock) behaves like ShipX. */
const problemOptions = (s: Services) => ({ automaticShipments: s.config.shipping.kind !== 'disabled' });

const iso = (ms: number | null) => (ms ? new Date(ms).toISOString() : null);

/** ?status=paid&limit=20 - status is case-insensitive; invalid limit → default, invalid status → 400. */
const limit = z.pipe(z.pipe(z.string().check(z.regex(/^\d+$/)), z.transform((v: string) => Number(v))), z.int().check(z.gte(1), z.lte(100)));
const listQuery = z.object({
  status: z.optional(z.pipe(z.string().check(z.toUpperCase()), z.enum(Object.values(OrderStatus)))),
  limit: z.catch(limit, 20),
});

async function findOrder({ params, services: s }: HandlerContext): Promise<Order> {
  const key = params.key ?? '';
  const order = isUuid(key) ? await s.storage.getById(key) : await s.storage.getByNumber(key);
  if (!order) throw new NotFoundError('Order');
  return order;
}

export const AdminListOrdersHandler: Handler = async ({ url, services: s }) => {
  const query = z.safeParse(listQuery, Object.fromEntries(url.searchParams));
  if (!query.success) throw new AppError('Unknown status', { statusCode: 400, code: 'invalid' });
  const orders = await s.storage.listRecent(query.data.limit, query.data.status);
  return json(
    orders.map((o) => ({
      number: o.number,
      status: o.status,
      createdAt: iso(o.createdAt),
      total: o.total,
      customer: o.customerName,
      shipmentId: o.shipmentId,
      problems: orderProblems(o, problemOptions(s)).map((p) => t.problems[p]),
    })),
  );
};

export const AdminOrderHandler: Handler = async (ctx) => {
  const s = ctx.services;
  const order = await findOrder(ctx);
  const [items, events, webhooks] = await Promise.all([s.storage.getItems(order.id), s.storage.listEvents(order.id), s.storage.listWebhooks(order.id)]);
  return json({
    order: {
      ...order,
      createdAt: iso(order.createdAt),
      paymentPendingAt: iso(order.paymentPendingAt),
      paymentConfirmedAt: iso(order.paymentConfirmedAt),
      emailSentAt: iso(order.emailSentAt),
      shopNotifiedAt: iso(order.shopNotifiedAt),
    },
    problems: orderProblems(order, problemOptions(s)).map((p) => t.problems[p]),
    items,
    // Newest entries (OrderStorage → ADMIN_HISTORY_LIMIT); `*Truncated` = older ones omitted - full history: wrangler d1 execute.
    events: events.items.map((e) => ({ ...e, createdAt: iso(e.createdAt) })),
    eventsTruncated: events.truncated,
    webhooks: webhooks.items.map((w) => ({ ...w, receivedAt: iso(w.receivedAt) })),
    webhooksTruncated: webhooks.truncated,
    correlationIds: [...new Set([order.correlationId, ...events.items.map((e) => e.correlationId)].filter(Boolean))],
  });
};

/** Manual retry: a fresh pool of attempts for the steps that failed (e.g. after fixing the ShipX token). */
export const AdminRetryOrderHandler: Handler = async (ctx) => {
  const s = ctx.services;
  const order = await findOrder(ctx);
  if (order.status !== OrderStatus.PAID) throw new AppError(`Order is ${order.status}, not PAID`, { statusCode: 409, code: 'not_paid' });
  await s.storage.resetAttempts(order.id);
  s.logger.info({ message: 'Admin retry', metadata: { [LogKey.ORDER_ID]: order.id, [LogKey.ORDER_NUMBER]: order.number } });
  const fresh = await s.storage.getById(order.id);
  const results = fresh ? await s.fulfillment.fulfill(fresh) : null;
  if (!results) throw new AppError('Order is being processed right now, try again in a minute', { statusCode: 409, code: 'busy' });
  return AdminOrderHandler(ctx);
};

/**
 * Who is blocking the shop: unpaid reservations relative to the remaining items and the clients (IP hashes) holding the most.
 * `shortHolds: true` = new orders get a shorter reservation (domain/order.ts → PRESSURE_HOLD_MS).
 */
export const AdminHoldsHandler: Handler = async ({ services: s }) => {
  const now = s.clock.now();
  const [pressure, holders] = await Promise.all([s.stock.pressure(await s.catalog.catalog()), s.storage.topHolders(now)]);
  return json({
    heldUnits: pressure.heldUnits,
    remainingUnits: pressure.remainingUnits,
    holdMinutes: pressure.holdMs / 60_000,
    shortHolds: pressure.holdMs < RESERVATION_MS,
    topClients: holders,
  });
};

/** Release all unpaid reservations of one client: POST /api/admin/holds/release?client=<clientHash>. */
export const AdminReleaseHoldsHandler: Handler = async ({ url, services: s }) => {
  const client = url.searchParams.get('client') ?? '';
  if (!/^[0-9a-f]{32}$/.test(client)) throw new AppError('Expected ?client=<32 hex clientHash>', { statusCode: 400, code: 'invalid' });
  const released = await s.storage.releaseClientHolds(client);
  s.logger.warn({ message: 'Admin released client holds', metadata: { clientHash: client, released } });
  return json({ released });
};

/** "The customer says they paid": ask the payment provider now instead of waiting for the notification or the cron job. */
export const AdminCheckPaymentHandler: Handler = async (ctx) => {
  const s = ctx.services;
  const order = await findOrder(ctx);
  if (!isAwaitingPayment(order)) throw new AppError(`Order is ${order.status}, not awaiting payment`, { statusCode: 409, code: 'not_awaiting' });
  const { result, providerStatus } = await s.payment.checkWithProvider(order, 'admin');
  s.logger.info({ message: 'Admin payment check', metadata: { [LogKey.ORDER_ID]: order.id, [LogKey.ORDER_NUMBER]: order.number, result, [LogKey.PROVIDER_STATUS]: providerStatus } });
  return AdminOrderHandler(ctx);
};
