/**
 * Raw browser request → order data (pure function).
 *
 * 1. `requestSchema` (Zod): request shape - text stripped of control characters and trimmed to limits,
 *    non-object / wrong field type → empty value (the field rule reports the error), items via a separate, strict schema.
 * 2. `parseOrderForm`: field rules - THE SAME schema as the form in the browser (src/lib/checkout.ts).
 * 3. Prices and names only from the build-time catalog - the client sends only id + qty (+ colour and scent).
 * 4. Colour and scent only from the lists in the shop settings; lines of one product are merged into one order item
 *    (stock is reserved per product).
 * 5. Promo code only from the Worker configuration (domain/promo.ts); an unknown code = field error, not a silent full price.
 */
import * as z from 'zod/mini';
import { parseOrderForm, withinOrderLimits, type Field } from '../../src/lib/checkout.ts';
import { totals, type ShopConfig } from '../../src/lib/pricing.ts';
import { isValidVariant, lineKey, NO_VARIANTS } from '../../src/lib/variants.ts';
import type { Catalog } from '../../src/scripts/cart-store.ts';
import { MAX_LINES_PER_ORDER, MAX_QTY_PER_LINE, MIN_ORDER_TOTAL, type NewOrder, type OrderItem } from '../domain/order.ts';
import { MAX_PROMO_CODE_LENGTH, normalizePromoCode, promoCodeDiscount, type PromoCodes } from '../domain/promo.ts';
import { InsufficientStockError, ValidationError } from '../errors/AppError.ts';
import { uuidSchema } from '../utils/ports.ts';

/** Field text: wrong type → '', no control characters (newline allowed in notes), trimmed to `max`. */
const text = (max: number, multiline = false) =>
  z.pipe(
    z.catch(z.string(), ''),
    z.transform((v) =>
      v
        .replace(multiline ? /[\u0000-\u0009\u000B-\u001F\u007F]/g : /[\u0000-\u001F\u007F]/g, ' ')
        .trim()
        .slice(0, max),
    ),
  );

/** Only `true` from JSON (not "true", not 1) - acceptance of the terms must be explicit. */
const flag = z.catch(z.boolean(), false);

const optionValue = z.string().check(z.minLength(1), z.maxLength(60));

export const itemsSchema = z
  .array(
    z.object({
      id: z.string().check(z.minLength(1), z.maxLength(100)),
      qty: z.int().check(z.gte(1), z.lte(MAX_QTY_PER_LINE)),
      variant: z.optional(z.object({ color: optionValue, scent: optionValue })),
    }),
  )
  .check(
    z.minLength(1),
    z.maxLength(MAX_LINES_PER_ORDER),
    z.refine((items) => new Set(items.map(lineKey)).size === items.length, 'duplicate line'),
    z.refine(withinOrderLimits, 'order limits'),
  );

export const requestSchema = z.pipe(
  z.transform((v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {})),
  z.object({
    name: text(100),
    email: text(254),
    phone: text(30),
    locker: text(20),
    notes: text(500, true),
    promo: text(MAX_PROMO_CODE_LENGTH),
    gift: flag,
    terms: flag,
    items: z.optional(z.unknown()),
    previous: z.catch(z.optional(uuidSchema), undefined),
  }),
);

export interface ParsedOrder {
  fields: Pick<NewOrder, 'customerName' | 'email' | 'phone' | 'deliveryPointId' | 'gift' | 'notes' | 'itemsTotal' | 'discount' | 'promoCode' | 'deliveryCost' | 'total'>;
  items: OrderItem[];
  previousOrderId?: string;
}

/**
 * @param catalog catalog minus taken items - a preliminary stock check (the final one: reservation in D1)
 * @param promoCodes codes from the Worker configuration (PROMO_CODES)
 * @throws ValidationError (form fields + 'items') | InsufficientStockError
 */
export function parseOrderRequest(body: unknown, catalog: Catalog, cfg: ShopConfig, promoCodes: PromoCodes = new Map()): ParsedOrder {
  const req = z.parse(requestSchema, body); // does not throw: every field has a fallback value
  const form = parseOrderForm(req);
  const options = cfg.options ?? NO_VARIANTS;
  const items = z.safeParse(itemsSchema, req.items);
  const itemsOk = items.success && items.data.every((i) => isValidVariant(options, i.id, i.variant));
  const promoCode = req.promo ? normalizePromoCode(req.promo) : null;
  const promoRule = promoCode ? promoCodes.get(promoCode) : undefined;
  const promoOk = !promoCode || promoRule !== undefined;
  const invalid: (Field | 'items')[] = [...(form.ok ? [] : form.fields), ...(promoOk ? [] : ['promo' as const]), ...(itemsOk ? [] : ['items' as const])];
  if (!form.ok || !items.success || !itemsOk || !promoOk) throw new ValidationError(invalid);

  const byProduct = new Map<string, OrderItem>();
  for (const { id, qty, variant } of items.data) {
    const known = byProduct.get(id);
    const line = known ?? { productId: id, name: catalog[id]?.[0] ?? '', unitPrice: catalog[id]?.[1] ?? 0, quantity: 0 };
    line.quantity += qty;
    if (variant) (line.variants ??= []).push({ ...variant, qty });
    if (!known) byProduct.set(id, line);
  }
  const lines = [...byProduct.values()];

  const missing = lines.filter(({ productId, quantity }) => !catalog[productId] || quantity > catalog[productId][2]).map((l) => l.productId);
  if (missing.length) throw new InsufficientStockError(missing);

  const sum = totals(lines.map((i) => ({ id: i.productId, price: i.unitPrice, qty: i.quantity })), cfg);
  // The gateway will not accept a transaction below 1 PLN (e.g. a product priced 0 in the panel).
  if (sum.total < MIN_ORDER_TOTAL) throw new ValidationError(['items']);
  const codeDiscount = promoRule ? promoCodeDiscount(promoRule, sum) : 0;

  const f = form.data;
  return {
    fields: {
      customerName: f.name,
      email: f.email,
      phone: f.phone,
      deliveryPointId: f.locker,
      gift: f.gift === true,
      notes: f.notes || null,
      itemsTotal: sum.subtotal,
      discount: sum.discount + codeDiscount,
      promoCode,
      deliveryCost: sum.shipping,
      total: sum.total - codeDiscount,
    },
    items: lines,
    previousOrderId: req.previous,
  };
}
