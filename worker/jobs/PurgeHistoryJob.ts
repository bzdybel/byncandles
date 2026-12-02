/**
 * Retencja (raz na dobę, w przebiegu crona 03:00-03:09 UTC): usuwa powiadomienia płatności i dziennik starsze niż
 * HISTORY_RETENTION_MS - bez historii opłaconych zamówień (dowód wpłaty i realizacji) i bez samych zamówień.
 * Paczkami (OrderStorage → purgeHistory), po indeksach z migracji 0005 - nie czyta całych tabel.
 */
import { LogKey } from '../constants/logKeys.ts';
import type { Services } from '../services/init.ts';

export const HISTORY_RETENTION_MS = 180 * 24 * 60 * 60_000;

/** Czy ten przebieg crona (co 10 min) jest dobowym przebiegiem retencji. */
export function isPurgeSlot(scheduledTime: number): boolean {
  const d = new Date(scheduledTime);
  return d.getUTCHours() === 3 && d.getUTCMinutes() < 10;
}

export async function purgeOldHistory(s: Services): Promise<{ webhooks: number; events: number }> {
  const removed = await s.storage.purgeHistory(s.clock.now() - HISTORY_RETENTION_MS);
  s.logger.info({ message: 'History purge done', metadata: { [LogKey.JOB]: 'purge-history', ...removed } });
  return removed;
}
