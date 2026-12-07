/**
 * Cart state in the browser: persistence (localStorage), events and reconciliation with the catalog.
 * Pricing logic: src/lib/pricing.ts. View: src/scripts/cart-ui.ts.
 *
 * Many customers at once: each customer's cart lives only in their browser (the server stores nothing),
 * and prices and stock are reconciled with /catalog.json (static, cached on the CDN). The final check
 * and the atomic stock reservation are done by the server when the order is created.
 */
import type { CartLine, ShopConfig } from '../lib/pricing.ts';
import { fitVariant, lineKey, MAX_UNITS_PER_ORDER, NO_VARIANTS, sameVariant, type Variant, type VariantOptions } from '../lib/variants.ts';

export interface CartItem extends CartLine {
  name: string;
  max: number; // stock level known to the client - shared by all variants of the product
  url: string;
  img?: string;
  /** Colour and scent (products with a choice only) - the same candle in another variant is a separate line. */
  variant?: Variant;
}

/** Catalog entry: [name, price in grosze, stock, url, thumbnail]. Arrays instead of objects = fewer bytes. */
export type CatalogRow = [name: string, price: number, max: number, url: string, img?: string];
export type Catalog = Record<string, CatalogRow>;

/** Changing the key version invalidates old carts (e.g. after a format change). */
export const STORAGE_KEY = 'byn-cart-v1';
export const CHANGE_EVENT = 'cart:change';
export const UPDATED_EVENT = 'cart:updated';
const SYNC_KEY = 'byn-cart-sync';
const SYNC_TTL_MS = 60_000;

export function read(): CartItem[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(data) ? data.filter((i): i is CartItem => typeof i?.id === 'string' && i.qty > 0) : [];
  } catch {
    return [];
  }
}

function write(items: CartItem[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    /* private mode / no storage space - the cart works until the page is closed */
  }
  document.dispatchEvent(new CustomEvent(CHANGE_EVENT));
}

const clamp = (qty: number, max: number) => Math.max(0, Math.min(Math.floor(qty), Math.max(0, max)));

/** Units in the cart: all of them, or of one product across its variants (optionally without one line). */
export const unitCount = (items: readonly CartItem[]) => items.reduce((s, i) => s + i.qty, 0);
export const productUnits = (items: readonly CartItem[], id: string, exceptKey?: string) =>
  items.reduce((s, i) => (i.id === id && lineKey(i) !== exceptKey ? s + i.qty : s), 0);

/** How many units this line may have: stock left after the product's other variants, and the order limit. */
export const lineRoom = (items: readonly CartItem[], item: CartItem) => {
  const key = lineKey(item);
  return Math.min(item.max - productUnits(items, item.id, key), MAX_UNITS_PER_ORDER - (unitCount(items) - item.qty));
};

export type AddResult = 'added' | 'stock' | 'orderLimit';

/** Adds one unit (of this colour and scent). */
export function add(item: Omit<CartItem, 'qty'>): AddResult {
  const items = read();
  if (unitCount(items) >= MAX_UNITS_PER_ORDER) return 'orderLimit';
  if (productUnits(items, item.id) >= item.max) return 'stock';
  const key = lineKey(item);
  const current = items.find((i) => lineKey(i) === key);
  write(current ? items.map((i) => (i === current ? { ...i, ...item, qty: i.qty + 1 } : i)) : [...items, { ...item, qty: 1 }]);
  return 'added';
}

/** @param key lineKey() of the cart line */
export function setQty(key: string, qty: number): void {
  const items = read();
  write(items.map((i) => (lineKey(i) === key ? { ...i, qty: clamp(qty, lineRoom(items, i)) } : i)).filter((i) => i.qty > 0));
}

export const remove = (key: string): void => write(read().filter((i) => lineKey(i) !== key));

/** Clears the cart - after a confirmed payment. */
export const clear = (): void => write([]);

/**
 * The last unpaid order from this browser (UUID). On a retry the server cancels it
 * and releases the units - otherwise the customer would block the last unit for themselves until the reservation ends.
 */
export const PENDING_ORDER_KEY = 'byn-pending-order';

/** Shop configuration embedded once per page (Base.astro → #shop-config). */
export function readConfig(): ShopConfig {
  const el = document.getElementById('shop-config');
  return el ? (JSON.parse(el.textContent ?? '{}') as ShopConfig) : { shipping: 0, promo2plus1: false };
}

/**
 * Pure function: fits the cart to the catalog (price, stock, sold out), the colour and scent lists and the order limits.
 * Returns the new cart and whether anything changed.
 */
export function reconcile(items: CartItem[], catalog: Catalog, options: VariantOptions = NO_VARIANTS): { items: CartItem[]; changed: boolean } {
  let changed = false;
  const lines = new Map<string, CartItem>();
  for (const i of items) {
    const row = catalog[i.id];
    if (!row) {
      changed = true;
      continue;
    }
    const [name, price, max, url, img] = row;
    const variant = fitVariant(options, i.id, i.variant);
    if (price !== i.price || max !== i.max || !sameVariant(variant, i.variant)) changed = true;
    const { variant: _old, ...rest } = i;
    const next: CartItem = { ...rest, name, price, max, url, img, ...(variant && { variant }) };
    const same = lines.get(lineKey(next)); // e.g. a removed colour fell back to the default one already in the cart
    if (same) {
      same.qty += next.qty;
      changed = true;
    } else lines.set(lineKey(next), next);
  }
  const out: CartItem[] = [];
  for (const i of lines.values()) {
    const qty = clamp(i.qty, Math.min(i.max - productUnits(out, i.id), MAX_UNITS_PER_ORDER - unitCount(out)));
    if (qty !== i.qty) changed = true;
    if (qty > 0) out.push({ ...i, qty });
  }
  return { items: out, changed };
}

/** Reconciles the cart with /catalog.json (at most once a minute per tab, unless `force`). */
export async function sync(force = false): Promise<void> {
  if (read().length === 0) return;
  try {
    const last = Number(sessionStorage.getItem(SYNC_KEY) ?? 0);
    if (!force && Date.now() - last < SYNC_TTL_MS) return;
    const res = await fetch('/catalog.json', { cache: 'no-cache' }); // ETag validation → usually 304
    if (!res.ok) return;
    const result = reconcile(read(), (await res.json()) as Catalog, readConfig().options);
    sessionStorage.setItem(SYNC_KEY, String(Date.now()));
    if (result.changed) {
      write(result.items);
      document.dispatchEvent(new CustomEvent(UPDATED_EVENT));
    }
  } catch {
    /* offline - the local cart stays, the server will verify the order anyway */
  }
}

/** Sync between browser tabs. */
export function onExternalChange(cb: () => void): void {
  window.addEventListener('storage', (e) => e.key === STORAGE_KEY && cb());
}
