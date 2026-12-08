/**
 * Order: form rules (Zod schema) and the text summary.
 * The same schema validates the form in the browser and the request in the orders API (worker/services/OrderFactory.ts) -
 * a single source of rules, and the server never relies on the browser alone.
 * `zod/mini` instead of `zod`: the same library, but a functional API that tree-shakes - ~5 KB gzip instead of ~90 KB.
 * Texts are injected (not imported) so they do not end up in the shared JS bundle of every page.
 */
import * as z from 'zod/mini';
import type { cart, checkout } from '../i18n/pl.ts';
import { fill } from './i18n.ts';
import { formatMinor } from './money.ts';
import type { Totals } from './pricing.ts';
import type { Variant } from './variants.ts';

export { MAX_LINES_PER_ORDER, MAX_QTY_PER_LINE, MAX_UNITS_PER_ORDER, withinOrderLimits } from './variants.ts';

/** Lenient: spaces, dashes, parentheses and a +48/0048 prefix are allowed. */
export const normalizePhone = (v: string) => v.replace(/[\s\-()]/g, '').replace(/^(\+48|0048)/, '');
export const normalizeLocker = (v: string) => v.trim().toUpperCase();

/**
 * Form data schema. Fields are normalized (`overwrite`) before validation,
 * so the parse result is ready to store: a 9-digit phone number, the parcel locker code in uppercase.
 */
export const orderFormSchema = z.object({
  /** First and last name - they go on the parcel label. */
  name: z.string().check(z.trim(), z.regex(/^\S+(\s+\S+)+$/)),
  /** z.email(): no commas, brackets or multiple addresses in one field (the e-mail goes to Resend as the recipient). */
  email: z.pipe(z.string().check(z.trim(), z.maxLength(254)), z.email()),
  phone: z.string().check(z.overwrite(normalizePhone), z.regex(/^\d{9}$/)),
  locker: z.string().check(z.overwrite(normalizeLocker), z.regex(/^[A-Z0-9-]{4,12}$/)),
  terms: z.literal(true),
  gift: z.optional(z.boolean()),
  notes: z.optional(z.string()),
  /** Promo code - checked only by the API (the codes are a Worker secret). */
  promo: z.optional(z.string()),
});

/** Raw form data (before validation). */
export interface OrderForm {
  name: string;
  email: string;
  phone: string;
  locker: string;
  gift?: boolean;
  notes?: string;
  promo?: string;
  terms: boolean;
}
export type ValidOrderForm = z.output<typeof orderFormSchema>;

/** Form fields with an error message - in display order ('promo': only the API reports it - unknown code). */
export const FIELDS = ['name', 'email', 'phone', 'locker', 'promo', 'terms'] as const;
export type Field = (typeof FIELDS)[number];

const isField = (key: unknown): key is Field => (FIELDS as readonly unknown[]).includes(key);

/** Validates the form: normalized data or a list of invalid fields (in FIELDS order). */
export function parseOrderForm(form: unknown): { ok: true; data: ValidOrderForm } | { ok: false; fields: Field[] } {
  const r = z.safeParse(orderFormSchema, form);
  if (r.success) return { ok: true, data: r.data };
  const invalid = new Set(r.error.issues.map((i) => i.path[0]).filter(isField));
  return { ok: false, fields: FIELDS.filter((f) => invalid.has(f)) };
}

/** Returns the list of invalid fields (empty = valid). */
export const validate = (form: OrderForm): Field[] => {
  const r = parseOrderForm(form);
  return r.ok ? [] : r.fields;
};

export interface SummaryTexts {
  text: (typeof checkout)['text'];
  free: (typeof cart)['free'];
  /** "colour: {color}, scent: {scent}" - src/i18n/pl.ts → variants.label */
  variant: string;
}
export interface SummaryLine { name: string; qty: number; price: number; variant?: Variant }

/** Product name with its colour and scent, e.g. "Alpaka (kolor: różowy, zapach: brownie z pomarańczą)". */
export const lineName = (l: { name: string; variant?: Variant }, variantText: string) =>
  l.variant ? `${l.name} (${fill(variantText, { color: l.variant.color, scent: l.variant.scent })})` : l.name;

export function summaryText(lines: SummaryLine[], totals: Totals, form: OrderForm, t: SummaryTexts): string {
  return [
    t.text.header,
    ...lines.map((l) => fill(t.text.line, { name: lineName(l, t.variant), qty: l.qty, price: formatMinor(l.price * l.qty) })),
    ...(totals.discount ? [fill(t.text.discount, { price: formatMinor(totals.discount) })] : []),
    fill(t.text.shipping, { locker: normalizeLocker(form.locker), price: totals.shipping ? formatMinor(totals.shipping) : t.free }),
    fill(t.text.total, { price: formatMinor(totals.total) }),
    '',
    `${form.name.trim()} · ${form.email.trim()} · ${normalizePhone(form.phone)}`,
    ...(form.gift ? [t.text.gift] : []),
    ...(form.notes?.trim() ? [fill(t.text.notes, { notes: form.notes.trim() })] : []),
    ...(form.promo?.trim() ? [fill(t.text.promo, { code: form.promo.trim().toUpperCase() })] : []),
  ].join('\n');
}
