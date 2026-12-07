import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseOrderRequest } from '../../worker/services/OrderFactory.ts';
import { InsufficientStockError, ValidationError } from '../../worker/errors/AppError.ts';
import { emails, variants } from '../../src/i18n/pl.ts';
import { fill } from '../../src/lib/i18n.ts';
import { applyReserved } from '../../worker/services/StockService.ts';
import { holdsStock, isPaidLate, orderNumber, orderProblems, OrderStatus, publicStatus, RESERVATION_MS, type Order } from '../../worker/domain/order.ts';
import { customerConfirmation, shopNotification } from '../../worker/email/templates.ts';
import { needsUniqueNote, NO_VARIANTS, withinOrderLimits } from '../../src/lib/variants.ts';
import { CATALOG, CONFIG, ORDER_BODY } from './helpers.ts';

/** Rose has a colour and scent choice, shell does not (like the lemon or beeswax candles). */
const OPTIONS = { colors: ['Pink', 'White'], scents: ['Brownie', 'None'], products: ['rose'] };
const WITH_OPTIONS = { ...CONFIG, options: OPTIONS };
const pinkBrownie = { color: 'Pink', scent: 'Brownie' };
const whiteNone = { color: 'White', scent: 'None' };

const invalidFields = (body: unknown) => {
  try {
    parseOrderRequest(body, CATALOG, CONFIG);
  } catch (e) {
    if (e instanceof ValidationError) return e.fields;
    throw e;
  }
  return [];
};

test('order: prices from the catalog, not from the client', () => {
  const p = parseOrderRequest({ ...ORDER_BODY, items: [{ id: 'rose', qty: 2, price: 1 }] }, CATALOG, CONFIG);
  assert.deepEqual(p.items, [{ productId: 'rose', name: 'Rose', unitPrice: 4000, quantity: 2 }]);
  assert.equal(p.fields.total, 8000 + 1499);
  assert.equal(p.fields.phone, '600100200');
  assert.equal(p.fields.deliveryPointId, 'KRA01M');
});

test('order: 2+1 and free shipping calculated as in the cart', () => {
  const p = parseOrderRequest({ ...ORDER_BODY, items: [{ id: 'rose', qty: 2 }, { id: 'shell', qty: 1 }] }, CATALOG, CONFIG);
  assert.equal(p.fields.discount, 3000);
  assert.equal(p.fields.deliveryCost, 1499); // 110 PLN < 200 PLN
});

test('order: invalid fields → ValidationError with a list of fields', () => {
  assert.deepEqual(invalidFields({ ...ORDER_BODY, email: 'x', terms: false }), ['email', 'terms']);
  assert.deepEqual(invalidFields(null), ['name', 'email', 'phone', 'locker', 'terms', 'items']);
  assert.deepEqual(invalidFields({ ...ORDER_BODY, terms: 'true' }), ['terms'], 'only boolean true');
});

test('order: items - duplicates, out-of-range quantities, too many lines, empty list', () => {
  for (const items of [
    [{ id: 'rose', qty: 1 }, { id: 'rose', qty: 1 }],
    [{ id: 'rose', qty: 0 }],
    [{ id: 'rose', qty: 1.5 }],
    [{ id: 'rose', qty: 51 }],
    [{ id: 5, qty: 1 }],
    [],
    'rose',
    Array.from({ length: 31 }, (_, i) => ({ id: `p${i}`, qty: 1 })),
  ]) {
    assert.deepEqual(invalidFields({ ...ORDER_BODY, items }), ['items'], JSON.stringify(items).slice(0, 40));
  }
});

test('order: amount below the gateway minimum (0 PLN product) → items error, not 502 from the gateway', () => {
  const free = { freebie: ['Freebie', 0, 5, '/x/', ''] as [string, number, number, string, string] };
  assert.throws(() => parseOrderRequest({ ...ORDER_BODY, items: [{ id: 'freebie', qty: 1 }] }, free, { shipping: 0, promo2plus1: false }), ValidationError);
});

test('order: control characters removed, newlines in notes kept, length limits', () => {
  const p = parseOrderRequest({ ...ORDER_BODY, name: 'Anna\u0000 Smith\r\n', notes: 'line 1\nline 2\u0007', email: 'anna@example.com' }, CATALOG, CONFIG);
  assert.equal(p.fields.customerName, 'Anna  Smith');
  assert.equal(p.fields.notes, 'line 1\nline 2');
  assert.equal(parseOrderRequest({ ...ORDER_BODY, notes: 'x'.repeat(2000) }, CATALOG, CONFIG).fields.notes?.length, 500);
  assert.equal(parseOrderRequest({ ...ORDER_BODY, notes: '   ' }, CATALOG, CONFIG).fields.notes, null);
});

test('order: more than in stock or a product outside the catalog → InsufficientStockError', () => {
  assert.throws(() => parseOrderRequest({ ...ORDER_BODY, items: [{ id: 'shell', qty: 2 }] }, CATALOG, CONFIG), InsufficientStockError);
  assert.throws(() => parseOrderRequest({ ...ORDER_BODY, items: [{ id: 'missing', qty: 1 }] }, CATALOG, CONFIG), InsufficientStockError);
});

test('order: colour and scent - one item per product, quantities per variant', () => {
  const p = parseOrderRequest(
    { ...ORDER_BODY, items: [{ id: 'rose', qty: 1, variant: pinkBrownie }, { id: 'shell', qty: 1 }, { id: 'rose', qty: 1, variant: whiteNone }] },
    CATALOG,
    WITH_OPTIONS,
  );
  assert.deepEqual(p.items, [
    { productId: 'rose', name: 'Rose', unitPrice: 4000, quantity: 2, variants: [{ ...pinkBrownie, qty: 1 }, { ...whiteNone, qty: 1 }] },
    { productId: 'shell', name: 'Shell', unitPrice: 3000, quantity: 1 },
  ]);
  assert.equal(p.fields.itemsTotal, 11000);
});

test('order: colour and scent only from the lists and only for products with a choice', () => {
  const fields = (items: unknown) => {
    try {
      parseOrderRequest({ ...ORDER_BODY, items }, CATALOG, WITH_OPTIONS);
    } catch (e) {
      if (e instanceof ValidationError) return e.fields;
      throw e;
    }
    return [];
  };
  for (const items of [
    [{ id: 'rose', qty: 1 }], // a product with a choice needs a variant
    [{ id: 'shell', qty: 1, variant: pinkBrownie }], // no choice for this product
    [{ id: 'rose', qty: 1, variant: { color: 'Green', scent: 'Brownie' } }],
    [{ id: 'rose', qty: 1, variant: { color: 'Pink', scent: '' } }],
    [{ id: 'rose', qty: 1, variant: pinkBrownie }, { id: 'rose', qty: 1, variant: pinkBrownie }], // the same line twice
  ]) {
    assert.deepEqual(fields(items), ['items'], JSON.stringify(items));
  }
  assert.deepEqual(invalidFields({ ...ORDER_BODY, items: [{ id: 'rose', qty: 1, variant: pinkBrownie }] }), ['items'], 'no lists in the settings = no choice');
});

test('order: a product with its own colour list accepts only those colours', () => {
  const own = { ...WITH_OPTIONS, options: { ...OPTIONS, productColors: { rose: ['Heather', 'Cream'] } } };
  const p = parseOrderRequest({ ...ORDER_BODY, items: [{ id: 'rose', qty: 1, variant: { color: 'Heather', scent: 'None' } }] }, CATALOG, own);
  assert.deepEqual(p.items[0].variants, [{ color: 'Heather', scent: 'None', qty: 1 }]);
  assert.throws(() => parseOrderRequest({ ...ORDER_BODY, items: [{ id: 'rose', qty: 1, variant: pinkBrownie }] }, CATALOG, own), ValidationError, 'shop-wide colour not offered for this candle');
});

test('order: variants of one product share its stock', () => {
  const items = [{ id: 'rose', qty: 2, variant: pinkBrownie }, { id: 'rose', qty: 1, variant: whiteNone }];
  assert.throws(() => parseOrderRequest({ ...ORDER_BODY, items }, CATALOG, WITH_OPTIONS), InsufficientStockError);
});

test('order limits: at most 10 candles in total and per product across its variants', () => {
  assert.equal(withinOrderLimits([{ id: 'a', qty: 6 }, { id: 'b', qty: 4 }]), true);
  assert.equal(withinOrderLimits([{ id: 'a', qty: 6 }, { id: 'b', qty: 5 }]), false);
  assert.equal(withinOrderLimits([{ id: 'a', qty: 6 }, { id: 'a', qty: 5 }]), false);
});

test('emails: colour and scent listed under the product, for the customer and the shop', () => {
  const order = { number: 'BN-TEST22', customerName: 'Anna Smith', discount: 0, deliveryPointId: 'KRA01M', deliveryCost: 999, total: 8999, gift: false, notes: null } as unknown as Order;
  const items = [{ productId: 'rose', name: 'Rose', unitPrice: 4000, quantity: 2, variants: [{ ...pinkBrownie, qty: 1 }, { ...whiteNone, qty: 1 }] }];
  const lines = [fill(emails.variant, { qty: 1, ...pinkBrownie }), fill(emails.variant, { qty: 1, ...whiteNone })];
  const customer = customerConfirmation(order, items, 'https://shop.test').text;
  const shop = shopNotification(order, items, { shipment: { kind: 'disabled' }, paidLate: false, customerEmailSent: true, adminUrl: 'https://shop.test/a' }).text;
  for (const text of [customer, shop]) for (const line of lines) assert.ok(text.includes(line), line);
  assert.ok(customer.includes(variants.unique), 'the customer is told that colour and scent always differ a little');
});

test('beeswax candles: no "every candle differs" note when the order has only beeswax ones', () => {
  const o = { ...NO_VARIANTS, natural: ['budda-wax'] };
  assert.equal(needsUniqueNote(o, ['budda-wax']), false);
  assert.equal(needsUniqueNote(o, ['budda-wax', 'rose']), true);
  assert.equal(needsUniqueNote(NO_VARIANTS, ['budda-wax']), true, 'no list (older config) - the note stays');
  const order = { number: 'BN-WAX222', customerName: 'Anna', discount: 0, deliveryPointId: 'KRA01M', deliveryCost: 999, itemsTotal: 4000, total: 4999, gift: false, notes: null } as unknown as Order;
  const items = [{ productId: 'budda-wax', name: 'Budda', unitPrice: 4000, quantity: 1 }];
  const mail = customerConfirmation(order, items, 'https://shop.test', { uniqueNote: false });
  assert.ok(!mail.text.includes(variants.unique) && !mail.html.includes('aromatyzowana'));
  assert.ok(customerConfirmation(order, items, 'https://shop.test').text.includes(variants.unique));
});

test('emails: HTML confirmation - logo from the shop, variants, customer input escaped', () => {
  const order = { number: 'BN-TEST22', customerName: '<script>Anna</script> Smith', discount: 0, deliveryPointId: 'KRA01M', deliveryCost: 999, itemsTotal: 8000, total: 8999, gift: true, notes: 'a <img src=x onerror=alert(1)>\nb' } as unknown as Order;
  const items = [{ productId: 'rose', name: 'Rose', unitPrice: 4000, quantity: 2, variants: [{ ...pinkBrownie, qty: 1 }, { ...whiteNone, qty: 1 }] }];
  const { html } = customerConfirmation(order, items, 'https://shop.test');
  assert.ok(html.includes('src="https://shop.test/email/logo.png"'));
  assert.ok(html.includes('kolor: Pink · zapach: Brownie') && html.includes('kolor: White · zapach: None'));
  assert.ok(!html.includes('<script>') && !html.includes('<img src=x'), 'no markup from the customer');
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;<br>b'));
  assert.ok(html.includes(variants.unique.split(' - ')[0]));
});

test('domain: order number BN- + 6 characters without ambiguous ones', () => {
  assert.match(orderNumber(new Uint8Array([0, 1, 2, 3, 4, 255])), /^BN-[2-9A-HJKMNP-Z]{6}$/);
});

test('domain: reservation, public status and late payment', () => {
  const now = 1_800_000_000_000;
  const fresh = { status: OrderStatus.PAYMENT_PENDING, createdAt: now - 1000 };
  const old = { status: OrderStatus.PAYMENT_PENDING, createdAt: now - RESERVATION_MS - 1 };
  assert.equal(holdsStock(fresh, now), true);
  assert.equal(holdsStock(old, now), false);
  assert.equal(holdsStock({ status: OrderStatus.PAID, createdAt: 0 }, now), true, 'paid always holds stock');
  assert.equal(holdsStock({ status: OrderStatus.CANCELED, createdAt: now }, now), false);
  assert.deepEqual([publicStatus(fresh, now), publicStatus(old, now), publicStatus({ status: OrderStatus.FAILED, createdAt: now }, now)], ['pending', 'expired', 'expired']);
  assert.equal(isPaidLate(fresh, now), false);
  assert.equal(isPaidLate(old, now), true);
  assert.equal(isPaidLate({ status: OrderStatus.CANCELED, createdAt: now }, now), true, 'canceled by a retry');
});

test('domain: problems only for paid orders', () => {
  const base = { status: OrderStatus.PAID, shipmentId: null, emailSentAt: 1, shopNotifiedAt: null } as unknown as Order;
  const auto = { automaticShipments: true };
  assert.deepEqual(orderProblems(base, auto), ['missing_shipment', 'shop_not_notified']);
  assert.deepEqual(orderProblems({ ...base, status: OrderStatus.PAYMENT_PENDING }, auto), []);
  assert.deepEqual(orderProblems(base, { automaticShipments: false }), ['shop_not_notified'], 'manual shipping: no shipment ID is normal');
});

test('catalog: subtracts taken units, sold-out products disappear', () => {
  const out = applyReserved(CATALOG, new Map([['rose', 1], ['shell', 1]]));
  assert.deepEqual(Object.keys(out), ['rose']);
  assert.equal(out.rose[2], 1);
  assert.deepEqual(Object.keys(applyReserved(CATALOG, new Map([['rose', 5]]))), ['shell'], 'stock lowered in the panel below units sold');
});
