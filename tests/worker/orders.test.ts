import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseOrderRequest } from '../../worker/services/OrderFactory.ts';
import { InsufficientStockError, ValidationError } from '../../worker/errors/AppError.ts';
import { applyReserved } from '../../worker/services/StockService.ts';
import { holdsStock, isPaidLate, orderNumber, orderProblems, OrderStatus, publicStatus, RESERVATION_MS, type Order } from '../../worker/domain/order.ts';
import { CATALOG, CONFIG, ORDER_BODY } from './helpers.ts';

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
