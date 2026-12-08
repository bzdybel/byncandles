/**
 * Promo codes - pure rules. The codes live only in the Worker secret PROMO_CODES (the repository is public),
 * so the browser cannot check a code: the discount is computed here and shown on the payment page and in the email.
 *
 * PROMO_CODES = JSON object, code → rule:
 *   {"ZIMA10": {"percent": 10}, "TEST": {"total": 100}}
 * - `percent` (1-100): off the products after the 2+1 promotion; delivery is not discounted;
 * - `total` (grosze): the whole order (with delivery) costs at most this much.
 * The order total never drops below MIN_ORDER_TOTAL (the gateway rejects smaller payments).
 */
import * as z from 'zod/mini';
import type { Totals } from '../../src/lib/pricing.ts';
import { MIN_ORDER_TOTAL } from './order.ts';

export const MAX_PROMO_CODE_LENGTH = 40;

const ruleSchema = z.union([
  z.strictObject({ percent: z.int().check(z.gte(1), z.lte(100)) }),
  z.strictObject({ total: z.int().check(z.gte(MIN_ORDER_TOTAL)) }),
]);
export type PromoRule = z.infer<typeof ruleSchema>;
export type PromoCodes = ReadonlyMap<string, PromoRule>;

/** Case and surrounding spaces do not matter: " zima10 " = "ZIMA10". */
export const normalizePromoCode = (code: string) => code.trim().toUpperCase();

const codesSchema = z.record(z.string().check(z.minLength(1), z.maxLength(MAX_PROMO_CODE_LENGTH)), ruleSchema);

/** @throws Error with a readable reason (invalid JSON or rule) - the caller reports it as a config issue. */
export function parsePromoCodes(json: string): PromoCodes {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new Error('not valid JSON');
  }
  const r = z.safeParse(codesSchema, raw);
  if (!r.success) throw new Error(r.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; '));
  return new Map(Object.entries(r.data).map(([code, rule]) => [normalizePromoCode(code), rule]));
}

/** Extra discount from the code (grosze); `sum` = totals after 2+1 and delivery. */
export function promoCodeDiscount(rule: PromoRule, sum: Totals): number {
  const target = 'total' in rule ? rule.total : sum.total - Math.round(((sum.subtotal - sum.discount) * rule.percent) / 100);
  return Math.max(0, sum.total - Math.max(target, MIN_ORDER_TOTAL));
}
