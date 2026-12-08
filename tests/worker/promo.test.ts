import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseOrderRequest } from '../../worker/services/OrderFactory.ts';
import { ValidationError } from '../../worker/errors/AppError.ts';
import { parsePromoCodes } from '../../worker/domain/promo.ts';
import { loadConfig } from '../../worker/config/appConfig.ts';
import { customerConfirmation, shopNotification } from '../../worker/email/templates.ts';
import type { Env } from '../../worker/config/env.ts';
import type { Order } from '../../worker/domain/order.ts';
import { CATALOG, CONFIG, ORDER_BODY } from './helpers.ts';

const CODES = parsePromoCodes('{"zima10": {"percent": 10}, "Test1": {"total": 100}, "HALF": {"total": 5000}}');
const order = (body: object) => parseOrderRequest({ ...ORDER_BODY, ...body }, CATALOG, CONFIG, CODES).fields;

test('promo: "total" code - the whole order, delivery included, costs the set amount', () => {
  const f = order({ promo: 'test1', items: [{ id: 'rose', qty: 2 }] }); // 80 PLN + 14.99 PLN delivery
  assert.equal(f.total, 100);
  assert.equal(f.discount, 8000 + 1499 - 100);
  assert.equal(f.itemsTotal - f.discount + f.deliveryCost, f.total, 'the summary adds up');
  assert.equal(f.promoCode, 'TEST1');
});

test('promo: "total" never raises the price; spaces and case do not matter', () => {
  const f = order({ promo: '  half ', items: [{ id: 'shell', qty: 1 }] }); // 30 PLN + 14.99 PLN < 50 PLN
  assert.equal(f.total, 3000 + 1499);
  assert.equal(f.discount, 0);
});

test('promo: "percent" off the products after 2+1, delivery not discounted', () => {
  const f = order({ promo: 'ZIMA10', items: [{ id: 'rose', qty: 2 }, { id: 'shell', qty: 1 }] }); // 110 - 30 (2+1) = 80 PLN
  assert.equal(f.discount, 3000 + 800);
  assert.equal(f.total, 8000 - 800 + 1499);
});

test('promo: unknown code → field error (not a silent full price); no code = no change', () => {
  assert.throws(() => order({ promo: 'NOPE' }), (e) => e instanceof ValidationError && e.fields.join() === 'promo');
  assert.throws(() => parseOrderRequest({ ...ORDER_BODY, promo: 'TEST1' }, CATALOG, CONFIG), ValidationError, 'no codes configured');
  const f = order({ promo: '' });
  assert.equal(f.promoCode, null);
  assert.equal(f.total, 4000 + 1499);
});

test('promo: invalid PROMO_CODES ignored with a config issue, codes normalized to uppercase', () => {
  const bad = (PROMO_CODES: string) => loadConfig({ PROMO_CODES } as Env);
  for (const json of ['{', '{"X": {"percent": 0}}', '{"X": {"total": 50}}', '{"X": {"percent": 10, "total": 100}}', '[]']) {
    const c = bad(json);
    assert.equal(c.promoCodes.size, 0, json);
    assert.ok(c.issues.some((i) => i.startsWith('PROMO_CODES')), json);
  }
  assert.deepEqual([...bad('{"abc": {"percent": 5}}').promoCodes.keys()], ['ABC']);
});

test('promo: emails name the code next to the discount', () => {
  const o = { number: 'BN-TEST22', customerName: 'Anna', discount: 9399, promoCode: 'TEST1', deliveryPointId: 'KRA01M', deliveryCost: 1499, itemsTotal: 8000, total: 100, gift: false, notes: null } as unknown as Order;
  const items = [{ productId: 'rose', name: 'Rose', unitPrice: 4000, quantity: 2 }];
  const mail = customerConfirmation(o, items, 'https://byncandles.pl');
  assert.match(mail.text, /Rabat \(kod TEST1\): −93,99/);
  assert.match(mail.html, /Rabat \(kod TEST1\)/);
  assert.match(shopNotification(o, items, { shipment: { kind: 'disabled' }, paidLate: false, customerEmailSent: true, adminUrl: 'https://byncandles.pl/api/admin' }).text, /kod TEST1/);
});

test('promo: the cart preview (pricing.totals) gives the same amount as the order API', async () => {
  const { totals } = await import('../../src/lib/pricing.ts');
  const lines = [{ id: 'rose', price: 4000, qty: 2 }, { id: 'shell', price: 3000, qty: 1 }];
  for (const [code, rule] of CODES) {
    const preview = totals(lines, CONFIG, rule);
    const f = order({ promo: code, items: [{ id: 'rose', qty: 2 }, { id: 'shell', qty: 1 }] });
    assert.equal(preview.total, f.total, code);
    assert.equal(preview.discount + preview.codeDiscount, f.discount, code);
  }
  assert.equal(totals([], CONFIG, { total: 100 }).total, 0, 'empty cart stays 0');
});
