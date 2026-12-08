/**
 * Promo codes - rules shared by the checkout page and the orders API. The codes themselves live only in the Worker
 * secret PROMO_CODES (the repository is public): the page learns a code's rule from POST /api/promo only after the
 * customer types it, and the API recalculates everything again when the order is placed.
 *
 * - `percent` (1-100): off the products after the 2+1 promotion; delivery is not discounted;
 * - `total` (grosze): the whole order (with delivery) costs at most this much.
 * The order total never drops below MIN_ORDER_TOTAL (the gateway rejects smaller payments).
 */
import type { Minor } from './money.ts';

export type PromoRule = { percent: number } | { total: Minor };
export interface AppliedPromo {
  code: string;
  rule: PromoRule;
}

/** Minimum order total (grosze) - gateways do not accept transactions of a few grosze. */
export const MIN_ORDER_TOTAL: Minor = 100;
export const MAX_PROMO_CODE_LENGTH = 40;

/** Case and surrounding spaces do not matter: " zima10 " = "ZIMA10". */
export const normalizePromoCode = (code: string) => code.trim().toUpperCase();

/**
 * Discount from the code (grosze).
 * @param before totals after 2+1 and delivery, without the code
 */
export function promoCodeDiscount(rule: PromoRule, before: { subtotal: Minor; discount: Minor; total: Minor }): Minor {
  const target = 'total' in rule ? rule.total : before.total - Math.round(((before.subtotal - before.discount) * rule.percent) / 100);
  return Math.max(0, before.total - Math.max(target, MIN_ORDER_TOTAL));
}
