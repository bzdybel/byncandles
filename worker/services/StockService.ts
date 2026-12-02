/**
 * Available stock = `stan` from the panel − sold − reserved (orders awaiting payment before their `hold_until`).
 * An unpaid order "gives back" its items by itself after that time - the cron job only tidies up statuses.
 *
 * That is why `stan` in the panel means "how many items in total were put up for sale":
 * when new items are made, they are added to this number (online sales are subtracted automatically).
 */
import type { Catalog } from '../../src/scripts/cart-store.ts';
import { holdDuration } from '../domain/order.ts';
import type { OrderStorage } from '../storage/OrderStorage.ts';
import type { ClockPort } from '../utils/ports.ts';

/** Pure function: catalog minus taken items; sold-out products disappear (as in the build-time catalog). */
export function applyReserved(catalog: Catalog, reserved: Map<string, number>): Catalog {
  const out: Catalog = {};
  for (const [id, row] of Object.entries(catalog)) {
    const left = row[2] - (reserved.get(id) ?? 0);
    if (left > 0) out[id] = [row[0], row[1], left, row[3], row[4]];
  }
  return out;
}

export class StockService {
  private readonly deps: { storage: OrderStorage; clock: ClockPort };
  constructor(deps: { storage: OrderStorage; clock: ClockPort }) {
    this.deps = deps;
  }

  now(): number {
    return this.deps.clock.now();
  }

  /** @param excludeOrderId unpaid order that the retry is about to replace - its items are "free" for the client */
  async available(catalog: Catalog, excludeOrderId?: string): Promise<Catalog> {
    return applyReserved(catalog, await this.deps.storage.reservedCounts(this.now(), excludeOrderId));
  }

  /**
   * Pressure on the shop: unpaid reservations relative to the items still left for sale (stock − sold),
   * only for products in the catalog. The reservation length of a new order depends on it (domain/order.ts → holdDuration).
   */
  async pressure(catalog: Catalog): Promise<{ heldUnits: number; remainingUnits: number; holdMs: number }> {
    const { sold, held } = await this.deps.storage.stockUsage(this.now());
    let heldUnits = 0;
    let remainingUnits = 0;
    for (const [id, row] of Object.entries(catalog)) {
      remainingUnits += Math.max(0, row[2] - (sold.get(id) ?? 0));
      heldUnits += held.get(id) ?? 0;
    }
    return { heldUnits, remainingUnits, holdMs: holdDuration(heldUnits, remainingUnits) };
  }
}
