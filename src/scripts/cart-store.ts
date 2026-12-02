/**
 * Cart state in the browser: persistence (localStorage), events and reconciliation with the catalog.
 * Pricing logic: src/lib/pricing.ts. View: src/scripts/cart-ui.ts.
 *
 * Many customers at once: each customer's cart lives only in their browser (the server stores nothing),
 * and prices and stock are reconciled with /catalog.json (static, cached on the CDN). The final check
 * and the atomic stock reservation are done by the server when the order is created.
 */
import type { CartLine, ShopConfig } from '../lib/pricing.ts';

export interface CartItem extends CartLine {
  name: string;
  max: number; // stock level known to the client
  url: string;
  img?: string;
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

/** Adds one unit; false when the stock limit is reached. */
export function add(item: Omit<CartItem, 'qty'>): boolean {
  const items = read();
  const current = items.find((i) => i.id === item.id);
  const next = clamp((current?.qty ?? 0) + 1, item.max);
  if (next === (current?.qty ?? 0)) return false;
  write(current ? items.map((i) => (i.id === item.id ? { ...i, ...item, qty: next } : i)) : [...items, { ...item, qty: next }]);
  return true;
}

export function setQty(id: string, qty: number): void {
  write(read().map((i) => (i.id === id ? { ...i, qty: clamp(qty, i.max) } : i)).filter((i) => i.qty > 0));
}

export const remove = (id: string): void => write(read().filter((i) => i.id !== id));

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

/** Pure function: fits the cart to the catalog. Returns the new cart and whether anything changed. */
export function reconcile(items: CartItem[], catalog: Catalog): { items: CartItem[]; changed: boolean } {
  let changed = false;
  const next = items.flatMap((i) => {
    const row = catalog[i.id];
    if (!row) {
      changed = true;
      return [];
    }
    const [name, price, max, url, img] = row;
    const qty = clamp(i.qty, max);
    if (qty !== i.qty || price !== i.price || max !== i.max) changed = true;
    return qty > 0 ? [{ ...i, name, price, max, url, img, qty }] : [];
  });
  return { items: next, changed };
}

/** Reconciles the cart with /catalog.json (at most once a minute per tab, unless `force`). */
export async function sync(force = false): Promise<void> {
  if (read().length === 0) return;
  try {
    const last = Number(sessionStorage.getItem(SYNC_KEY) ?? 0);
    if (!force && Date.now() - last < SYNC_TTL_MS) return;
    const res = await fetch('/catalog.json', { cache: 'no-cache' }); // ETag validation → usually 304
    if (!res.ok) return;
    const result = reconcile(read(), (await res.json()) as Catalog);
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
