/**
 * Scheduled job (cron in wrangler.jsonc, every 10 min) - a safety net for lost events:
 *
 * 1. Orders awaiting payment longer than the payment window → we ask the provider (HotPay) for the transaction status
 *    (paid - lost notification → mark as paid; unpaid after the reservation time → EXPIRED).
 * 2. Paid orders with an incomplete fulfillment step → retry (a lease protects against a concurrent webhook).
 *
 * Every run has its own correlationId; a failure for one order does not stop the others.
 */
import { LogKey } from '../constants/logKeys.ts';
import { MAX_ATTEMPTS, PAYMENT_TIME_LIMIT_MIN, type Order } from '../domain/order.ts';
import type { Services } from '../services/init.ts';
import { Stopwatch } from '../utils/ports.ts';

/** Margin after the payment limit before we ask the provider (the notification may still be on its way). */
const PAYMENT_GRACE_MS = (PAYMENT_TIME_LIMIT_MIN + 5) * 60_000;
/** Orders paid earlier than this are no longer retried automatically (then: /api/admin/orders/:number/retry). */
const FOLLOW_UP_WINDOW_MS = 3 * 24 * 60 * 60_000;

export interface ReconcileStats {
  checked: number;
  paid: number;
  expired: number;
  followedUp: number;
  failed: number;
}

export async function reconcileOrders(s: Services): Promise<ReconcileStats> {
  const timer = new Stopwatch(s.clock);
  const stats: ReconcileStats = { checked: 0, paid: 0, expired: 0, followedUp: 0, failed: 0 };
  const now = s.clock.now();
  s.logger.info({ message: 'Reconcile job start', metadata: { [LogKey.JOB]: 'reconcile-orders' } });

  const safely = async (order: Order, label: string, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (error) {
      stats.failed++;
      s.logger.error({ message: `Reconcile: ${label} failed`, metadata: { [LogKey.ORDER_ID]: order.id, [LogKey.ORDER_NUMBER]: order.number }, error });
    }
  };

  for (const order of await s.storage.listAwaitingPayment(now - PAYMENT_GRACE_MS)) {
    stats.checked++;
    await safely(order, 'payment check', async () => {
      const result = await s.payment.reconcile(order);
      if (result === 'paid') stats.paid++;
      if (result === 'expired') stats.expired++;
    });
  }

  const followUp = await s.storage.listPaidNeedingFollowUp({
    steps: s.fulfillment.enabledSteps(),
    maxAttempts: MAX_ATTEMPTS,
    paidAfter: now - FOLLOW_UP_WINDOW_MS,
    now,
  });
  for (const order of followUp) {
    await safely(order, 'follow-up', async () => {
      if (await s.fulfillment.fulfill(order)) stats.followedUp++;
    });
  }

  s.logger.info({ message: 'Reconcile job done', metadata: { [LogKey.JOB]: 'reconcile-orders', ...stats, ...timer.stop() } });
  return stats;
}
