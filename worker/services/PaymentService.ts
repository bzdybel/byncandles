/**
 * Shop-side payments: handling the provider's notification, confirming the payment, recovering
 * a lost notification (cron). After the first payment it hands the order over to fulfillment.
 */
import { LogKey } from '../constants/logKeys.ts';
import { OrderEvent, WebhookOutcome, type WebhookOutcomeType } from '../domain/events.ts';
import { holdsStock, isAwaitingPayment, isPaidLate, OrderStatus, type Order } from '../domain/order.ts';
import { AppError } from '../errors/AppError.ts';
import { notificationIds, type ParsedNotification, type PaymentNotification, type PaymentProvider } from '../payments/PaymentProvider.ts';
import type { OrderStorage, StoredWebhook } from '../storage/OrderStorage.ts';
import type { LoggerPort } from '../utils/logger.ts';
import { isUuid, type ClockPort, type Defer } from '../utils/ports.ts';
import type { FulfillmentService } from './FulfillmentService.ts';
import type { OrderJournal } from './OrderJournal.ts';

export interface PaymentDeps {
  storage: OrderStorage;
  journal: OrderJournal;
  logger: LoggerPort;
  clock: ClockPort;
  payments: PaymentProvider;
  fulfillment: FulfillmentService;
}

/** Repeats of a notification with an ERROR outcome: how many times to reprocess and no more often than this. */
export const WEBHOOK_MAX_RETRIES = 10;
export const WEBHOOK_RETRY_GAP_MS = 60_000;

export class PaymentAmountMismatchError extends AppError {
  constructor() {
    super('Payment amount does not match order total', { statusCode: 400, code: 'amount_mismatch' });
  }
}

/** Notification handling result: what to store in webhook_events and what to respond to the provider. */
export interface NotificationResult {
  outcome: WebhookOutcomeType;
  /** Error to return to the provider (≠ 200 → the provider will retry the notification). */
  error?: unknown;
}

export type CheckSource = 'cron' | 'return_page' | 'admin';

export interface ConfirmOptions {
  /** false when the provider has already confirmed the payment ("paid" state read from its API). */
  verify?: boolean;
  /** Fulfillment (shipment, emails) in the background - when the customer is waiting for the response. Immediate by default. */
  defer?: Defer;
}

export class PaymentService {
  private readonly d: PaymentDeps;
  constructor(deps: PaymentDeps) {
    this.d = deps;
  }

  /**
   * Notification from the provider. Every one accepted by parseNotification (valid signature and payload) that refers to an existing
   * order - including repeated ones - goes to webhook_events with the raw payload, so that it is possible to reconstruct exactly what
   * arrived. Rejected ones stay only in the logs.
   */
  async handleNotification(raw: string): Promise<NotificationResult> {
    const { payments, storage } = this.d;
    const parsed = await payments.parseNotification(raw);
    const ids = notificationIds(parsed);
    const reference = ids.reference ?? null;

    // The same signed notification a second time (a HotPay retry or a replay by someone who obtained it):
    // a counter on the existing row, no reprocessing and no journal entries.
    const dedupeKey = parsed.valid ? parsed.dedupeKey : undefined;
    const seen = dedupeKey ? await storage.findWebhook(dedupeKey) : null;
    if (dedupeKey && seen) {
      const replay = await this.replay(dedupeKey, seen, ids.sessionId);
      if (replay) return replay;
    }

    // Only notifications with a valid signature for existing orders go to the database (webhook_events, order_events).
    // Anyone who placed their own order knows an order UUID - if that were enough, anyone could clog D1 and use up the daily
    // write limit with forged notifications. Junk from the internet stays in the logs.
    const order = parsed.valid && isUuid(ids.sessionId) ? await storage.getById(ids.sessionId) : null;

    const result = await this.process(parsed, order, reference);
    if (order) {
      if (dedupeKey && seen) await storage.bumpWebhook(dedupeKey, this.d.clock.now(), result.outcome);
      else await this.recordWebhook(payments.redact?.(raw) ?? raw, order, reference, parsed.valid, result.outcome, dedupeKey);
    }
    return result;
  }

  /**
   * Repeat of a stored notification. Handled (ACCEPTED / DUPLICATE / IGNORED) → 200 without processing.
   * ERROR (e.g. a temporary D1 outage) is reprocessed, but at most every WEBHOOK_RETRY_GAP_MS and WEBHOOK_MAX_RETRIES times -
   * then 200 so the provider stops retrying; the payment will be completed by the cron job (HOTPAY_API_KEY) or the panel (check-payment).
   * @returns the response, or null = reprocess
   */
  private async replay(dedupeKey: string, seen: StoredWebhook, sessionId?: string): Promise<NotificationResult | null> {
    const { storage, clock, logger } = this.d;
    const now = clock.now();
    if (seen.outcome !== WebhookOutcome.ERROR) {
      await storage.bumpWebhook(dedupeKey, now);
      return { outcome: seen.outcome };
    }
    if (seen.repeatCount >= WEBHOOK_MAX_RETRIES) {
      await storage.bumpWebhook(dedupeKey, now);
      if (seen.repeatCount === WEBHOOK_MAX_RETRIES) {
        logger.error({ message: 'Webhook keeps failing - stopped reprocessing', metadata: { [LogKey.ORDER_ID]: sessionId, attempts: seen.repeatCount } });
      }
      return { outcome: WebhookOutcome.ERROR };
    }
    if (now - seen.lastReceivedAt < WEBHOOK_RETRY_GAP_MS) {
      await storage.bumpWebhook(dedupeKey, now);
      return { outcome: WebhookOutcome.ERROR, error: new AppError('Retry later', { statusCode: 503, code: 'retry_later' }) };
    }
    return null;
  }

  private async process(parsed: ParsedNotification, order: Order | null, reference: string | null): Promise<NotificationResult> {
    const { journal, logger } = this.d;
    if (!parsed.valid) {
      // No entry in the order journal (order_events) - see handleNotification.
      const orderId = isUuid(parsed.sessionId) ? parsed.sessionId : undefined;
      logger.warn({ message: 'Webhook rejected', metadata: { reason: parsed.reason, [LogKey.ORDER_ID]: orderId, [LogKey.PAYMENT_REFERENCE]: reference } });
      return { outcome: WebhookOutcome.REJECTED, error: new AppError(`Webhook rejected: ${parsed.reason}`, { statusCode: 400, code: 'webhook_rejected' }) };
    }
    if (!order) {
      logger.warn({ message: 'Webhook for unknown order', metadata: { [LogKey.PAYMENT_REFERENCE]: reference } });
      return { outcome: WebhookOutcome.REJECTED, error: new AppError('Order not found', { statusCode: 404, code: 'not_found' }) };
    }
    if (!parsed.paid) {
      // Payment in progress or rejected - the cron job will expire the reservation, and the customer can retry from the cart.
      await journal.info(order, OrderEvent.WEBHOOK_NOT_PAID, { [LogKey.PAYMENT_REFERENCE]: reference, [LogKey.PROVIDER_STATUS]: parsed.providerStatus });
      return { outcome: WebhookOutcome.IGNORED };
    }
    if (order.status === OrderStatus.PAID) {
      await journal.info(order, OrderEvent.WEBHOOK_DUPLICATE, { [LogKey.PAYMENT_REFERENCE]: reference });
      return { outcome: WebhookOutcome.DUPLICATE };
    }

    await journal.info(order, OrderEvent.WEBHOOK_RECEIVED, {
      [LogKey.PAYMENT_REFERENCE]: reference,
      [LogKey.AMOUNT]: parsed.notification.amount,
      [LogKey.STATUS]: order.status,
    });
    try {
      const first = await this.confirmPaid(order, parsed.notification);
      return { outcome: first ? WebhookOutcome.ACCEPTED : WebhookOutcome.DUPLICATE };
    } catch (error) {
      return { outcome: WebhookOutcome.ERROR, error };
    }
  }

  private async recordWebhook(raw: string, order: Order, reference: string | null, signatureValid: boolean, outcome: WebhookOutcomeType, dedupeKey?: string) {
    const { storage, clock, logger, payments } = this.d;
    try {
      const stored = await storage.recordWebhook({
        receivedAt: clock.now(),
        provider: payments.name,
        orderId: order.id,
        paymentReference: reference,
        signatureValid,
        outcome,
        correlationId: logger.correlationId,
        rawPayload: raw,
        dedupeKey,
      });
      // Above the per-order row limit the notification was still processed (the payment is not lost) - just not stored.
      if (!stored) logger.warn({ message: 'Webhook not stored: per-order limit reached', metadata: { [LogKey.ORDER_ID]: order.id, [LogKey.PAYMENT_REFERENCE]: reference, outcome } });
    } catch (error) {
      logger.error({ message: 'Webhook record failed', metadata: { [LogKey.ORDER_ID]: order.id, raw }, error });
    }
  }

  /**
   * Confirms the payment with the provider and marks the order as paid; on the first payment - fulfillment.
   * @returns true on the first payment, false on a repeat
   * @throws on an amount mismatch or a failed verification - the provider or the cron job will retry
   */
  async confirmPaid(order: Order, n: PaymentNotification, { verify = true, defer }: ConfirmOptions = {}): Promise<boolean> {
    const { journal, payments, storage, clock } = this.d;
    const meta = { [LogKey.PAYMENT_REFERENCE]: n.reference, [LogKey.AMOUNT]: n.amount, [LogKey.PROVIDER]: payments.name };

    if (n.amount !== order.total || n.currency !== 'PLN') {
      await journal.error(order, OrderEvent.PAYMENT_AMOUNT_MISMATCH, { ...meta, expected: order.total, currency: n.currency });
      throw new PaymentAmountMismatchError();
    }
    if (verify) await this.verify(order, n, meta);

    const now = clock.now();
    if (!(await storage.markPaid(order.id, n.reference, now))) return false;

    const late = isPaidLate(order, now);
    await journal.info(order, OrderEvent.ORDER_PAID, { ...meta, previousStatus: order.status });
    if (late) await journal.warn(order, OrderEvent.PAID_AFTER_EXPIRY, { previousStatus: order.status, createdAt: order.createdAt });

    const paid = await storage.getById(order.id);
    if (!paid) return true;
    const fulfill = this.fulfillSafely(paid, late);
    if (defer) defer(fulfill);
    else await fulfill;
    return true;
  }

  /** A fulfillment error does not undo the payment - it stays in the logs, and the cron job retries the missing steps. */
  private async fulfillSafely(order: Order, paidLate: boolean): Promise<void> {
    try {
      await this.d.fulfillment.fulfill(order, { paidLate });
    } catch (error) {
      this.d.logger.error({ message: 'Fulfillment failed after payment', metadata: { [LogKey.ORDER_ID]: order.id, [LogKey.ORDER_NUMBER]: order.number }, error });
    }
  }

  private async verify(order: Order, n: PaymentNotification, meta: Record<string, unknown>): Promise<void> {
    try {
      await this.d.payments.verify(n);
    } catch (e) {
      await this.d.journal.error(order, OrderEvent.PAYMENT_VERIFY_FAILED, meta, e);
      throw e;
    }
    await this.d.journal.info(order, OrderEvent.PAYMENT_VERIFIED, meta);
  }

  /**
   * Asks the provider for the transaction status; paid → confirmPaid. Does not expire orders.
   * Sources: cron (lost notification), thank-you page (notification still on its way - or it will never arrive,
   * e.g. locally, when the provider cannot reach localhost), admin panel ("the customer says they paid").
   */
  async checkWithProvider(order: Order, source: CheckSource, defer?: Defer): Promise<{ result: 'paid' | 'unpaid' | 'unchanged'; providerStatus: unknown }> {
    const state = await this.d.payments.status(order.id);
    if (state.state === 'unpaid') return { result: 'unpaid', providerStatus: state.providerStatus };
    const data = { source, [LogKey.PAYMENT_REFERENCE]: state.reference, [LogKey.PROVIDER_STATUS]: state.providerStatus };
    // For the cron job this is an anomaly (the notification was lost); for an on-demand check - an ordinary race with the notification.
    if (source === 'cron') await this.d.journal.warn(order, OrderEvent.PAYMENT_RECOVERED, data);
    else await this.d.journal.info(order, OrderEvent.PAYMENT_CONFIRMED_BY_CHECK, data);
    const notification = { sessionId: order.id, reference: state.reference, amount: state.amount, currency: 'PLN' };
    const first = await this.confirmPaid(order, notification, { verify: state.state === 'paid_unverified', defer });
    return { result: first ? 'paid' : 'unchanged', providerStatus: state.providerStatus };
  }

  /**
   * Thank-you page: an order awaiting payment is checked with the provider right away - the customer usually returns from the gateway
   * faster than the notification, and if it never arrives (outage, localhost locally), they will still see "paid".
   * Fulfillment runs in the background (`defer`), so the customer does not wait for ShipX and emails.
   * An unavailable provider does not break the page - the state from the database stays, and the notification / cron job will finish the job.
   * @returns the current order
   */
  async refreshForReturnPage(order: Order, defer: Defer): Promise<Order> {
    if (!isAwaitingPayment(order) || !order.paymentPendingAt) return order;
    try {
      const { result } = await this.checkWithProvider(order, 'return_page', defer);
      if (result === 'unpaid') return order;
      return (await this.d.storage.getById(order.id)) ?? order;
    } catch (error) {
      this.d.logger.warn({ message: 'Payment check on return page failed', metadata: { [LogKey.ORDER_ID]: order.id, [LogKey.ORDER_NUMBER]: order.number }, error });
      return order;
    }
  }

  /** Cron: paid at the provider → mark as paid; unpaid after the reservation time → EXPIRED. */
  async reconcile(order: Order): Promise<'paid' | 'expired' | 'unchanged'> {
    const { journal, storage, clock } = this.d;
    const { result, providerStatus } = await this.checkWithProvider(order, 'cron');
    if (result !== 'unpaid') return result;
    if (holdsStock(order, clock.now())) return 'unchanged';
    if (!(await storage.markReleased(order.id, OrderStatus.EXPIRED))) return 'unchanged';
    await journal.info(order, OrderEvent.ORDER_EXPIRED, { [LogKey.PROVIDER_STATUS]: providerStatus });
    return 'expired';
  }
}
