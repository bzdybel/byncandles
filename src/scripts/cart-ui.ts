/** Shared cart rendering (drawer + checkout page). DOM only - pricing logic is in pricing.ts. */
import { cart as t } from '../i18n/pl.ts';
import { fill, plural } from '../lib/i18n.ts';
import { formatMinor } from '../lib/money.ts';
import type { Totals } from '../lib/pricing.ts';

const set = (root: ParentNode, key: string, text: string) => {
  const el = root.querySelector<HTMLElement>(`[data-t="${key}"]`);
  if (el) el.textContent = text;
};
const show = (root: ParentNode, key: string, visible: boolean) => {
  const el = root.querySelector<HTMLElement>(`[data-row="${key}"]`);
  if (el) el.hidden = !visible;
};

/** Fills in the CartTotals.astro component. `code` - applied promo code (checkout page), shown in the row label. */
export function renderTotals(root: ParentNode, totals: Totals, code?: string): void {
  set(root, 'subtotal', formatMinor(totals.subtotal));
  set(root, 'discount', `−${formatMinor(totals.discount)}`);
  set(root, 'codeDiscount', `−${formatMinor(totals.codeDiscount)}`);
  set(root, 'codeLabel', code ? fill(t.codeDiscountNamed, { code }) : t.codeDiscount);
  show(root, 'codeDiscount', totals.codeDiscount > 0);
  set(root, 'shipping', totals.shipping === 0 ? t.free : formatMinor(totals.shipping));
  set(root, 'total', formatMinor(totals.total));
  show(root, 'discount', totals.discount > 0);
}

/** Counter and label of the cart button in the header. */
export function renderCount(count: number): void {
  document.querySelectorAll<HTMLElement>('[data-cart-count]').forEach((el) => {
    el.textContent = String(count);
    el.hidden = count === 0;
  });
  const label = count === 0 ? t.open : fill(t.openWithCount, { n: count, products: plural(count, t.products) });
  document.querySelectorAll<HTMLElement>('[data-cart-open]').forEach((el) => el.setAttribute('aria-label', label));
}

/** Screen reader announcement (one aria-live region per page - in CartDrawer.astro). */
export function announce(message: string): void {
  const live = document.querySelector<HTMLElement>('[data-cart-live]');
  if (live) live.textContent = message;
}
