/**
 * Fulfillment of a paid order: shipment → email to the customer → shop notification.
 *
 * - Lease: the webhook, the cron job and a manual retry will not run the steps concurrently (double shipment).
 * - Every step has the same cycle (shared `runStep`): skip if done/disabled/exhausted → run →
 *   record the attempt → journal. A failed step does not block the others; the cron job retries up to MAX_ATTEMPTS.
 * - The shop gets a single notification once the outcome of the shipment and the customer email is known - on a temporary
 *   failure it waits for the next attempt, so the shop does not create the parcel manually before the automation does.
 */
import { LogKey } from '../constants/logKeys.ts';
import { OrderEvent, type OrderEventType } from '../domain/events.ts';
import { holdEnd, MAX_ATTEMPTS, type Order, type OrderItem } from '../domain/order.ts';
import { needsUniqueNote, NO_VARIANTS } from '../../src/lib/variants.ts';
import type { CatalogService } from './CatalogService.ts';
import type { EmailProvider } from '../email/EmailProvider.ts';
import { customerConfirmation, shopNotification, type ShipmentOutcome } from '../email/templates.ts';
import { PROVIDER_TIMEOUT_MS } from '../utils/providerHttp.ts';
import type { ShippingProvider } from '../shipping/ShippingProvider.ts';
import type { FulfillmentStep, OrderStorage } from '../storage/OrderStorage.ts';
import type { LoggerPort } from '../utils/logger.ts';
import type { ClockPort } from '../utils/ports.ts';
import type { OrderJournal } from './OrderJournal.ts';

/** Longer than all steps with provider timeouts; if the Worker crashes the lease expires on its own. */
export const LEASE_MS = 4 * PROVIDER_TIMEOUT_MS + 30_000;

export interface FulfillmentDeps {
  storage: OrderStorage;
  journal: OrderJournal;
  logger: LoggerPort;
  clock: ClockPort;
  /** null = step disabled in the configuration */
  shipping: ShippingProvider | null;
  email: EmailProvider | null;
  shopEmail?: string;
  siteUrl: string;
  /** Shop configuration from the build - which candles are beeswax ones (no "every candle differs" note). */
  catalog?: Pick<CatalogService, 'config'>;
}

/** Step result: done | disabled | out of attempts | waiting for another step | to be retried. */
export type StepResult = 'done' | 'disabled' | 'exhausted' | 'waiting' | 'retry';

interface Context {
  order: Order;
  items: OrderItem[];
  paidLate: boolean;
  results: Partial<Record<FulfillmentStep, StepResult>>;
  errors: Partial<Record<FulfillmentStep, string>>;
}

interface StepDefinition {
  step: FulfillmentStep;
  events: { ok: OrderEventType; failed: OrderEventType };
  provider: string;
  enabled: boolean;
  isDone(o: Order): boolean;
  attempts(o: Order): number;
  /** false = wait (e.g. the shop notification waits for the shipment outcome) */
  ready?(ctx: Context): boolean;
  run(ctx: Context): Promise<{ done: string | number; status?: string; data?: Record<string, unknown> }>;
}

/** Step settled - we know what to tell the shop. */
const SETTLED: readonly (StepResult | undefined)[] = ['done', 'disabled', 'exhausted'];

export class FulfillmentService {
  private readonly d: FulfillmentDeps;
  private readonly steps: StepDefinition[];

  constructor(deps: FulfillmentDeps) {
    this.d = deps;
    this.steps = [this.shipmentStep(), this.customerEmailStep(), this.shopNotificationStep()];
  }

  /** Steps enabled in the configuration - the cron job only looks for orders with these. */
  enabledSteps(): FulfillmentStep[] {
    return this.steps.filter((s) => s.enabled).map((s) => s.step);
  }

  /**
   * Runs the missing steps. Without the lease (someone else is fulfilling right now) - does nothing.
   * @param opts.paidLate known at payment time; on a cron retry computed from the timestamps
   */
  async fulfill(order: Order, opts: { paidLate?: boolean } = {}): Promise<Partial<Record<FulfillmentStep, StepResult>> | null> {
    const { storage, clock, logger } = this.d;
    const now = clock.now();
    if (!(await storage.acquireLease(order.id, now, now + LEASE_MS))) {
      logger.info({ message: 'Fulfillment skipped: lease held', metadata: { [LogKey.ORDER_ID]: order.id, [LogKey.ORDER_NUMBER]: order.number } });
      return null;
    }
    try {
      const ctx: Context = {
        order: { ...order }, // copy - steps fill in their results (shipment ID, email time)
        items: await storage.getItems(order.id),
        paidLate: opts.paidLate ?? (order.paymentConfirmedAt ?? 0) >= holdEnd(order),
        results: {},
        errors: {},
      };
      for (const step of this.steps) ctx.results[step.step] = await this.runStep(step, ctx);
      return ctx.results;
    } finally {
      await storage.releaseLease(order.id);
    }
  }

  private async runStep(def: StepDefinition, ctx: Context): Promise<StepResult> {
    const { order } = ctx;
    if (def.isDone(order)) return 'done';
    if (!def.enabled) return 'disabled';
    if (def.attempts(order) >= MAX_ATTEMPTS) return 'exhausted';
    if (def.ready && !def.ready(ctx)) return 'waiting';

    const attempt = def.attempts(order) + 1;
    try {
      const r = await def.run(ctx);
      await this.d.storage.recordStepAttempt(order.id, def.step, { done: r.done, status: r.status });
      await this.d.journal.info(order, def.events.ok, { ...r.data, [LogKey.ATTEMPT]: attempt });
      return 'done';
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      ctx.errors[def.step] = error;
      await this.d.storage.recordStepAttempt(order.id, def.step, { error });
      await this.d.journal.error(order, def.events.failed, { [LogKey.ATTEMPT]: attempt, [LogKey.PROVIDER]: def.provider }, e);
      return attempt >= MAX_ATTEMPTS ? 'exhausted' : 'retry';
    }
  }

  // ── Step definitions ─────────────────────────────────────────

  private shipmentStep(): StepDefinition {
    const shipping = this.d.shipping;
    return {
      step: 'shipment',
      events: { ok: OrderEvent.SHIPMENT_CREATED, failed: OrderEvent.SHIPMENT_FAILED },
      provider: shipping?.name ?? 'none',
      enabled: Boolean(shipping),
      isDone: (o) => Boolean(o.shipmentId),
      attempts: (o) => o.shipmentAttempts,
      run: async ({ order }) => {
        const s = await shipping!.createShipment({
          orderNumber: order.number,
          customerName: order.customerName,
          email: order.email,
          phone: order.phone,
          deliveryPointId: order.deliveryPointId,
        });
        order.shipmentId = s.id;
        return { done: s.id, status: s.status, data: { [LogKey.PROVIDER_SHIPMENT_ID]: s.id, [LogKey.STATUS]: s.status } };
      },
    };
  }

  private customerEmailStep(): StepDefinition {
    const { email, clock, siteUrl, shopEmail, catalog } = this.d;
    return {
      step: 'customerEmail',
      events: { ok: OrderEvent.EMAIL_SENT, failed: OrderEvent.EMAIL_FAILED },
      provider: email?.name ?? 'none',
      enabled: Boolean(email),
      isDone: (o) => Boolean(o.emailSentAt),
      attempts: (o) => o.emailAttempts,
      run: async ({ order, items }) => {
        // Configuration unavailable → the note stays: better one sentence too many than a missing one.
        const natural = (await catalog?.config().catch(() => null))?.options?.natural ?? [];
        const uniqueNote = needsUniqueNote({ ...NO_VARIANTS, natural }, items.map((i) => i.productId));
        const { messageId } = await email!.send({ to: order.email, ...customerConfirmation(order, items, siteUrl, { uniqueNote }), replyTo: shopEmail });
        order.emailSentAt = clock.now();
        return { done: order.emailSentAt, data: { [LogKey.MESSAGE_ID]: messageId } };
      },
    };
  }

  private shopNotificationStep(): StepDefinition {
    const { email, clock, siteUrl, shopEmail } = this.d;
    return {
      step: 'shopNotification',
      events: { ok: OrderEvent.SHOP_NOTIFIED, failed: OrderEvent.SHOP_NOTIFY_FAILED },
      provider: email?.name ?? 'none',
      enabled: Boolean(email && shopEmail),
      isDone: (o) => Boolean(o.shopNotifiedAt),
      attempts: (o) => o.shopNotifyAttempts,
      // Waits until the shipment and the customer email are settled - otherwise the warnings in the message could be outdated.
      ready: (ctx) => SETTLED.includes(ctx.results.shipment) && SETTLED.includes(ctx.results.customerEmail),
      run: async (ctx) => {
        const { order, items } = ctx;
        const msg = shopNotification(order, items, {
          shipment: shipmentOutcome(ctx),
          paidLate: ctx.paidLate,
          customerEmailSent: Boolean(order.emailSentAt),
          adminUrl: `${siteUrl}/api/admin/orders/${order.number}`,
        });
        const { messageId } = await email!.send({ to: shopEmail!, ...msg, replyTo: order.email });
        return { done: clock.now(), data: { [LogKey.MESSAGE_ID]: messageId } };
      },
    };
  }
}

function shipmentOutcome({ order, results, errors }: Context): ShipmentOutcome {
  if (order.shipmentId) return { kind: 'created', id: order.shipmentId };
  if (results.shipment === 'disabled') return { kind: 'disabled' };
  return { kind: 'failed', error: errors.shipment ?? order.shipmentError ?? 'unknown' };
}
