/**
 * PROMO_CODES (Worker secret) parsing - the rules themselves are shared with the page: src/lib/promo.ts.
 *
 * PROMO_CODES = JSON object, code → rule:
 *   {"ZIMA10": {"percent": 10}, "TEST": {"total": 100}}
 */
import * as z from 'zod/mini';
import { MAX_PROMO_CODE_LENGTH, MIN_ORDER_TOTAL, normalizePromoCode, type PromoRule } from '../../src/lib/promo.ts';

export type PromoCodes = ReadonlyMap<string, PromoRule>;

const ruleSchema = z.union([
  z.strictObject({ percent: z.int().check(z.gte(1), z.lte(100)) }),
  z.strictObject({ total: z.int().check(z.gte(MIN_ORDER_TOTAL)) }),
]);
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
