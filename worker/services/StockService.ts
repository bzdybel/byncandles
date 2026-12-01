/**
 * Stan dostępny = `stan` z panelu − sprzedane − zarezerwowane (zamówienia czekające na płatność przed swoim `hold_until`).
 * Nieopłacone zamówienie samo „oddaje” sztuki po tym czasie - cron tylko porządkuje statusy.
 *
 * Dlatego `stan` w panelu oznacza „ile sztuk łącznie wystawiono do sprzedaży”:
 * przy dorobieniu nowych sztuk dodaje się je do tej liczby (sprzedaż online odejmuje się sama).
 */
import type { Catalog } from '../../src/scripts/cart-store.ts';
import { holdDuration } from '../domain/order.ts';
import type { OrderStorage } from '../storage/OrderStorage.ts';
import type { ClockPort } from '../utils/ports.ts';

/** Czysta funkcja: katalog po odjęciu zajętych sztuk; wyprzedane znikają (jak w katalogu z buildu). */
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

  /** @param excludeOrderId nieopłacone zamówienie, które ponowna próba zaraz zastąpi - jego sztuki są „wolne” dla klienta */
  async available(catalog: Catalog, excludeOrderId?: string): Promise<Catalog> {
    return applyReserved(catalog, await this.deps.storage.reservedCounts(this.now(), excludeOrderId));
  }

  /**
   * Presja na sklep: nieopłacone rezerwacje względem sztuk, które jeszcze zostały do sprzedania (stan − sprzedane),
   * tylko dla produktów z katalogu. Od niej zależy długość rezerwacji nowego zamówienia (domain/order.ts → holdDuration).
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
