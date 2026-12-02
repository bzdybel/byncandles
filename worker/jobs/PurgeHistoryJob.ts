/**
 * Retention (once a day, in the 03:00-03:09 UTC cron run): deletes payment notifications and journal entries older than
 * HISTORY_RETENTION_MS - excluding the history of paid orders (proof of payment and fulfillment) and the orders themselves.
 * In batches (OrderStorage → purgeHistory), using the indexes from migration 0005 - does not scan whole tables.
 */
import { LogKey } from '../constants/logKeys.ts';
import type { Services } from '../services/init.ts';

export const HISTORY_RETENTION_MS = 180 * 24 * 60 * 60_000;

/** Whether this cron run (every 10 min) is the daily retention run. */
export function isPurgeSlot(scheduledTime: number): boolean {
  const d = new Date(scheduledTime);
  return d.getUTCHours() === 3 && d.getUTCMinutes() < 10;
}

export async function purgeOldHistory(s: Services): Promise<{ webhooks: number; events: number }> {
  const removed = await s.storage.purgeHistory(s.clock.now() - HISTORY_RETENTION_MS);
  s.logger.info({ message: 'History purge done', metadata: { [LogKey.JOB]: 'purge-history', ...removed } });
  return removed;
}
