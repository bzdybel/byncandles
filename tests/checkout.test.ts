import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizePhone, summaryText, validate } from '../src/lib/checkout.ts';
import { totals } from '../src/lib/pricing.ts';
import { formatMinor } from '../src/lib/money.ts';
import { fill } from '../src/lib/i18n.ts';
import { cart, checkout, variants } from '../src/i18n/pl.ts';

const texts = { text: checkout.text, free: cart.free, variant: variants.label };

const ok = { name: 'Anna Smith', email: 'anna@example.com', phone: '+48 600-100-200', locker: 'kra01m', terms: true };

test('validation: valid data and typical errors', () => {
  assert.deepEqual(validate(ok), []);
  assert.deepEqual(validate({ ...ok, name: 'Anna', email: 'anna@', phone: '123', locker: '', terms: false }), ['name', 'email', 'phone', 'locker', 'terms']);
  assert.equal(normalizePhone('(0048) 600 100 200'), '600100200');
});

test('order summary for a message', () => {
  const lines = [{ id: 'a', name: 'Rose', price: 1900, qty: 3 }];
  const text = summaryText(lines, totals(lines, { shipping: 1499, promo2plus1: true }), { ...ok, gift: true }, texts);
  assert.ok(text.includes(fill(checkout.text.line, { name: 'Rose', qty: 3, price: formatMinor(5700) })));
  assert.ok(text.includes(fill(checkout.text.discount, { price: formatMinor(1900) })));
  assert.ok(text.includes(fill(checkout.text.shipping.split('{price}')[0], { locker: 'KRA01M' })));
  assert.match(text, /600100200/);
  assert.ok(text.includes(checkout.text.gift));
  assert.ok(!text.includes(checkout.text.notes.split('{notes}')[0]), 'no notes line without notes');
});

test('order summary for a message: colour and scent next to the product', () => {
  const lines = [{ id: 'a', name: 'Alpaka', price: 4000, qty: 2, variant: { color: 'Różowy', scent: 'Brownie z pomarańczą' } }];
  const text = summaryText(lines, totals(lines, { shipping: 999, promo2plus1: false }), ok, texts);
  assert.ok(text.includes('Alpaka (kolor: Różowy, zapach: Brownie z pomarańczą) × 2'), text);
});

test('form schema (Zod): normalizes data - the same in the browser and in the API', async () => {
  const { parseOrderForm } = await import('../src/lib/checkout.ts');
  const r = parseOrderForm({ ...ok, name: '  Anna   Smith ', email: ' anna@example.com ', phone: '0048 600-100-200', locker: ' kra01m ' });
  assert.ok(r.ok);
  if (r.ok) assert.deepEqual([r.data.name, r.data.email, r.data.phone, r.data.locker], ['Anna   Smith', 'anna@example.com', '600100200', 'KRA01M']);
  assert.deepEqual(parseOrderForm({ ...ok, terms: 'true' }), { ok: false, fields: ['terms'] }, 'consent only as true');
  assert.deepEqual(parseOrderForm({}), { ok: false, fields: ['name', 'email', 'phone', 'locker', 'terms'] });
});
