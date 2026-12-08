/**
 * Order repository - all SQL in one place. snake_case columns in D1 ↔ camelCase fields (aliases in SELECT).
 *
 * Performance (D1 bills rows read): stock is computed from the `product_sales` counter (paid) +
 * active reservations. Reservation queries start from the orders(status, created_at) index - `CROSS JOIN`
 * forces this order in SQLite - so they read only orders awaiting payment, not the whole history.
 */
import type { OrderEventType, WebhookOutcomeType } from '../domain/events.ts';
import { AWAITING_PAYMENT, MAX_PENDING_PER_CLIENT, MAX_PENDING_UNITS_PER_CLIENT, OrderStatus, type NewOrder, type Order, type OrderItem, type OrderStatusType, type VariantLine, type ReleasedStatus } from '../domain/order.ts';
import { InsufficientStockError, TooManyPendingOrdersError } from '../errors/AppError.ts';
import type { D1Database, D1PreparedStatement } from './d1.ts';

export interface OrderEventRecord {
  id: number;
  createdAt: number;
  level: 'info' | 'warn' | 'error';
  type: OrderEventType;
  correlationId: string | null;
  data: unknown;
}

export interface WebhookEventInput {
  receivedAt: number;
  provider: string;
  orderId: string | null;
  paymentReference: string | null;
  signatureValid: boolean;
  outcome: WebhookOutcomeType;
  correlationId: string;
  rawPayload: string;
  /** Identity of a signed notification (ParsedNotification.dedupeKey) - repeats do not create new rows. */
  dedupeKey?: string;
}

export interface StoredWebhook {
  outcome: WebhookOutcomeType;
  repeatCount: number;
  lastReceivedAt: number;
}

/** How many distinct signed notifications we store per order (above that - logs only, processing unchanged). */
export const MAX_WEBHOOK_ROWS_PER_ORDER = 20;
/** How many journal entries / notifications the panel shows for one order (the newest). */
export const ADMIN_HISTORY_LIMIT = 200;

/** Fulfillment steps of a paid order and their columns (completion marker, attempt counter, optionally error/status). */
export const FULFILLMENT_STEPS = {
  shipment: { done: 'shipment_id', attempts: 'shipment_attempts', error: 'shipment_error', status: 'shipment_status' },
  customerEmail: { done: 'email_sent_at', attempts: 'email_attempts' },
  shopNotification: { done: 'shop_notified_at', attempts: 'shop_notify_attempts' },
} as const;
export type FulfillmentStep = keyof typeof FULFILLMENT_STEPS;
type StepColumns = { done: string; attempts: string; error?: string; status?: string };

const ORDER_COLUMNS = `id, number, status, correlation_id AS correlationId, created_at AS createdAt,
  payment_provider AS paymentProvider, payment_pending_at AS paymentPendingAt, payment_reference AS paymentReference,
  payment_confirmed_at AS paymentConfirmedAt, customer_name AS customerName, email, phone, delivery_point_id AS deliveryPointId,
  gift, notes, items_total AS itemsTotal, discount, promo_code AS promoCode, delivery_cost AS deliveryCost, total, shipment_id AS shipmentId,
  shipment_status AS shipmentStatus, shipment_attempts AS shipmentAttempts, shipment_error AS shipmentError,
  email_sent_at AS emailSentAt, email_attempts AS emailAttempts, shop_notified_at AS shopNotifiedAt,
  shop_notify_attempts AS shopNotifyAttempts, client_hash AS clientHash, hold_until AS holdUntil`;

const AWAITING_SQL = AWAITING_PAYMENT.map((s) => `'${s}'`).join(', ');

/**
 * Active reservations: orders awaiting payment whose reservation ends after `now` (SQL parameter).
 * The same condition as domain/order.ts → holdsStock - releasing items does not depend on the cron job.
 */
const ACTIVE_HOLDS = (now: string) => `FROM orders o CROSS JOIN order_items i ON i.order_id = o.id
  WHERE o.status IN (${AWAITING_SQL}) AND o.hold_until > ${now}`;

export interface StockUsage {
  /** Sold (paid) items per product. */
  sold: Map<string, number>;
  /** Items in active, unpaid reservations per product. */
  held: Map<string, number>;
}

export interface HoldHolder {
  clientHash: string;
  orders: number;
  units: number;
}

const toOrder = (row: Record<string, unknown> | null): Order | null => (row ? ({ ...row, gift: Boolean(row.gift) } as unknown as Order) : null);
const toOrders = (rows: Record<string, unknown>[]) => rows.map((r) => toOrder(r)!);
const isConstraint = (e: unknown, pattern: RegExp) => pattern.test(String((e as Error)?.message ?? e));

export class DuplicateOrderNumberError extends Error {}

export class OrderStorage {
  private readonly db: D1Database;
  constructor(db: D1Database) {
    this.db = db;
  }

  // ── Stock ────────────────────────────────────────────────────

  /**
   * Sold and reserved items per product (separately - pressure compares reservations against the remaining items).
   * @param excludeOrderId reservation that the retry is about to release
   */
  async stockUsage(now: number, excludeOrderId = ''): Promise<StockUsage> {
    type Row = { productId: string; quantity: number };
    const [sold, held] = await Promise.all([
      this.db.prepare(`SELECT product_id AS productId, sold AS quantity FROM product_sales WHERE sold > 0`).all<Row>(),
      this.db
        .prepare(`SELECT i.product_id AS productId, SUM(i.quantity) AS quantity ${ACTIVE_HOLDS('?1')} AND o.id != ?2 GROUP BY i.product_id`)
        .bind(now, excludeOrderId)
        .all<Row>(),
    ]);
    const toMap = (rows: Row[]) => new Map(rows.map((r) => [r.productId, r.quantity]));
    return { sold: toMap(sold.results), held: toMap(held.results) };
  }

  /** Taken items per product: sold (counter) + reserved. */
  async reservedCounts(now: number, excludeOrderId = ''): Promise<Map<string, number>> {
    const { sold, held } = await this.stockUsage(now, excludeOrderId);
    const out = new Map(sold);
    for (const [id, q] of held) out.set(id, (out.get(id) ?? 0) + q);
    return out;
  }

  /** Clients holding the most unpaid items (admin panel: who is blocking the shop). */
  async topHolders(now: number, limit = 10): Promise<HoldHolder[]> {
    const { results } = await this.db
      .prepare(
        `SELECT o.client_hash AS clientHash, COUNT(DISTINCT o.id) AS orders, SUM(i.quantity) AS units ${ACTIVE_HOLDS('?1')}
           AND o.client_hash IS NOT NULL GROUP BY o.client_hash ORDER BY units DESC LIMIT ?2`,
      )
      .bind(now, limit)
      .all<HoldHolder>();
    return results;
  }

  /**
   * Releases all unpaid reservations of one client (admin panel, when someone is blocking the shop).
   * @returns number of canceled orders
   */
  async releaseClientHolds(clientHash: string): Promise<number> {
    const r = await this.db
      .prepare(`UPDATE orders SET status = '${OrderStatus.CANCELED}' WHERE client_hash = ? AND status IN (${AWAITING_SQL})`)
      .bind(clientHash)
      .run();
    return r.meta.changes;
  }

  /**
   * Order insert + item reservation in a single batch (D1 transaction).
   * Not enough items → INSERT with NULL into a NOT NULL column → error → nothing is saved.
   * D1 has a single writer, so two people cannot buy the same last item.
   * The same mechanism enforces the client limits (status NULL → error), also with concurrent requests:
   * MAX_PENDING_PER_CLIENT unpaid orders and MAX_PENDING_UNITS_PER_CLIENT items across them in total.
   * @param stock stock from the panel (before subtracting sales and reservations) for every product in the order
   * @param now time of the write - reservations with hold_until ≤ now no longer hold items
   * @param cancelPreviousId unpaid order from the same browser - we release its items
   *   (only with the same email: the id alone is not enough to cancel someone else's order)
   * @throws InsufficientStockError | TooManyPendingOrdersError | DuplicateOrderNumberError
   */
  async insertWithReservation(
    order: NewOrder,
    items: OrderItem[],
    stock: Record<string, number>,
    now: number,
    cancelPreviousId?: string,
  ): Promise<{ canceledPrevious: boolean }> {
    const units = items.reduce((sum, i) => sum + i.quantity, 0);
    const statements: D1PreparedStatement[] = [];
    if (cancelPreviousId) {
      statements.push(
        this.db
          .prepare(`UPDATE orders SET status = '${OrderStatus.CANCELED}' WHERE id = ? AND email = ? AND status IN (${AWAITING_SQL})`)
          .bind(cancelPreviousId, order.email),
      );
    }
    statements.push(
      this.db
        .prepare(
          `INSERT INTO orders (id, number, status, correlation_id, created_at, client_hash, customer_name, email, phone, delivery_point_id, gift, notes, items_total, discount, delivery_cost, total, hold_until, promo_code)
           SELECT ?1, ?2, CASE WHEN ?3 IS NULL OR (
               (SELECT COUNT(*) FROM orders WHERE client_hash = ?3 AND status IN (${AWAITING_SQL}) AND hold_until > ?4) < ${MAX_PENDING_PER_CLIENT}
               AND COALESCE((SELECT SUM(i.quantity) ${ACTIVE_HOLDS('?4')} AND o.client_hash = ?3), 0) + ?18 <= ${MAX_PENDING_UNITS_PER_CLIENT}
             ) THEN '${OrderStatus.CREATED}' END,
             ?5, ?6, ?3, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?19`,
        )
        .bind(
          order.id, order.number, order.clientHash, now, order.correlationId, order.createdAt, order.customerName, order.email,
          order.phone, order.deliveryPointId, order.gift ? 1 : 0, order.notes, order.itemsTotal, order.discount, order.deliveryCost, order.total,
          order.holdUntil, units, order.promoCode ?? null,
        ),
    );
    for (const item of items) {
      statements.push(
        this.db
          .prepare(
            `INSERT INTO order_items (order_id, product_id, name, unit_price, quantity, variants)
             SELECT ?1, ?2, ?3, ?4, CASE WHEN ?6
               - COALESCE((SELECT sold FROM product_sales WHERE product_id = ?2), 0)
               - COALESCE((SELECT SUM(i.quantity) ${ACTIVE_HOLDS('?7')} AND o.id != ?1 AND i.product_id = ?2), 0)
               >= ?5 THEN ?5 END, ?8`,
          )
          .bind(
            order.id, item.productId, item.name, item.unitPrice, item.quantity, stock[item.productId] ?? 0, now,
            item.variants ? JSON.stringify(item.variants) : null,
          ),
      );
    }
    try {
      const results = await this.db.batch(statements);
      return { canceledPrevious: Boolean(cancelPreviousId && results[0].meta.changes > 0) };
    } catch (e) {
      if (isConstraint(e, /NOT NULL constraint failed: order_items\.quantity/i)) throw new InsufficientStockError(items.map((i) => i.productId));
      if (isConstraint(e, /NOT NULL constraint failed: orders\.status/i)) throw new TooManyPendingOrdersError();
      if (isConstraint(e, /UNIQUE constraint failed: orders\.number/i)) throw new DuplicateOrderNumberError();
      throw e;
    }
  }

  // ── Reads ────────────────────────────────────────────────────

  async getById(id: string): Promise<Order | null> {
    return toOrder(await this.db.prepare(`SELECT ${ORDER_COLUMNS} FROM orders WHERE id = ?`).bind(id).first());
  }

  async getByNumber(number: string): Promise<Order | null> {
    return toOrder(await this.db.prepare(`SELECT ${ORDER_COLUMNS} FROM orders WHERE number = ?`).bind(number.toUpperCase()).first());
  }

  async getItems(orderId: string): Promise<OrderItem[]> {
    type Row = Omit<OrderItem, 'variants'> & { variants: string | null };
    const { results } = await this.db
      .prepare(`SELECT product_id AS productId, name, unit_price AS unitPrice, quantity, variants FROM order_items WHERE order_id = ? ORDER BY name`)
      .bind(orderId)
      .all<Row>();
    return results.map(({ variants, ...item }) => (variants ? { ...item, variants: JSON.parse(variants) as VariantLine[] } : item));
  }

  async listRecent(limit: number, status?: OrderStatusType): Promise<Order[]> {
    const stmt = status
      ? this.db.prepare(`SELECT ${ORDER_COLUMNS} FROM orders WHERE status = ? ORDER BY created_at DESC LIMIT ?`).bind(status, limit)
      : this.db.prepare(`SELECT ${ORDER_COLUMNS} FROM orders ORDER BY created_at DESC LIMIT ?`).bind(limit);
    return toOrders((await stmt.all()).results);
  }

  /** Orders awaiting payment created before `olderThan` - to be checked with the payment provider. */
  async listAwaitingPayment(olderThan: number, limit = 50): Promise<Order[]> {
    const { results } = await this.db
      .prepare(`SELECT ${ORDER_COLUMNS} FROM orders WHERE status IN (${AWAITING_SQL}) AND created_at < ? ORDER BY created_at LIMIT ?`)
      .bind(olderThan, limit)
      .all();
    return toOrders(results);
  }

  /**
   * Paid (after `paidAfter`) orders with an incomplete fulfillment step that still has attempts left -
   * only steps enabled in the configuration and without an active lease (someone is fulfilling them right now).
   */
  async listPaidNeedingFollowUp(opts: { steps: FulfillmentStep[]; maxAttempts: number; paidAfter: number; now: number }, limit = 50): Promise<Order[]> {
    if (opts.steps.length === 0) return [];
    const pending = opts.steps
      .map((s) => FULFILLMENT_STEPS[s] as StepColumns)
      .map((c) => `(${c.done} IS NULL AND ${c.attempts} < ?1)`)
      .join(' OR ');
    const { results } = await this.db
      .prepare(
        `SELECT ${ORDER_COLUMNS} FROM orders WHERE status = '${OrderStatus.PAID}' AND payment_confirmed_at > ?2
           AND (fulfillment_lease_until IS NULL OR fulfillment_lease_until < ?3) AND (${pending})
         ORDER BY created_at LIMIT ?4`,
      )
      .bind(opts.maxAttempts, opts.paidAfter, opts.now, limit)
      .all();
    return toOrders(results);
  }

  // ── Status changes (conditional - idempotent under repeats and races) ──

  async markPaymentPending(id: string, provider: string, at: number): Promise<boolean> {
    const r = await this.db
      .prepare(`UPDATE orders SET status = '${OrderStatus.PAYMENT_PENDING}', payment_provider = ?, payment_pending_at = ? WHERE id = ? AND status = '${OrderStatus.CREATED}'`)
      .bind(provider, at, id)
      .run();
    return r.meta.changes > 0;
  }

  /** Releases items - only from an order awaiting payment (never from a paid one). */
  async markReleased(id: string, status: ReleasedStatus): Promise<boolean> {
    const r = await this.db.prepare(`UPDATE orders SET status = ? WHERE id = ? AND status IN (${AWAITING_SQL})`).bind(status, id).run();
    return r.meta.changes > 0;
  }

  /**
   * Payment + adding the sale to the counter in a single transaction. The `sales_counted` flag guarantees
   * that a repeated notification does not count the items a second time.
   * @returns true only on the first payment
   */
  async markPaid(id: string, paymentReference: string, at: number): Promise<boolean> {
    const [paid] = await this.db.batch([
      this.db
        .prepare(`UPDATE orders SET status = '${OrderStatus.PAID}', payment_reference = ?, payment_confirmed_at = ? WHERE id = ? AND status != '${OrderStatus.PAID}'`)
        .bind(paymentReference, at, id),
      this.db
        .prepare(
          `INSERT INTO product_sales (product_id, sold)
           SELECT i.product_id, i.quantity FROM order_items i JOIN orders o ON o.id = i.order_id
           WHERE o.id = ? AND o.status = '${OrderStatus.PAID}' AND o.sales_counted = 0
           ON CONFLICT (product_id) DO UPDATE SET sold = sold + excluded.sold`,
        )
        .bind(id),
      this.db.prepare(`UPDATE orders SET sales_counted = 1 WHERE id = ? AND status = '${OrderStatus.PAID}'`).bind(id),
    ]);
    return paid.meta.changes > 0;
  }

  // ── Fulfillment: lease and steps ─────────────────────────────

  /** Exclusive right to fulfill the order until `until` - the webhook and the cron job will not do it concurrently. */
  async acquireLease(id: string, now: number, until: number): Promise<boolean> {
    const r = await this.db
      .prepare(
        `UPDATE orders SET fulfillment_lease_until = ? WHERE id = ? AND status = '${OrderStatus.PAID}' AND (fulfillment_lease_until IS NULL OR fulfillment_lease_until < ?)`,
      )
      .bind(until, id, now)
      .run();
    return r.meta.changes > 0;
  }

  async releaseLease(id: string): Promise<void> {
    await this.db.prepare(`UPDATE orders SET fulfillment_lease_until = NULL WHERE id = ?`).bind(id).run();
  }

  /** Records a step attempt: +1 to the counter, completion marker on success, error/status (if the step has them). */
  async recordStepAttempt(id: string, step: FulfillmentStep, result: { done?: string | number; error?: string; status?: string }): Promise<void> {
    const c: StepColumns = FULFILLMENT_STEPS[step];
    const sets = [`${c.attempts} = ${c.attempts} + 1`, `${c.done} = COALESCE(?, ${c.done})`];
    const values: unknown[] = [result.done ?? null];
    if (c.error) {
      sets.push(`${c.error} = ?`);
      values.push(result.error ?? null);
    }
    if (c.status) {
      sets.push(`${c.status} = COALESCE(?, ${c.status})`);
      values.push(result.status ?? null);
    }
    await this.db.prepare(`UPDATE orders SET ${sets.join(', ')} WHERE id = ?`).bind(...values, id).run();
  }

  /** A fresh pool of attempts for incomplete steps (manual retry from the admin panel). */
  async resetAttempts(id: string): Promise<void> {
    const sets = Object.values(FULFILLMENT_STEPS).map((c) => `${c.attempts} = CASE WHEN ${c.done} IS NULL THEN 0 ELSE ${c.attempts} END`);
    await this.db.prepare(`UPDATE orders SET ${sets.join(', ')} WHERE id = ?`).bind(id).run();
  }

  // ── Journal and webhooks ─────────────────────────────────────

  async appendEvent(orderId: string, e: Omit<OrderEventRecord, 'id'>): Promise<void> {
    await this.db
      .prepare(`INSERT INTO order_events (order_id, created_at, level, type, correlation_id, data) VALUES (?, ?, ?, ?, ?, ?)`)
      .bind(orderId, e.createdAt, e.level, e.type, e.correlationId, e.data === undefined ? null : JSON.stringify(e.data))
      .run();
  }

  /** Order journal - the newest ADMIN_HISTORY_LIMIT entries, chronologically; `truncated` when there were more. */
  async listEvents(orderId: string): Promise<{ items: OrderEventRecord[]; truncated: boolean }> {
    const { results } = await this.db
      .prepare(`SELECT id, created_at AS createdAt, level, type, correlation_id AS correlationId, data FROM order_events WHERE order_id = ? ORDER BY id DESC LIMIT ?`)
      .bind(orderId, ADMIN_HISTORY_LIMIT + 1)
      .all<OrderEventRecord & { data: string | null }>();
    const items = results.slice(0, ADMIN_HISTORY_LIMIT).reverse().map((r) => ({ ...r, data: r.data ? JSON.parse(r.data) : null }));
    return { items, truncated: results.length > ADMIN_HISTORY_LIMIT };
  }

  async findWebhook(dedupeKey: string): Promise<StoredWebhook | null> {
    return this.db
      .prepare(`SELECT outcome, repeat_count AS repeatCount, COALESCE(last_received_at, received_at) AS lastReceivedAt FROM webhook_events WHERE dedupe_key = ?`)
      .bind(dedupeKey)
      .first<StoredWebhook>();
  }

  /** Repeated notification: counter and time; an ERROR outcome is replaced with the new one (e.g. a successful retry → ACCEPTED). */
  async bumpWebhook(dedupeKey: string, at: number, outcome?: WebhookOutcomeType): Promise<void> {
    await this.db
      .prepare(
        `UPDATE webhook_events SET repeat_count = repeat_count + 1, last_received_at = ?2,
           outcome = CASE WHEN outcome = 'ERROR' AND ?3 IS NOT NULL THEN ?3 ELSE outcome END
         WHERE dedupe_key = ?1`,
      )
      .bind(dedupeKey, at, outcome ?? null)
      .run();
  }

  /**
   * Stores a notification. With a key: at most MAX_WEBHOOK_ROWS_PER_ORDER distinct ones per order, and concurrent deliveries
   * of the same notification end up as a single row (ON CONFLICT → counter).
   * @returns false when the order's row limit is already used up (nothing was stored)
   */
  async recordWebhook(w: WebhookEventInput): Promise<boolean> {
    const r = await this.db
      .prepare(
        `INSERT INTO webhook_events (received_at, provider, order_id, payment_reference, signature_valid, outcome, correlation_id, raw_payload, dedupe_key, last_received_at)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?1
         WHERE ?9 IS NULL OR (SELECT COUNT(*) FROM webhook_events WHERE order_id = ?3 AND dedupe_key IS NOT NULL) < ${MAX_WEBHOOK_ROWS_PER_ORDER}
         ON CONFLICT (dedupe_key) DO UPDATE SET repeat_count = repeat_count + 1, last_received_at = excluded.received_at,
           outcome = CASE WHEN outcome = 'ERROR' THEN excluded.outcome ELSE outcome END`,
      )
      .bind(w.receivedAt, w.provider, w.orderId, w.paymentReference, w.signatureValid ? 1 : 0, w.outcome, w.correlationId, w.rawPayload, w.dedupeKey ?? null)
      .run();
    return r.meta.changes > 0;
  }

  /** Order notifications - the newest ADMIN_HISTORY_LIMIT, chronologically; `truncated` when there were more. */
  async listWebhooks(orderId: string) {
    const { results } = await this.db
      .prepare(
        `SELECT id, received_at AS receivedAt, provider, payment_reference AS paymentReference, signature_valid AS signatureValid, outcome,
           repeat_count AS repeatCount, correlation_id AS correlationId, raw_payload AS rawPayload
         FROM webhook_events WHERE order_id = ? ORDER BY id DESC LIMIT ?`,
      )
      .bind(orderId, ADMIN_HISTORY_LIMIT + 1)
      .all<{ receivedAt: number } & Record<string, unknown>>();
    return { items: results.slice(0, ADMIN_HISTORY_LIMIT).reverse(), truncated: results.length > ADMIN_HISTORY_LIMIT };
  }

  // ── Retention ────────────────────────────────────────────────

  /**
   * Deletes (in batches) notifications and journal entries older than `before` - except for paid orders: their history is proof
   * of payment and fulfillment (complaints, accounting), and its retention period is decided by the owner, not the code.
   * The orders themselves stay.
   * @returns number of deleted rows (at most batch × maxBatches per table - the rest on the next run)
   */
  async purgeHistory(before: number, batch = 500, maxBatches = 20): Promise<{ webhooks: number; events: number }> {
    const released = `'${OrderStatus.EXPIRED}', '${OrderStatus.CANCELED}', '${OrderStatus.FAILED}'`;
    const purge = async (sql: string) => {
      let total = 0;
      for (let i = 0; i < maxBatches; i++) {
        const r = await this.db.prepare(sql).bind(before, batch).run();
        total += r.meta.changes;
        if (r.meta.changes < batch) break;
      }
      return total;
    };
    const webhooks = await purge(
      `DELETE FROM webhook_events WHERE id IN (
         SELECT w.id FROM webhook_events w LEFT JOIN orders o ON o.id = w.order_id
         WHERE w.received_at < ?1 AND (o.status IS NULL OR o.status != '${OrderStatus.PAID}') LIMIT ?2)`,
    );
    const events = await purge(
      `DELETE FROM order_events WHERE id IN (
         SELECT e.id FROM order_events e JOIN orders o ON o.id = e.order_id
         WHERE e.created_at < ?1 AND o.status IN (${released}) LIMIT ?2)`,
    );
    return { webhooks, events };
  }
}
