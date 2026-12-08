import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DuplicateOrderNumberError, OrderStorage } from '../../worker/storage/OrderStorage.ts';
import { InsufficientStockError } from '../../worker/errors/AppError.ts';
import { OrderStatus, RESERVATION_MS, type NewOrder, type OrderItem } from '../../worker/domain/order.ts';
import { createD1 } from './helpers.ts';

const NOW = 1_800_000_000_000;
let seq = 0;
const newOrder = (createdAt = NOW, number?: string): NewOrder => {
  seq++;
  return {
    id: `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`,
    number: number ?? `BN-T${seq}`,
    correlationId: 'c',
    createdAt,
    clientHash: null,
    customerName: 'Anna Smith',
    email: 'a@b.pl',
    phone: '600100200',
    deliveryPointId: 'KRA01M',
    gift: false,
    notes: null,
    itemsTotal: 3000,
    discount: 0,
    promoCode: null,
    deliveryCost: 0,
    total: 3000,
    holdUntil: createdAt + RESERVATION_MS,
  };
};
const ITEM: OrderItem = { productId: 'shell', name: 'Shell', unitPrice: 3000, quantity: 1 };
const sold = (db: ReturnType<typeof createD1>, id = 'shell') => (db.raw.prepare('SELECT sold FROM product_sales WHERE product_id = ?').get(id) as { sold: number } | undefined)?.sold;

test('reservation: two people cannot buy the last unit, a failed batch writes nothing', async () => {
  const s = new OrderStorage(createD1());
  const a = newOrder();
  const b = newOrder();
  await s.insertWithReservation(a, [ITEM], { shell: 1 }, NOW);
  await assert.rejects(s.insertWithReservation(b, [ITEM], { shell: 1 }, NOW), InsufficientStockError);
  assert.equal(await s.getById(b.id), null, 'order B rolled back together with its item');
  assert.equal((await s.reservedCounts(NOW)).get('shell'), 1);
});

test('reservation: one unavailable item rolls back the whole order', async () => {
  const s = new OrderStorage(createD1());
  const rose: OrderItem = { productId: 'rose', name: 'Rose', unitPrice: 4000, quantity: 1 };
  await assert.rejects(s.insertWithReservation(newOrder(), [rose, { ...ITEM, quantity: 2 }], { rose: 5, shell: 1 }, NOW), InsufficientStockError);
  assert.equal((await s.reservedCounts(NOW)).size, 0);
});

test('reservation: unpaid after the reservation time releases the unit, paid always holds', async () => {
  const s = new OrderStorage(createD1());
  const old = newOrder(NOW - RESERVATION_MS - 1);
  await s.insertWithReservation(old, [ITEM], { shell: 1 }, old.createdAt);
  assert.equal((await s.reservedCounts(NOW)).get('shell'), undefined, 'an expired reservation does not count');

  const fresh = newOrder();
  await s.insertWithReservation(fresh, [ITEM], { shell: 1 }, NOW);
  assert.ok(await s.markPaid(fresh.id, 'HP-1', NOW));
  assert.equal((await s.reservedCounts(NOW + 10 * RESERVATION_MS)).get('shell'), 1, 'paid does not expire');
});

test('sales: counter incremented once - a repeated payment does not double the units', async () => {
  const db = createD1();
  const s = new OrderStorage(db);
  const o = newOrder();
  await s.insertWithReservation(o, [{ ...ITEM, quantity: 2 }], { shell: 5 }, NOW);
  assert.equal(await s.markPaid(o.id, 'HP-1', NOW), true);
  assert.equal(await s.markPaid(o.id, 'HP-1', NOW), false);
  assert.equal(sold(db), 2);
  assert.equal((await s.reservedCounts(NOW)).get('shell'), 2, 'paid counted from the counter, not twice from the reservation');

  const next = newOrder();
  await s.insertWithReservation(next, [{ ...ITEM, quantity: 3 }], { shell: 5 }, NOW);
  await assert.rejects(s.insertWithReservation(newOrder(), [ITEM], { shell: 5 }, NOW), InsufficientStockError, '2 sold + 3 reserved = 5');
});

test('sales: paying an order after expiry also counts the sale', async () => {
  const db = createD1();
  const s = new OrderStorage(db);
  const o = newOrder();
  await s.insertWithReservation(o, [ITEM], { shell: 1 }, NOW);
  await s.markReleased(o.id, OrderStatus.EXPIRED);
  assert.ok(await s.markPaid(o.id, 'late', NOW));
  assert.equal(sold(db), 1);
});

test('reservation: a retry from the same browser releases the previous order', async () => {
  const s = new OrderStorage(createD1());
  const first = newOrder();
  await s.insertWithReservation(first, [ITEM], { shell: 1 }, NOW);
  const r = await s.insertWithReservation(newOrder(), [ITEM], { shell: 1 }, NOW, first.id);
  assert.equal(r.canceledPrevious, true);
  assert.equal((await s.getById(first.id))?.status, OrderStatus.CANCELED);
});

test('reservation: a paid order cannot be canceled or expired', async () => {
  const s = new OrderStorage(createD1());
  const o = newOrder();
  await s.insertWithReservation(o, [ITEM], { shell: 1 }, NOW);
  await s.markPaid(o.id, 'x', NOW);
  assert.equal(await s.markReleased(o.id, OrderStatus.EXPIRED), false);
  await assert.rejects(s.insertWithReservation(newOrder(), [ITEM], { shell: 1 }, NOW, o.id), InsufficientStockError);
  assert.equal((await s.getById(o.id))?.status, OrderStatus.PAID);
});

test('order number: collision → DuplicateOrderNumberError (the service draws a new one)', async () => {
  const s = new OrderStorage(createD1());
  await s.insertWithReservation(newOrder(NOW, 'BN-SAME'), [ITEM], { shell: 5 }, NOW);
  await assert.rejects(s.insertWithReservation(newOrder(NOW, 'BN-SAME'), [ITEM], { shell: 5 }, NOW), DuplicateOrderNumberError);
});

test('lease: a second worker does not get the order, an expired lease can be taken over', async () => {
  const s = new OrderStorage(createD1());
  const o = newOrder();
  await s.insertWithReservation(o, [ITEM], { shell: 1 }, NOW);
  assert.equal(await s.acquireLease(o.id, NOW, NOW + 1000), false, 'unpaid - no fulfillment');
  await s.markPaid(o.id, 'x', NOW);
  assert.equal(await s.acquireLease(o.id, NOW, NOW + 1000), true);
  assert.equal(await s.acquireLease(o.id, NOW + 500, NOW + 1500), false);
  assert.equal(await s.acquireLease(o.id, NOW + 1001, NOW + 2000), true, 'after a crash the lease expires');
});

test('migration 0002: existing sales go into the counter', async () => {
  const db = createD1(['0001_orders.sql']);
  const s = new OrderStorage(db);
  db.raw.exec(`INSERT INTO orders (id, number, status, correlation_id, created_at, customer_name, email, phone, delivery_point_id, items_total, discount, delivery_cost, total)
    VALUES ('o1', 'BN-1', 'PAID', 'c', 1, 'A B', 'a@b.pl', '600100200', 'KRA01M', 1, 0, 0, 1),
           ('o2', 'BN-2', 'EXPIRED', 'c', 1, 'A B', 'a@b.pl', '600100200', 'KRA01M', 1, 0, 0, 1);
    INSERT INTO order_items (order_id, product_id, name, unit_price, quantity) VALUES ('o1', 'shell', 'Shell', 1, 2), ('o2', 'shell', 'Shell', 1, 7);`);
  db.raw.exec((await import('node:fs')).readFileSync(new URL('../../migrations/0002_sales_and_lease.sql', import.meta.url), 'utf8'));
  assert.equal(sold(db), 2);
  assert.equal(await s.markPaid('o1', 'x', NOW), false, 'already paid');
  assert.equal(sold(db), 2, 'no double counting after the migration');
});
