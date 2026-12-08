/**
 * POST /api/promo   {"code": "..."} → {"code": "ZIMA10", "rule": {"percent": 10}} | 400 {fields: ["promo"]}
 *
 * Lets the checkout page show the discount before payment. Returns only the rule of the code the customer typed -
 * nothing they could not learn by placing an order with it; the order API recalculates everything anyway.
 * Guessing codes: RATE_LIMITER (10 requests / min per IP), so keep real codes long enough not to be guessed.
 */
import { normalizePromoCode, MAX_PROMO_CODE_LENGTH } from '../../src/lib/promo.ts';
import { UnsupportedMediaTypeError, ValidationError } from '../errors/AppError.ts';
import { json, readJson } from '../utils/http.ts';
import type { Handler } from './types.ts';

export const CheckPromoHandler: Handler = async ({ request, services: s }) => {
  if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) throw new UnsupportedMediaTypeError();
  const raw = ((await readJson(request)) as { code?: unknown } | null)?.code;
  const code = typeof raw === 'string' && raw.length <= MAX_PROMO_CODE_LENGTH ? normalizePromoCode(raw) : '';
  const rule = code ? s.config.promoCodes.get(code) : undefined;
  if (!rule) throw new ValidationError(['promo']);
  return json({ code, rule });
};
