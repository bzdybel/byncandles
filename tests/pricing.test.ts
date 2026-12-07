import { test } from 'node:test';
import assert from 'node:assert/strict';
import { promoDiscount, totals } from '../src/lib/pricing.ts';
import { formatMinor, toMinor } from '../src/lib/money.ts';
import { fill, plural } from '../src/lib/i18n.ts';
import { cart } from '../src/i18n/pl.ts';

const cfg = { shipping: 1499, freeFrom: 15000, promo2plus1: true };

test('2+1: every third item, the cheapest, is free', () => {
  assert.equal(promoDiscount([{ id: 'a', price: 1900, qty: 2 }]), 0);
  assert.equal(promoDiscount([{ id: 'a', price: 1900, qty: 3 }]), 1900);
  // 5 × 19 PLN + 39 PLN → 6 items → 2 free (the two cheapest)
  assert.equal(promoDiscount([{ id: 'a', price: 1900, qty: 5 }, { id: 'b', price: 3900, qty: 1 }]), 3800);
  assert.equal(promoDiscount([{ id: 'a', price: 2500, qty: 1 }, { id: 'b', price: 3500, qty: 1 }, { id: 'c', price: 4500, qty: 1 }]), 2500);
});

test('totals: shipping, free shipping after discount, empty cart', () => {
  const t = totals([{ id: 'a', price: 2500, qty: 1 }], cfg);
  assert.deepEqual([t.subtotal, t.discount, t.shipping, t.total, t.missingForFree], [2500, 0, 1499, 3999, 12500]);
  const free = totals([{ id: 'a', price: 6000, qty: 3 }], cfg); // 180 − 60 = 120 < 150 → paid shipping
  assert.equal(free.shipping, 1499);
  const free2 = totals([{ id: 'a', price: 8000, qty: 3 }], cfg); // 240 − 80 = 160 ≥ 150 → free shipping
  assert.deepEqual([free2.shipping, free2.missingForFree, free2.freeProgress], [0, undefined, 1]);
  assert.equal(totals([], cfg).total, 0);
  assert.equal(totals([{ id: 'a', price: 1900, qty: 3 }], { ...cfg, promo2plus1: false }).discount, 0);
});

test('amounts: minor units without floating-point errors', () => {
  assert.equal(toMinor(19.99), 1999);
  assert.equal(toMinor(0.1 + 0.2), 30);
  assert.equal(formatMinor(1999).replace(/\s/g, ' '), '19,99 z\u0142'); // pl-PL currency format (PLN symbol)
});

test('i18n: placeholders and plural forms', () => {
  assert.equal(fill('{n} left', { n: 2 }), '2 left');
  assert.equal(fill('{a} {b}', { a: 'x' }), 'x {b}');
  const p = cart.products;
  const [one, few, many] = p;
  assert.deepEqual([1, 2, 4, 5, 12, 14, 22, 25, 101].map((n) => plural(n, p)), [one, few, few, many, many, many, few, many, many]);
});

test('free delivery from exactly the threshold (100 PLN), 9.99 below it', () => {
  const shop = { shipping: 999, freeFrom: 10000, promo2plus1: false };
  assert.equal(totals([{ id: 'a', price: 9999, qty: 1 }], shop).shipping, 999);
  assert.equal(totals([{ id: 'a', price: 10000, qty: 1 }], shop).shipping, 0);
  assert.equal(totals([{ id: 'a', price: 4000, qty: 3 }], shop).shipping, 0);
});

test('cart: colour and scent - lines fitted to the lists, merged, stock shared by variants, 10 candles at most', async () => {
  const { reconcile } = await import('../src/scripts/cart-store.ts');
  const options = { colors: ['Pink', 'White'], scents: ['Brownie', 'None'], products: ['rose'] };
  const base = { name: 'Rose', price: 1900, url: '/shop/rose/' };
  const catalog = {
    rose: ['Rose', 1900, 4, '/shop/rose/'] as [string, number, number, string],
    shell: ['Shell', 3900, 20, '/shop/shell/'] as [string, number, number, string],
  };
  const { items, changed } = reconcile(
    [
      { ...base, id: 'rose', qty: 1, max: 4 }, // an older cart without a variant → defaults
      { ...base, id: 'rose', qty: 2, max: 4, variant: { color: 'Green', scent: 'Brownie' } }, // colour removed → default, merged
      { ...base, id: 'rose', qty: 2, max: 4, variant: { color: 'White', scent: 'None' } }, // over the shared stock of 4
      { id: 'shell', name: 'Shell', price: 3900, url: '/shop/shell/', qty: 9, max: 20, variant: { color: 'Pink', scent: 'None' } }, // no choice; over 10 in total
    ],
    catalog,
    options,
  );
  assert.equal(changed, true);
  assert.deepEqual(items.map((i) => [i.id, i.variant?.color, i.variant?.scent, i.qty]), [
    ['rose', 'Pink', 'Brownie', 3],
    ['rose', 'White', 'None', 1],
    ['shell', undefined, undefined, 6],
  ]);
  assert.equal(reconcile(items, catalog, options).changed, false);

  const own = { ...options, productColors: { rose: ['Heather', 'Cream'] } };
  const fitted = reconcile(items, catalog, own).items.filter((i) => i.id === 'rose');
  assert.deepEqual(fitted.map((i) => [i.variant?.color, i.variant?.scent, i.qty]), [['Heather', 'Brownie', 3], ['Heather', 'None', 1]], 'own list: unknown colour → its first colour');
});

test('cart reconciled with the catalog (price change, stock change, sold out)', async () => {
  const { reconcile } = await import('../src/scripts/cart-store.ts');
  const items = [
    { id: 'rose', name: 'Rose', price: 2500, qty: 3, max: 5, url: '/shop/rose/' },
    { id: 'shell', name: 'Shell', price: 3900, qty: 1, max: 2, url: '/shop/shell/' },
    { id: 'cow', name: 'Cow', price: 3500, qty: 1, max: 1, url: '/shop/cow/' },
  ];
  const catalog = {
    rose: ['Rose', 1900, 2, '/shop/rose/'] as [string, number, number, string],
    shell: ['Shell', 3900, 2, '/shop/shell/'] as [string, number, number, string],
  };
  const { items: next, changed } = reconcile(items, catalog);
  assert.equal(changed, true);
  assert.deepEqual(next.map((i) => [i.id, i.price, i.qty]), [['rose', 1900, 2], ['shell', 3900, 1]]);
  assert.equal(reconcile(next, catalog).changed, false);
});
