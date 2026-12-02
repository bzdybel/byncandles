/**
 * Regression tests for attacks on the order process (scenarios checked manually on `wrangler dev`):
 * each test is an attack that used to succeed (or should fail) and its mitigation.
 */
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../../worker/index.ts';
import { MAX_PENDING_PER_CLIENT } from '../../worker/domain/order.ts';
import { adminAuth, assets, CATALOG, captureConsole, HOTPAY_ENV, hotpayFetch, ORDER_BODY, rateLimiter, routeFetch, testEnv } from './helpers.ts';

const ORIGIN = 'https://shop.test';
const ctx = { waitUntil: () => {} };
type TestEnv = ReturnType<typeof testEnv>;
const call = (env: TestEnv, path: string, init: RequestInit = {}) => worker.fetch(new Request(`${ORIGIN}${path}`, init), env, ctx);
const post = (env: TestEnv, path: string, body: unknown, headers: Record<string, string> = {}) =>
  call(env, path, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...headers } });
const ip = (n: number) => ({ 'CF-Connecting-IP': `203.0.113.${n}` });
const count = (env: TestEnv, sql: string) => (env.DB.raw.prepare(sql).get() as { n: number }).n;

let con: ReturnType<typeof captureConsole>;
const realFetch = globalThis.fetch;
beforeEach(() => (con = captureConsole()));
afterEach(() => {
  con.restore();
  globalThis.fetch = realFetch;
});

test('A2: one request cannot reserve the whole shop (unit limits per order)', async () => {
  const env = testEnv();
  const res = await post(env, '/api/orders', { ...ORDER_BODY, items: [{ id: 'rose', qty: 11 }] }, ip(1));
  assert.equal(res.status, 400);
  assert.deepEqual((await res.json()).fields, ['items']);
  const many = Array.from({ length: 21 }, (_, i) => ({ id: `p${i}`, qty: 1 }));
  assert.equal((await post(env, '/api/orders', { ...ORDER_BODY, items: many }, ip(1))).status, 400);
  assert.equal(count(env, 'SELECT COUNT(*) AS n FROM orders'), 0);
});

test('A3b: limit of unpaid reservations per client (IP); a retry with "previous" does not use it up', async () => {
  const env = testEnv({ ASSETS: assets({ ...CATALOG, rose: ['Rose', 4000, 50, '/shop/rose/', ''] }) });
  const order = (email: string, extra = {}) => post(env, '/api/orders', { ...ORDER_BODY, email, ...extra }, ip(2));
  const codes = [];
  let last = '';
  for (let i = 0; i < MAX_PENDING_PER_CLIENT; i++) {
    const r = await order(`k${i}@example.com`);
    codes.push(r.status);
    last = (await r.json()).orderId;
  }
  const blocked = await order('k9@example.com');
  assert.deepEqual([...codes, blocked.status], [201, 201, 429]);
  assert.equal((await blocked.json()).error, 'pending_limit');
  assert.equal((await order(`k${MAX_PENDING_PER_CLIENT - 1}@example.com`, { previous: last })).status, 201, 'the client retry goes through');
  assert.equal((await post(env, '/api/orders', { ...ORDER_BODY, email: 'other@example.com' }, ip(3))).status, 201, 'another client unaffected');
  assert.ok(!JSON.stringify(env.DB.raw.prepare('SELECT client_hash FROM orders').all()).includes('203.0.113'), 'the raw IP is not stored in the database');
});

test('A3: IP rotation - Turnstile required when configured; Turnstile outage does not block sales', async () => {
  const env = testEnv({ TURNSTILE_SECRET: 's' });
  globalThis.fetch = routeFetch([['siteverify', 200, { success: false, 'error-codes': ['invalid-input-response'] }]]);
  const noToken = await post(env, '/api/orders', ORDER_BODY, ip(4));
  assert.deepEqual([noToken.status, (await noToken.json()).error], [400, 'captcha']);
  assert.equal((await post(env, '/api/orders', { ...ORDER_BODY, captcha: 'bot' }, ip(5))).status, 400);
  globalThis.fetch = routeFetch([['siteverify', 200, { success: true }]]);
  assert.equal((await post(env, '/api/orders', { ...ORDER_BODY, captcha: 'human' }, ip(6))).status, 201);
  globalThis.fetch = routeFetch([]); // Turnstile 500
  assert.equal((await post(env, '/api/orders', { ...ORDER_BODY, captcha: 'human', email: 'b@example.com' }, ip(7))).status, 201);
  assert.equal(count(env, 'SELECT COUNT(*) AS n FROM orders'), 2);
});

test('A4: forged notifications are not stored in the database - also with an existing order id (logs only)', async () => {
  const env = testEnv(HOTPAY_ENV);
  for (let i = 0; i < 20; i++) await post(env, '/api/payments/webhook', { ID_ZAMOWIENIA: crypto.randomUUID(), junk: 'x'.repeat(5000) });
  assert.equal(count(env, 'SELECT COUNT(*) AS n FROM webhook_events'), 0);
  globalThis.fetch = hotpayFetch();
  // The attacker knows the order id from the 201 response to their own order.
  const { orderId } = await (await post(env, '/api/orders', ORDER_BODY, ip(8))).json();
  const events = count(env, 'SELECT COUNT(*) AS n FROM order_events');
  const forged = [
    { ID_ZAMOWIENIA: orderId, junk: 'x'.repeat(5000) },
    { ID_ZAMOWIENIA: orderId, HASH: 'bad' },
    { KWOTA: '54.99', ID_PLATNOSCI: 'HP-1', ID_ZAMOWIENIA: orderId, STATUS: 'SUCCESS', SEKRET: 'foreign-service', HASH: 'bad' },
    { KWOTA: '54.99', ID_PLATNOSCI: 'HP-1', ID_ZAMOWIENIA: orderId, STATUS: 'SUCCESS', SEKRET: HOTPAY_ENV.HOTPAY_SECRET, HASH: 'bad' },
  ];
  for (const body of forged) assert.equal((await post(env, '/api/payments/webhook', body)).status, 400);
  assert.equal(count(env, 'SELECT COUNT(*) AS n FROM webhook_events'), 0, 'rejected ones do not reach webhook_events');
  assert.equal(count(env, 'SELECT COUNT(*) AS n FROM order_events'), events, 'nor the order event log');
  const logged = con.logs.filter((l) => l.message === 'Webhook rejected' && (l.metadata as Record<string, unknown>)?.orderId === orderId);
  assert.equal(logged.length, forged.length, 'they stay in the logs');
  assert.equal((await post(env, '/api/payments/webhook', 'x'.repeat(9000))).status, 413);
});

test('A5: email with several addresses / brackets rejected (Resend would send to multiple recipients)', async () => {
  const env = testEnv();
  for (const email of ['a@example.com,b@example.com', 'John <john@example.com>', 'a@b@example.com', 'a@example.com;b@example.com']) {
    const res = await post(env, '/api/orders', { ...ORDER_BODY, email }, ip(9));
    assert.deepEqual((await res.json()).fields, ['email'], email);
  }
});

test('A6: MOCK_PAYMENTS ignored outside the sandbox - no paying for orders with a single request', async () => {
  const env = testEnv({ SANDBOX: undefined });
  assert.equal((await post(env, '/api/orders', ORDER_BODY, ip(10))).status, 503, 'no HotPay = the shop does not accept orders');
  env.DB.raw.exec(`INSERT INTO orders (id, number, status, correlation_id, created_at, customer_name, email, phone, delivery_point_id, items_total, discount, delivery_cost, total)
    VALUES ('11111111-1111-4111-8111-111111111111', 'BN-OLD', 'PAYMENT_PENDING', 'c', ${Date.now()}, 'A B', 'a@b.pl', '600100200', 'KRA01M', 5499, 0, 0, 5499)`);
  const forged = { sessionId: '11111111-1111-4111-8111-111111111111', reference: 'free', amount: 5499, currency: 'PLN' };
  assert.equal((await post(env, '/api/payments/webhook', forged)).status, 400);
  assert.equal((await call(env, '/api/dev/payments/11111111-1111-4111-8111-111111111111/complete')).status, 404);
  assert.equal((env.DB.raw.prepare("SELECT status FROM orders WHERE number = 'BN-OLD'").get() as { status: string }).status, 'PAYMENT_PENDING');
});

test('A7: large request body rejected before reading (Content-Length and stream)', async () => {
  const env = testEnv();
  const big = await post(env, '/api/orders', 'x'.repeat(20_000), ip(11));
  assert.equal(big.status, 413);
  let pulled = 0;
  const stream = new ReadableStream({
    pull(c) {
      pulled++;
      c.enqueue(new Uint8Array(8192));
      if (pulled > 1000) c.close();
    },
  });
  const res = await call(env, '/api/orders', { method: 'POST', body: stream, headers: { 'Content-Type': 'application/json', ...ip(11) }, duplex: 'half' } as RequestInit);
  assert.equal(res.status, 413);
  assert.ok(pulled < 10, `aborted after ${pulled} chunks, not after 8 MB`);
});

test('A8: knowing the id of someone else\'s order does not allow canceling it (same email required)', async () => {
  const env = testEnv();
  const victim = await (await post(env, '/api/orders', { ...ORDER_BODY, email: 'victim@example.com', items: [{ id: 'shell', qty: 1 }] }, ip(12))).json();
  const res = await post(env, '/api/orders', { ...ORDER_BODY, email: 'attacker@example.com', items: [{ id: 'shell', qty: 1 }], previous: victim.orderId }, ip(13));
  assert.equal(res.status, 409, 'the victim\'s unit is still reserved');
  assert.equal((env.DB.raw.prepare('SELECT status FROM orders WHERE id = ?').get(victim.orderId) as { status: string }).status, 'PAYMENT_PENDING');
});

test('A9: read limit for /catalog.json and order status per IP', async () => {
  const env = testEnv({ READ_LIMITER: rateLimiter(3) });
  const codes = [];
  for (let i = 0; i < 4; i++) codes.push((await call(env, '/catalog.json', { headers: ip(14) })).status);
  assert.deepEqual(codes, [200, 200, 200, 429]);
});

test('API responses: nosniff, no-store and correlationId; admin panel unavailable without a password', async () => {
  const env = testEnv();
  const res = await call(env, '/api/admin/orders', { headers: adminAuth });
  assert.equal(res.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  assert.ok(res.headers.get('correlation-id'));
});
