/**
 * Raw browser request → order data (pure function).
 *
 * 1. `requestSchema` (Zod): request shape - text stripped of control characters and trimmed to limits,
 *    non-object / wrong field type → empty value (the field rule reports the error), items via a separate, strict schema.
 * 2. `parseOrderForm`: field rules - THE SAME schema as the form in the browser (src/lib/checkout.ts).
 * 3. Prices and names only from the build-time catalog - the client sends only id + qty.
 */
import * as z from 'zod/mini';
import { parseOrderForm, withinOrderLimits, type Field } from '../../src/lib/checkout.ts';
import { totals, type ShopConfig } from '../../src/lib/pricing.ts';
import type { Catalog } from '../../src/scripts/cart-store.ts';
import { MAX_LINES_PER_ORDER, MAX_QTY_PER_LINE, MIN_ORDER_TOTAL, type NewOrder, type OrderItem } from '../domain/order.ts';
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

export const itemsSchema = z
  .array(z.object({ id: z.string().check(z.minLength(1), z.maxLength(100)), qty: z.int().check(z.gte(1), z.lte(MAX_QTY_PER_LINE)) }))
  .check(
    z.minLength(1),
    z.maxLength(MAX_LINES_PER_ORDER),
    z.refine((items) => new Set(items.map((i) => i.id)).size === items.length, 'duplicate product'),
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
    gift: flag,
    terms: flag,
    items: z.optional(z.unknown()),
    previous: z.catch(z.optional(uuidSchema), undefined),
  }),
);

export interface ParsedOrder {
  fields: Pick<NewOrder, 'customerName' | 'email' | 'phone' | 'deliveryPointId' | 'gift' | 'notes' | 'itemsTotal' | 'discount' | 'deliveryCost' | 'total'>;
  items: OrderItem[];
  previousOrderId?: string;
}

/**
 * @param catalog catalog minus taken items - a preliminary stock check (the final one: reservation in D1)
 * @throws ValidationError (form fields + 'items') | InsufficientStockError
 */
export function parseOrderRequest(body: unknown, catalog: Catalog, cfg: ShopConfig): ParsedOrder {
  const req = z.parse(requestSchema, body); // does not throw: every field has a fallback value
  const form = parseOrderForm(req);
  const items = z.safeParse(itemsSchema, req.items);
  const invalid: (Field | 'items')[] = [...(form.ok ? [] : form.fields), ...(items.success ? [] : ['items' as const])];
  if (!form.ok || !items.success) throw new ValidationError(invalid);

  const missing = items.data.filter(({ id, qty }) => !catalog[id] || qty > catalog[id][2]).map(({ id }) => id);
  if (missing.length) throw new InsufficientStockError(missing);

  const lines: OrderItem[] = items.data.map(({ id, qty }) => ({ productId: id, name: catalog[id][0], unitPrice: catalog[id][1], quantity: qty }));
  const sum = totals(lines.map((i) => ({ id: i.productId, price: i.unitPrice, qty: i.quantity })), cfg);
  // The gateway will not accept a transaction below 1 PLN (e.g. a product priced 0 in the panel).
  if (sum.total < MIN_ORDER_TOTAL) throw new ValidationError(['items']);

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
      discount: sum.discount,
      deliveryCost: sum.shipping,
      total: sum.total,
    },
    items: lines,
    previousOrderId: req.previous,
  };
}
