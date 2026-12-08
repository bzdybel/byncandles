/**
 * Order domain: types, statuses and business rules as pure functions - the single source of truth
 * for handlers, services, SQL (OrderStorage) and the scheduled job. No I/O, no dependency on Workers.
 */

export const OrderStatus = {
  /** Saved, items reserved, payment not yet registered with the provider. */
  CREATED: 'CREATED',
  /** Customer redirected to payment. */
  PAYMENT_PENDING: 'PAYMENT_PENDING',
  PAID: 'PAID',
  /** Payment registration failed - items released. */
  FAILED: 'FAILED',
  /** Not paid within the reservation time (expired by the scheduled job). */
  EXPIRED: 'EXPIRED',
  /** Replaced by a new attempt from the same browser or canceled manually. */
  CANCELED: 'CANCELED',
} as const;
export type OrderStatusType = (typeof OrderStatus)[keyof typeof OrderStatus];

/** Statuses awaiting payment - they hold items, but only until the reservation ends. */
export const AWAITING_PAYMENT: readonly OrderStatusType[] = [OrderStatus.CREATED, OrderStatus.PAYMENT_PENDING];
/** Statuses from which items may be released (never from a paid one). */
export type ReleasedStatus = typeof OrderStatus.FAILED | typeof OrderStatus.EXPIRED | typeof OrderStatus.CANCELED;

// ── Time policies ─────────────────────────────────────────────

/** How many minutes we allow for payment - after that the cron job checks the payment (HotPay has no transaction time limit). */
export const PAYMENT_TIME_LIMIT_MIN = 30;
/** The reservation lasts longer than the payment window - a margin for a late notification. Payment after that: PAID_AFTER_EXPIRY. */
export const RESERVATION_MS = (PAYMENT_TIME_LIMIT_MIN + 15) * 60_000;
/**
 * Shorter reservation when the shop is "under pressure" (unpaid reservations hold ≥ HOLD_PRESSURE_RATIO of the remaining items):
 * blocking the shop with bulk orders then requires over 4× more orders (and Turnstile tokens) per hour.
 */
export const PRESSURE_HOLD_MS = 10 * 60_000;
export const HOLD_PRESSURE_RATIO = 0.5;

/** Reservation end stored with the order; older rows without it - default RESERVATION_MS from creation. */
export const holdEnd = (o: Pick<Order, 'createdAt'> & { holdUntil?: number | null }) => o.holdUntil ?? o.createdAt + RESERVATION_MS;

/** How long to hold a new order's items - shorter under pressure. */
export const holdDuration = (heldUnits: number, remainingUnits: number) =>
  remainingUnits > 0 && heldUnits / remainingUnits >= HOLD_PRESSURE_RATIO ? PRESSURE_HOLD_MS : RESERVATION_MS;
/** After this many attempts a fulfillment step (shipment, email) waits for a human. */
export const MAX_ATTEMPTS = 3;
/** Minimum order total (grosze) - gateways do not accept transactions of a few grosze. */
export const MIN_ORDER_TOTAL = 100;

// ── Limits against blocking the shop (an unpaid reservation takes items away from others for RESERVATION_MS) ──

/** Items per product / in total / distinct products - shared with the form (src/lib/checkout.ts). */
import { MAX_UNITS_PER_ORDER } from '../../src/lib/variants.ts';
export { MAX_LINES_PER_ORDER, MAX_QTY_PER_LINE, MAX_UNITS_PER_ORDER } from '../../src/lib/variants.ts';
/**
 * Concurrent unpaid reservations per client (IPv4 / IPv6 /64) - a retry releases the previous one, so 1 is enough
 * for a customer. Plus an item limit: a second order does not double what a client can block.
 */
export const MAX_PENDING_PER_CLIENT = 2;
export const MAX_PENDING_UNITS_PER_CLIENT = MAX_UNITS_PER_ORDER;

// ── Types ──────────────────────────────────────────────────────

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
  /** 2+1 promotion and promo code together. */
  discount: number;
  /** Promo code used (normalized), null = none. */
  promoCode: string | null;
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
  /** Client IP hash (without the IP itself) - unpaid reservation limit. */
  clientHash: string | null;
  /** Until when an unpaid order holds items (null in rows from before migration 0004 → holdEnd). */
  holdUntil: number | null;
}

/** Units of one colour and scent within an order item. */
export interface VariantLine {
  color: string;
  scent: string;
  qty: number;
}

/** One row per product (stock is reserved per product); `quantity` = all its variants together. */
export interface OrderItem {
  productId: string;
  name: string;
  unitPrice: number;
  quantity: number;
  /** Products with a colour and scent choice; quantities add up to `quantity`. */
  variants?: VariantLine[];
}

export type NewOrder = Pick<
  Order,
  'id' | 'number' | 'correlationId' | 'createdAt' | 'clientHash' | 'customerName' | 'email' | 'phone' | 'deliveryPointId' | 'gift' | 'notes' | 'itemsTotal' | 'discount' | 'promoCode' | 'deliveryCost' | 'total'
> & { holdUntil: number };

/** Fields needed by the reservation rules. */
type HoldFields = Pick<Order, 'status' | 'createdAt'> & { holdUntil?: number | null };

/** Minimum for the journal and logs. */
export type OrderRef = Pick<Order, 'id' | 'number'>;

// ── Rules ──────────────────────────────────────────────────────

export const isAwaitingPayment = (o: Pick<Order, 'status'>) => AWAITING_PAYMENT.includes(o.status);

/**
 * Whether the order holds items right now - the ONLY reservation rule in code; the same condition in SQL: OrderStorage → ACTIVE_HOLDS.
 * Used by: stock, the client limit, the customer-facing status, "paid late", the cron job and fulfillment.
 */
export function holdsStock(o: HoldFields, now: number): boolean {
  if (o.status === OrderStatus.PAID) return true;
  return isAwaitingPayment(o) && holdEnd(o) > now;
}

export type PublicOrderStatus = 'paid' | 'pending' | 'expired';

/** Customer-facing status (thank-you page) - without internal details. */
export function publicStatus(o: HoldFields, now: number): PublicOrderStatus {
  if (o.status === OrderStatus.PAID) return 'paid';
  if (holdsStock(o, now)) return 'pending';
  return 'expired';
}

/** Paid after the reservation was released - the items may have gone to someone else in the meantime. */
export const isPaidLate = (before: HoldFields, now: number) => !holdsStock(before, now);

export const OrderProblem = {
  MISSING_SHIPMENT: 'missing_shipment',
  MISSING_CUSTOMER_EMAIL: 'missing_customer_email',
  SHOP_NOT_NOTIFIED: 'shop_not_notified',
} as const;
export type OrderProblemType = (typeof OrderProblem)[keyof typeof OrderProblem];

/**
 * What in a paid order needs human attention (admin panel; labels: `admin.problems` in src/i18n/pl.ts).
 * `automaticShipments: false` (no ShipX) - parcels are created by hand in the InPost app, so a missing
 * shipment ID is the normal state, not a problem.
 */
export function orderProblems(o: Order, { automaticShipments }: { automaticShipments: boolean }): OrderProblemType[] {
  if (o.status !== OrderStatus.PAID) return [];
  return [
    automaticShipments && !o.shipmentId && OrderProblem.MISSING_SHIPMENT,
    !o.emailSentAt && OrderProblem.MISSING_CUSTOMER_EMAIL,
    !o.shopNotifiedAt && OrderProblem.SHOP_NOT_NOTIFIED,
  ].filter((p): p is OrderProblemType => Boolean(p));
}

/** Human-readable number: BN- + 6 characters without confusable ones (0/O, 1/I/L). */
export function orderNumber(random: Uint8Array): string {
  const alphabet = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  return `BN-${[...random].map((b) => alphabet[b % alphabet.length]).join('')}`;
}
