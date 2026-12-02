/**
 * Domena zamówienia: typy, statusy i reguły biznesowe jako czyste funkcje - jedno źródło prawdy
 * dla handlerów, serwisów, SQL (OrderStorage) i zadania cyklicznego. Bez I/O, bez zależności od Workers.
 */

export const OrderStatus = {
  /** Zapisane, sztuki zarezerwowane, płatność u dostawcy jeszcze niezarejestrowana. */
  CREATED: 'CREATED',
  /** Klient przekierowany do płatności. */
  PAYMENT_PENDING: 'PAYMENT_PENDING',
  PAID: 'PAID',
  /** Nie udało się zarejestrować płatności - sztuki zwolnione. */
  FAILED: 'FAILED',
  /** Nieopłacone w czasie rezerwacji (wygaszone przez zadanie cykliczne). */
  EXPIRED: 'EXPIRED',
  /** Zastąpione nową próbą z tej samej przeglądarki albo anulowane ręcznie. */
  CANCELED: 'CANCELED',
} as const;
export type OrderStatusType = (typeof OrderStatus)[keyof typeof OrderStatus];

/** Statusy czekające na płatność - trzymają sztuki, ale tylko do końca rezerwacji. */
export const AWAITING_PAYMENT: readonly OrderStatusType[] = [OrderStatus.CREATED, OrderStatus.PAYMENT_PENDING];
/** Statusy, z których wolno zwolnić sztuki (nigdy z opłaconego). */
export type ReleasedStatus = typeof OrderStatus.FAILED | typeof OrderStatus.EXPIRED | typeof OrderStatus.CANCELED;

// ── Polityki czasowe ───────────────────────────────────────────

/** Ile minut zakładamy na zapłatę - potem cron sprawdza płatność (HotPay nie ma limitu czasu transakcji). */
export const PAYMENT_TIME_LIMIT_MIN = 30;
/** Rezerwacja trwa dłużej niż czas na płatność - zapas na spóźnione powiadomienie. Wpłata po czasie: PAID_AFTER_EXPIRY. */
export const RESERVATION_MS = (PAYMENT_TIME_LIMIT_MIN + 15) * 60_000;
/**
 * Krótsza rezerwacja, gdy sklep jest „pod presją” (nieopłacone rezerwacje trzymają ≥ HOLD_PRESSURE_RATIO pozostałych sztuk):
 * blokowanie sklepu seryjnymi zamówieniami wymaga wtedy ponad 4× więcej zamówień (i tokenów Turnstile) na godzinę.
 */
export const PRESSURE_HOLD_MS = 10 * 60_000;
export const HOLD_PRESSURE_RATIO = 0.5;

/** Koniec rezerwacji zapisany przy zamówieniu; starsze wiersze bez niego - domyślne RESERVATION_MS od utworzenia. */
export const holdEnd = (o: Pick<Order, 'createdAt'> & { holdUntil?: number | null }) => o.holdUntil ?? o.createdAt + RESERVATION_MS;

/** Jak długo trzymać sztuki nowego zamówienia - krócej pod presją. */
export const holdDuration = (heldUnits: number, remainingUnits: number) =>
  remainingUnits > 0 && heldUnits / remainingUnits >= HOLD_PRESSURE_RATIO ? PRESSURE_HOLD_MS : RESERVATION_MS;
/** Po tylu próbach krok realizacji (przesyłka, e-mail) czeka na człowieka. */
export const MAX_ATTEMPTS = 3;
/** Kwota minimalna zamówienia (grosze) - bramki nie przyjmują groszowych transakcji. */
export const MIN_ORDER_TOTAL = 100;

// ── Limity przeciw blokowaniu sklepu (rezerwacja bez płatności zabiera sztuki innym na RESERVATION_MS) ──

/** Sztuk na produkt / łącznie / różnych produktów - wspólne z formularzem (src/lib/checkout.ts). */
export { MAX_LINES_PER_ORDER, MAX_QTY_PER_LINE, MAX_UNITS_PER_ORDER } from '../../src/lib/checkout.ts';
/**
 * Nieopłaconych rezerwacji jednocześnie na klienta (IPv4 / IPv6 /64) - ponowna próba zwalnia poprzednią, więc klientowi
 * wystarcza 1. Dodatkowo limit sztuk: drugie zamówienie nie podwaja tego, co klient może zablokować.
 */
export const MAX_PENDING_PER_CLIENT = 2;
export const MAX_PENDING_UNITS_PER_CLIENT = 20;

// ── Typy ───────────────────────────────────────────────────────

export interface Order {
  id: string;
  number: string;
  status: OrderStatusType;
  correlationId: string;
  createdAt: number;
  paymentProvider: string | null;
  paymentPendingAt: number | null;
  paymentReference: string | null;
  paymentConfirmedAt: number | null;
  customerName: string;
  email: string;
  phone: string;
  deliveryPointId: string;
  gift: boolean;
  notes: string | null;
  itemsTotal: number;
  discount: number;
  deliveryCost: number;
  total: number;
  shipmentId: string | null;
  shipmentStatus: string | null;
  shipmentAttempts: number;
  shipmentError: string | null;
  emailSentAt: number | null;
  emailAttempts: number;
  shopNotifiedAt: number | null;
  shopNotifyAttempts: number;
  /** Skrót IP klienta (bez samego IP) - limit nieopłaconych rezerwacji. */
  clientHash: string | null;
  /** Do kiedy nieopłacone zamówienie trzyma sztuki (null w wierszach sprzed migracji 0004 → holdEnd). */
  holdUntil: number | null;
}

export interface OrderItem {
  productId: string;
  name: string;
  unitPrice: number;
  quantity: number;
}

export type NewOrder = Pick<
  Order,
  'id' | 'number' | 'correlationId' | 'createdAt' | 'clientHash' | 'customerName' | 'email' | 'phone' | 'deliveryPointId' | 'gift' | 'notes' | 'itemsTotal' | 'discount' | 'deliveryCost' | 'total'
> & { holdUntil: number };

/** Pola potrzebne regułom rezerwacji. */
type HoldFields = Pick<Order, 'status' | 'createdAt'> & { holdUntil?: number | null };

/** Minimum do dziennika i logów. */
export type OrderRef = Pick<Order, 'id' | 'number'>;

// ── Reguły ─────────────────────────────────────────────────────

export const isAwaitingPayment = (o: Pick<Order, 'status'>) => AWAITING_PAYMENT.includes(o.status);

/**
 * Czy zamówienie trzyma teraz sztuki - JEDYNA reguła rezerwacji w kodzie; ten sam warunek w SQL: OrderStorage → ACTIVE_HOLDS.
 * Korzystają z niej: magazyn, limit klienta, status dla klienta, „opłacone po czasie”, cron i realizacja.
 */
export function holdsStock(o: HoldFields, now: number): boolean {
  if (o.status === OrderStatus.PAID) return true;
  return isAwaitingPayment(o) && holdEnd(o) > now;
}

export type PublicOrderStatus = 'paid' | 'pending' | 'expired';

/** Status dla klienta (strona podziękowania) - bez szczegółów wewnętrznych. */
export function publicStatus(o: HoldFields, now: number): PublicOrderStatus {
  if (o.status === OrderStatus.PAID) return 'paid';
  if (holdsStock(o, now)) return 'pending';
  return 'expired';
}

/** Opłacone po zwolnieniu rezerwacji - sztuki mogły w międzyczasie trafić do kogoś innego. */
export const isPaidLate = (before: HoldFields, now: number) => !holdsStock(before, now);

export const OrderProblem = {
  MISSING_SHIPMENT: 'missing_shipment',
  MISSING_CUSTOMER_EMAIL: 'missing_customer_email',
  SHOP_NOT_NOTIFIED: 'shop_not_notified',
} as const;
export type OrderProblemType = (typeof OrderProblem)[keyof typeof OrderProblem];

/** What in a paid order needs human attention (admin panel; labels: `admin.problems` in src/i18n/pl.ts). */
export function orderProblems(o: Order): OrderProblemType[] {
  if (o.status !== OrderStatus.PAID) return [];
  return [
    !o.shipmentId && OrderProblem.MISSING_SHIPMENT,
    !o.emailSentAt && OrderProblem.MISSING_CUSTOMER_EMAIL,
    !o.shopNotifiedAt && OrderProblem.SHOP_NOT_NOTIFIED,
  ].filter((p): p is OrderProblemType => Boolean(p));
}

/** Numer dla ludzi: BN- + 6 znaków bez mylących (0/O, 1/I/L). */
export function orderNumber(random: Uint8Array): string {
  const alphabet = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  return `BN-${[...random].map((b) => alphabet[b % alphabet.length]).join('')}`;
}
