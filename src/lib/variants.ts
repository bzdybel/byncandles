/**
 * Candle scent chosen by the customer (the colour is always as in the photos). Pure functions, shared by the browser
 * (cart) and the orders API. List: shop settings in the panel (first item = default). Which products: every one except
 * beeswax candles and those marked "no scent choice" in the panel (src/lib/shop.ts → hasVariants).
 * No import of Zod or anything heavy: this file ends up in the cart bundle on every page.
 */

export interface Variant {
  scent: string;
}

export interface VariantOptions {
  scents: string[];
  /** IDs of products with a scent choice. */
  products: string[];
  /** Beeswax candles: natural colour and scent, always the same - no "every candle differs" note. */
  natural?: string[];
}

export const NO_VARIANTS: VariantOptions = { scents: [], products: [] };

/** Order limits (shared by the cart, the form and the API): an unpaid reservation takes units away from others. */
export const MAX_QTY_PER_LINE = 10; // per product, all its variants together
export const MAX_UNITS_PER_ORDER = 10;
export const MAX_LINES_PER_ORDER = 20;

/** Cart line identity: the same candle in another scent is a separate line. */
export const lineKey = (l: { id: string; variant?: Variant }): string => (l.variant ? `${l.id}\u0000${l.variant.scent}` : l.id);

export const hasChoice = (o: VariantOptions, id: string): boolean => o.products.includes(id);

/** Whether the variant fits the product: a product with a choice needs values from the lists, any other product none. */
export function isValidVariant(o: VariantOptions, id: string, v: Variant | undefined): boolean {
  if (!hasChoice(o, id)) return v === undefined;
  return v !== undefined && o.scents.includes(v.scent);
}

/** Fits a variant to the current list (an older cart, a value removed in the panel): an unknown scent → the default. */
export function fitVariant(o: VariantOptions, id: string, v: Partial<Variant> | undefined): Variant | undefined {
  if (!hasChoice(o, id)) return undefined;
  return { scent: v?.scent && o.scents.includes(v.scent) ? v.scent : o.scents[0] };
}

/** Whether to show the "colour and scent always differ a little" note: true when any candle is not a beeswax one. */
export const needsUniqueNote = (o: VariantOptions, ids: readonly string[]): boolean => ids.some((id) => !o.natural?.includes(id));

export const sameVariant = (a: Variant | undefined, b: Variant | undefined): boolean =>
  a === b || (a !== undefined && b !== undefined && a.scent === b.scent);

/** Whether the lines fit the order limits (units per product across its variants, units in total, number of lines). */
export function withinOrderLimits(lines: readonly { id: string; qty: number }[]): boolean {
  const perProduct = new Map<string, number>();
  for (const l of lines) perProduct.set(l.id, (perProduct.get(l.id) ?? 0) + l.qty);
  return (
    lines.length <= MAX_LINES_PER_ORDER &&
    [...perProduct.values()].every((q) => q <= MAX_QTY_PER_LINE) &&
    lines.reduce((s, l) => s + l.qty, 0) <= MAX_UNITS_PER_ORDER
  );
}
