/**
 * Payment notifications (F1, follow-up): forged ones store nothing; repeated signed ones = one row with a counter;
 * ERROR reprocessed with a limit; row limit per order; old history purged except for paid orders.
 */
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../../worker/index.ts';
import { OrderEvent } from '../../worker/domain/events.ts';
import { isPurgeSlot, purgeOldHistory } from '../../worker/jobs/PurgeHistoryJob.ts';
import { createServices } from '../../worker/services/init.ts';
import { WEBHOOK_MAX_RETRIES } from '../../worker/services/PaymentService.ts';
import { ADMIN_HISTORY_LIMIT, MAX_WEBHOOK_ROWS_PER_ORDER } from '../../worker/storage/OrderStorage.ts';
import { createLogger } from '../../worker/utils/logger.ts';
import { adminAuth, captureConsole, createD1, HOTPAY_ENV, hotpayFetch, hotpayNotification, MIGRATIONS, ORDER_BODY, testEnv } from './helpers.ts';

const ORIGIN = 'https://shop.test';
const ctx = { waitUntil: () => {} };
type TestEnv = ReturnType<typeof testEnv>;
const call = (env: TestEnv, path: string, init: RequestInit = {}) => worker.fetch(new Request(`${ORIGIN}${path}`, init), env, ctx);
const webhook = (env: TestEnv, body: FormData | string) =>
  call(env, '/api/payments/webhook', typeof body === 'string' ? { method: 'POST', body, headers: { 'Content-Type': 'application/json' } } : { method: 'POST', body });
const n = (env: TestEnv, sql: string, ...p: Array<string | number>) => (env.DB.raw.prepare(sql).get(...p) as { n: number }).n;
const DAY = 86_400_000;

async function placeOrder(env: TestEnv, ip = '203.0.113.10') {
  globalThis.fetch = hotpayFetch();
  const res = await call(env, '/api/orders', { method: 'POST', body: JSON.stringify(ORDER_BODY), headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip } });
  const { orderId, number } = await res.json();
  const total = n(env, 'SELECT total AS n FROM orders WHERE id = ?', orderId);
  return { orderId, number, amount: (total / 100).toFixed(2) };
}

let con: ReturnType<typeof captureConsole>;
const realFetch = globalThis.fetch;
beforeEach(() => (con = captureConsole()));
afterEach(() => {
  con.restore();
  globalThis.fetch = realFetch;
});

test('W1: forged notifications about a known order change nothing in D1', async () => {
  const env = testEnv(HOTPAY_ENV);
  const { orderId, amount } = await placeOrder(env);
  const before = n(env, 'SELECT total_changes() AS n');
  const forged = [
    JSON.stringify({ ID_ZAMOWIENIA: orderId, junk: 'x'.repeat(7000) }),
    await hotpayNotification({ KWOTA: amount, ID_PLATNOSCI: 'HP-1', ID_ZAMOWIENIA: orderId, STATUS: 'SUCCESS' }, { hash: 'bad' }),
    await hotpayNotification({ KWOTA: amount, ID_PLATNOSCI: 'HP-1', ID_ZAMOWIENIA: orderId, STATUS: 'SUCCESS' }, { secret: 'foreign-service' }),
  ];
  for (let i = 0; i < 10; i++) for (const body of forged) assert.equal((await webhook(env, body)).status, 400);
  assert.equal(n(env, 'SELECT total_changes() AS n'), before, 'zero writes to any table');
});

test('W2: the same signed notification 50× → one row with a counter, one payment, no event log entries', async () => {
  const env = testEnv(HOTPAY_ENV);
  const { orderId, amount } = await placeOrder(env);
  const fields = { KWOTA: amount, ID_PLATNOSCI: 'HP-1', ID_ZAMOWIENIA: orderId, STATUS: 'SUCCESS' };
  for (let i = 0; i < 50; i++) assert.equal((await webhook(env, await hotpayNotification(fields))).status, 200);
  assert.equal(n(env, 'SELECT COUNT(*) AS n FROM webhook_events WHERE order_id = ?', orderId), 1);
  assert.equal(n(env, 'SELECT repeat_count AS n FROM webhook_events WHERE order_id = ?', orderId), 50);
  assert.equal(n(env, 'SELECT COUNT(*) AS n FROM order_events WHERE order_id = ? AND type = ?', orderId, OrderEvent.WEBHOOK_DUPLICATE), 0);
  assert.equal(n(env, 'SELECT COUNT(*) AS n FROM order_events WHERE order_id = ? AND type = ?', orderId, OrderEvent.ORDER_PAID), 1);
  assert.equal(n(env, "SELECT sold AS n FROM product_sales WHERE product_id = 'rose'"), 1);
});

test('W3: ERROR reprocessed at most every 60 s and at most a few times; then 200 and an alert in the logs', async () => {
  const env = testEnv(HOTPAY_ENV);
  const { orderId } = await placeOrder(env);
  const wrong = await hotpayNotification({ KWOTA: '1.00', ID_PLATNOSCI: 'HP-2', ID_ZAMOWIENIA: orderId, STATUS: 'SUCCESS' }); // wrong amount → ERROR
  const mismatches = () => n(env, 'SELECT COUNT(*) AS n FROM order_events WHERE order_id = ? AND type = ?', orderId, OrderEvent.PAYMENT_AMOUNT_MISMATCH);

  assert.equal((await webhook(env, wrong)).status, 400);
  assert.equal(mismatches(), 1);
  const soon = await webhook(env, wrong);
  assert.deepEqual([soon.status, (await soon.json()).error], [503, 'retry_later'], 'before 60 s have passed - no reprocessing');
  assert.equal(mismatches(), 1);

  env.DB.raw.prepare('UPDATE webhook_events SET last_received_at = last_received_at - 120000').run();
  assert.equal((await webhook(env, wrong)).status, 400, 'after 60 s - reprocessed');
  assert.equal(mismatches(), 2);
  assert.equal(n(env, 'SELECT COUNT(*) AS n FROM webhook_events WHERE order_id = ?', orderId), 1, 'still one row');

  env.DB.raw.prepare('UPDATE webhook_events SET repeat_count = ?, last_received_at = 0').run(WEBHOOK_MAX_RETRIES);
  assert.equal((await webhook(env, wrong)).status, 200, 'retry limit - the provider stops retrying');
  assert.equal(mismatches(), 2, 'no further event log entries');
  assert.ok(con.logs.some((l) => l.message === 'Webhook keeps failing - stopped reprocessing'));
});

test('W3b: a successful retry after ERROR changes the stored notification outcome to ACCEPTED', async () => {
  const env = testEnv(HOTPAY_ENV);
  const { orderId, amount } = await placeOrder(env);
  const good = await hotpayNotification({ KWOTA: amount, ID_PLATNOSCI: 'HP-3', ID_ZAMOWIENIA: orderId, STATUS: 'SUCCESS' });
  // State after a transient failure on first delivery: a row with this key and outcome ERROR from 2 min ago.
  env.DB.raw
    .prepare(`INSERT INTO webhook_events (received_at, provider, order_id, payment_reference, signature_valid, outcome, correlation_id, raw_payload, dedupe_key, last_received_at)
      VALUES (?, 'hotpay', ?, 'HP-3', 1, 'ERROR', 'c', '{}', ?, ?)`)
    .run(Date.now() - 120_000, orderId, `hotpay:${good.get('HASH')}`, Date.now() - 120_000);
  assert.equal((await webhook(env, good)).status, 200);
  assert.equal(n(env, "SELECT COUNT(*) AS n FROM orders WHERE id = ? AND status = 'PAID'", orderId), 1);
  const row = env.DB.raw.prepare('SELECT outcome, repeat_count AS r FROM webhook_events WHERE order_id = ?').get(orderId) as { outcome: string; r: number };
  assert.deepEqual([row.outcome, row.r], ['ACCEPTED', 2]);
});

test('W4: limit of distinct notifications per order; a payment over the limit still pays the order', async () => {
  const env = testEnv(HOTPAY_ENV);
  const { orderId, amount } = await placeOrder(env);
  for (let i = 0; i < MAX_WEBHOOK_ROWS_PER_ORDER + 5; i++) {
    const pending = await hotpayNotification({ KWOTA: amount, ID_PLATNOSCI: `HP-P${i}`, ID_ZAMOWIENIA: orderId, STATUS: 'PENDING' });
    assert.equal((await webhook(env, pending)).status, 200);
  }
  assert.equal(n(env, 'SELECT COUNT(*) AS n FROM webhook_events WHERE order_id = ?', orderId), MAX_WEBHOOK_ROWS_PER_ORDER);
  assert.equal((await webhook(env, await hotpayNotification({ KWOTA: amount, ID_PLATNOSCI: 'HP-OK', ID_ZAMOWIENIA: orderId, STATUS: 'SUCCESS' }))).status, 200);
  assert.equal(n(env, "SELECT COUNT(*) AS n FROM orders WHERE id = ? AND status = 'PAID'", orderId), 1, 'payment processed despite the storage limit');
  assert.equal(n(env, "SELECT sold AS n FROM product_sales WHERE product_id = 'rose'"), 1);
  assert.ok(con.logs.some((l) => l.message === 'Webhook not stored: per-order limit reached'));
});

test('W5: migration 0005 removes rejected notifications from before the fix, accepted ones stay', () => {
  const db = createD1(MIGRATIONS.slice(0, 4));
  db.raw.exec(`INSERT INTO webhook_events (received_at, provider, order_id, signature_valid, outcome, raw_payload) VALUES
    (1, 'hotpay', 'o1', 0, 'REJECTED', 'junk'), (2, 'hotpay', 'o1', 1, 'ACCEPTED', '{}');
    INSERT INTO order_events (order_id, created_at, level, type) VALUES ('o1', 1, 'warn', 'webhook_rejected'), ('o1', 2, 'info', 'order_paid');`);
  db.raw.exec(readFileSync(new URL('../../migrations/0005_webhook_dedupe.sql', import.meta.url), 'utf8'));
  assert.deepEqual(db.raw.prepare('SELECT outcome FROM webhook_events').all().map((r) => (r as { outcome: string }).outcome), ['ACCEPTED']);
  assert.deepEqual(db.raw.prepare('SELECT type FROM order_events').all().map((r) => (r as { type: string }).type), ['order_paid']);
});

test('W6: retention purges old history of released orders in batches, keeps paid and recent ones', async () => {
  const env = testEnv(HOTPAY_ENV);
  const old = Date.now() - 200 * DAY;
  const recent = Date.now() - 10 * DAY;
  const order = (id: string, status: string) =>
    env.DB.raw
      .prepare(`INSERT INTO orders (id, number, status, correlation_id, created_at, customer_name, email, phone, delivery_point_id, items_total, discount, delivery_cost, total, hold_until)
        VALUES (?, ?, ?, 'c', ?, 'X', 'x@example.com', '+48600100200', 'KRA01M', 0, 0, 0, 0, 0)`)
      .run(id, `BN-${id}`, status, old);
  order('EXP1', 'EXPIRED');
  order('PAID1', 'PAID');
  const ev = env.DB.raw.prepare(`INSERT INTO order_events (order_id, created_at, level, type) VALUES (?, ?, 'info', 'x')`);
  const wh = env.DB.raw.prepare(`INSERT INTO webhook_events (received_at, provider, order_id, signature_valid, outcome, raw_payload) VALUES (?, 'hotpay', ?, 1, 'IGNORED', '{}')`);
  for (let i = 0; i < 600; i++) ev.run('EXP1', old);
  ev.run('EXP1', recent);
  ev.run('PAID1', old);
  wh.run(old, 'EXP1');
  wh.run(recent, 'EXP1');
  wh.run(old, 'PAID1');

  const removed = await purgeOldHistory(createServices(env, createLogger('purge', 'job')));
  assert.deepEqual(removed, { webhooks: 1, events: 600 });
  assert.equal(n(env, "SELECT COUNT(*) AS n FROM order_events WHERE order_id = 'EXP1'"), 1, 'recent entry stays');
  assert.equal(n(env, "SELECT COUNT(*) AS n FROM order_events WHERE order_id = 'PAID1'"), 1, 'history of the paid order stays');
  assert.equal(n(env, "SELECT COUNT(*) AS n FROM webhook_events WHERE order_id = 'PAID1'"), 1, 'proof of payment stays');
  assert.equal(n(env, 'SELECT COUNT(*) AS n FROM orders'), 2, 'orders untouched');
});

test('W6b: retention once a day - only the 03:00-03:09 UTC cron run', () => {
  assert.equal(isPurgeSlot(Date.UTC(2026, 11, 1, 3, 0)), true);
  assert.equal(isPurgeSlot(Date.UTC(2026, 11, 1, 3, 9, 59)), true);
  assert.equal(isPurgeSlot(Date.UTC(2026, 11, 1, 3, 10)), false);
  assert.equal(isPurgeSlot(Date.UTC(2026, 11, 1, 14, 0)), false);
});

test('W7: the panel shows the newest event log entries (limited) and flags that older ones were omitted', async () => {
  const env = testEnv(HOTPAY_ENV);
  const { orderId, number } = await placeOrder(env);
  const ev = env.DB.raw.prepare(`INSERT INTO order_events (order_id, created_at, level, type) VALUES (?, ?, 'info', ?)`);
  for (let i = 0; i < ADMIN_HISTORY_LIMIT + 50; i++) ev.run(orderId, Date.now(), `seed_${i}`);
  const detail = await (await call(env, `/api/admin/orders/${number}`, { headers: adminAuth })).json();
  assert.equal(detail.events.length, ADMIN_HISTORY_LIMIT);
  assert.equal(detail.eventsTruncated, true);
  assert.equal(detail.events.at(-1).type, `seed_${ADMIN_HISTORY_LIMIT + 49}`, 'newest last (chronological order)');
  assert.equal(detail.webhooksTruncated, false);
});
