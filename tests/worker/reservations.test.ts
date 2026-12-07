/**
 * Reservations of unpaid orders (F3): a single "holds stock" condition (hold_until), shorter reservations under pressure,
 * unit limit per client (IPv4 / IPv6 /64), Turnstile required in production with action and hostname checks,
 * "who is blocking the shop" panel. Behaviour for a regular customer (retry with `previous`) unchanged.
 */
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../../worker/index.ts';
import { holdsStock, isPaidLate, MAX_PENDING_UNITS_PER_CLIENT, OrderStatus, PRESSURE_HOLD_MS, RESERVATION_MS } from '../../worker/domain/order.ts';
import type { Env } from '../../worker/config/env.ts';
import { adminAuth, assets, captureConsole, HOTPAY_ENV, hotpayFetch, ORDER_BODY, routeFetch, testEnv } from './helpers.ts';

const ORIGIN = 'https://shop.test';
const ctx = { waitUntil: () => {} };
type TestEnv = ReturnType<typeof testEnv>;
const call = (env: TestEnv, path: string, init: RequestInit = {}) => worker.fetch(new Request(`${ORIGIN}${path}`, init), env, ctx);
const post = (env: TestEnv, body: unknown, ip: string) =>
  call(env, '/api/orders', { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip } });
const stockOf = async (env: TestEnv, id: string) => ((await (await call(env, '/catalog.json')).json()) as Record<string, [string, number, number]>)[id]?.[2] ?? 0;
const one = <T>(env: TestEnv, sql: string, ...p: Array<string | number>) => env.DB.raw.prepare(sql).get(...p) as T;

/** Catalog with a large stock - client limit tests do not run out of units. */
const BIG = { rose: ['Rose', 4000, 50, '/shop/rose/', ''], shell: ['Shell', 3000, 50, '/shop/shell/', ''] } as const;

/** Unpaid reservation inserted directly (another client, arbitrary reservation end). */
function seedHold(env: TestEnv, o: { product?: string; qty: number; holdUntil: number; hash?: string; status?: string }) {
  const id = crypto.randomUUID();
  env.DB.raw
    .prepare(`INSERT INTO orders (id, number, status, correlation_id, created_at, client_hash, customer_name, email, phone, delivery_point_id,
      items_total, discount, delivery_cost, total, hold_until) VALUES (?, ?, ?, 'seed', ?, ?, 'X', 'x@example.com', '+48600100200', 'KRA01M', 0, 0, 0, 0, ?)`)
    .run(id, `BN-S${id.slice(0, 5).toUpperCase()}`, o.status ?? OrderStatus.PAYMENT_PENDING, o.holdUntil - RESERVATION_MS, o.hash ?? `seed-${id}`, o.holdUntil);
  env.DB.raw.prepare(`INSERT INTO order_items (order_id, product_id, name, unit_price, quantity) VALUES (?, ?, 'X', 100, ?)`).run(id, o.product ?? 'rose', o.qty);
  return id;
}

/** Order for `qty` units spread across products (max 10 per product). */
const units = (qty: number) => [{ id: 'rose', qty: Math.min(qty, 10) }, ...(qty > 10 ? [{ id: 'shell', qty: qty - 10 }] : [])];

let con: ReturnType<typeof captureConsole>;
const realFetch = globalThis.fetch;
beforeEach(() => (con = captureConsole()));
afterEach(() => {
  con.restore();
  globalThis.fetch = realFetch;
});

test('R1: a reservation past hold_until does not hold stock - without the cron; customer status "expired"', async () => {
  const env = testEnv();
  const id = seedHold(env, { qty: 2, holdUntil: Date.now() - 1000 });
  assert.equal(await stockOf(env, 'rose'), 2, 'catalog: units free');
  assert.equal((await (await call(env, `/api/orders/${id}`)).json()).status, 'expired');
  seedHold(env, { qty: 1, holdUntil: Date.now() + 60_000 });
  assert.equal(await stockOf(env, 'rose'), 1, 'an active reservation still holds');
});

test('R2: under pressure (≥ 50% of remaining units in unpaid orders) a new order gets a shorter reservation', async () => {
  const env = testEnv({ ASSETS: assets({ rose: ['Rose', 4000, 10, '/shop/rose/', ''] }) });
  seedHold(env, { qty: 4, holdUntil: Date.now() + RESERVATION_MS });
  const calm = await (await post(env, ORDER_BODY, '203.0.113.1')).json();
  const a = one<{ d: number }>(env, 'SELECT hold_until - created_at AS d FROM orders WHERE id = ?', calm.orderId).d;
  assert.equal(a, RESERVATION_MS, '4/10 - regular reservation');

  seedHold(env, { qty: 1, holdUntil: Date.now() + RESERVATION_MS }); // 4 + 1 + 1 = 6 of 10
  const busy = await (await post(env, { ...ORDER_BODY, email: 'b@example.com' }, '203.0.113.2')).json();
  const b = one<{ d: number }>(env, 'SELECT hold_until - created_at AS d FROM orders WHERE id = ?', busy.orderId).d;
  assert.equal(b, PRESSURE_HOLD_MS, '6/10 - shorter reservation');
  assert.ok(con.logs.some((l) => l.message === 'Hold pressure: short reservations'), 'alert in the logs');
});

test('R2b: pressure computed from remaining units (stock − sold), not from the total stock', async () => {
  const env = testEnv({ ASSETS: assets({ rose: ['Rose', 4000, 10, '/shop/rose/', ''] }) });
  env.DB.raw.prepare(`INSERT INTO product_sales VALUES ('rose', 8)`).run(); // 2 left
  seedHold(env, { qty: 1, holdUntil: Date.now() + RESERVATION_MS }); // 1/2 = 50%
  const r = await (await post(env, ORDER_BODY, '203.0.113.3')).json();
  assert.equal(one<{ d: number }>(env, 'SELECT hold_until - created_at AS d FROM orders WHERE id = ?', r.orderId).d, PRESSURE_HOLD_MS);
});

test('R3: unit limit per client - IPv6 counted per /64, IPv4 per address, mapped IPv4 not merged', async () => {
  const env = testEnv({ ASSETS: assets(BIG as never) });
  const order = (qty: number, ip: string, email: string) => post(env, { ...ORDER_BODY, email, items: units(qty) }, ip);
  assert.equal(MAX_PENDING_UNITS_PER_CLIENT, 10);
  assert.equal((await order(7, '2001:db8:1:2::1', 'a@example.com')).status, 201);
  const blocked = await order(4, '2001:DB8:1:2:0:0:0:ffff', 'b@example.com');
  assert.deepEqual([blocked.status, (await blocked.json()).error], [429, 'pending_limit'], 'same /64, different address notation');
  assert.equal((await order(3, '2001:db8:1:2::77', 'c@example.com')).status, 201, '7 + 3 = 10 fits');
  assert.equal((await order(4, '2001:db8:1:3::1', 'd@example.com')).status, 201, 'another /64');
  assert.equal((await order(10, '203.0.113.40', 'e@example.com')).status, 201);
  assert.equal((await order(1, '203.0.113.40', 'f@example.com')).status, 429);
  assert.equal((await order(1, '203.0.113.41', 'g@example.com')).status, 201, 'another IPv4');
  assert.equal((await order(1, '::ffff:203.0.113.42', 'h@example.com')).status, 201);
  assert.equal((await order(1, '::ffff:203.0.113.43', 'i@example.com')).status, 201, 'mapped IPv4 addresses do not share one limit');
});

test('R3b: a client retry with `previous` does not use up the unit limit (behaviour unchanged)', async () => {
  const env = testEnv({ ASSETS: assets(BIG as never) });
  const first = await (await post(env, { ...ORDER_BODY, items: units(9) }, '203.0.113.50')).json();
  const retry = await post(env, { ...ORDER_BODY, items: units(9), previous: first.orderId }, '203.0.113.50');
  assert.equal(retry.status, 201, '9 + 9 > 10, but the previous one is released in the same batch');
  assert.equal(one<{ s: string }>(env, 'SELECT status AS s FROM orders WHERE id = ?', first.orderId).s, OrderStatus.CANCELED);
});

test('R3c: an expired client reservation does not count towards their limits', async () => {
  const env = testEnv({ ASSETS: assets(BIG as never) });
  await post(env, { ...ORDER_BODY, items: units(10) }, '203.0.113.51');
  env.DB.raw.prepare('UPDATE orders SET hold_until = ?').run(Date.now() - 1);
  assert.equal((await post(env, { ...ORDER_BODY, email: 'z@example.com', items: units(10) }, '203.0.113.51')).status, 201);
});

// ── Turnstile ──────────────────────────────────────────────────

const PROD = { SANDBOX: undefined, ...HOTPAY_ENV } as Partial<Env>;
const prodFetch = (siteverify: Array<[number, unknown]>, calls: Array<{ url: string; body?: string }> = []) => {
  const hp = hotpayFetch({}, routeFetch([['/points/', 200, {}]]));
  let i = 0;
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (!url.includes('siteverify')) return hp(input, init);
    calls.push({ url, body: String(init?.body) });
    const [status, body] = siteverify[Math.min(i++, siteverify.length - 1)];
    return new Response(JSON.stringify(body), { status });
  }) as typeof fetch;
};

test('R4: production without TURNSTILE_SECRET does not accept orders (503), in the sandbox only a warning', async () => {
  globalThis.fetch = prodFetch([[200, { success: true }]]);
  const res = await post(testEnv(PROD), ORDER_BODY, '203.0.113.60');
  assert.deepEqual([res.status, (await res.json()).error], [503, 'unavailable']);
  assert.equal((await post(testEnv(), ORDER_BODY, '203.0.113.61')).status, 201);
});

test('R5: in production the Turnstile token must be for the "order" action and from the shop host', async () => {
  const env = testEnv({ ...PROD, TURNSTILE_SECRET: 's' });
  const cases: Array<[string, unknown, number]> = [
    ['valid', { success: true, action: 'order', hostname: 'shop.test' }, 201],
    ['other action', { success: true, action: 'login', hostname: 'shop.test' }, 400],
    ['no action', { success: true, hostname: 'shop.test' }, 400],
    ['foreign site', { success: true, action: 'order', hostname: 'evil.example' }, 400],
    ['rejected', { success: false, 'error-codes': ['timeout-or-duplicate'] }, 400],
  ];
  let n = 70;
  for (const [name, verdict, status] of cases) {
    globalThis.fetch = prodFetch([[200, verdict]]);
    const res = await post(env, { ...ORDER_BODY, email: `t${n}@example.com`, captcha: 'tok' }, `203.0.113.${n++}`);
    assert.equal(res.status, status, name);
    if (status === 400) assert.equal((await res.json()).error, 'captcha', name);
  }
});

test('R6: transient siteverify failure - one retry with the same idempotency_key', async () => {
  const env = testEnv({ ...PROD, TURNSTILE_SECRET: 's' });
  const calls: Array<{ url: string; body?: string }> = [];
  globalThis.fetch = prodFetch([[200, { success: false, 'error-codes': ['internal-error'] }], [200, { success: true, action: 'order', hostname: 'shop.test' }]], calls);
  assert.equal((await post(env, { ...ORDER_BODY, captcha: 'tok' }, '203.0.113.80')).status, 201);
  assert.equal(calls.length, 2);
  const keys = calls.map((c) => JSON.parse(c.body!).idempotency_key);
  assert.ok(keys[0] && keys[0] === keys[1]);

  const down: typeof calls = [];
  globalThis.fetch = prodFetch([[500, {}]], down);
  assert.equal((await post(env, { ...ORDER_BODY, email: 'd@example.com', captcha: 'tok' }, '203.0.113.81')).status, 201, 'Turnstile outage does not block sales');
  assert.equal(down.length, 2);
  assert.ok(con.logs.some((l) => l.message === 'Captcha verification unavailable - allowing request'));
});

// ── Panel: who is blocking the shop ────────────────────────────

test('R7: the panel shows pressure and clients holding units; releasing by client hash returns the stock', async () => {
  const env = testEnv({ ASSETS: assets(BIG as never) });
  for (const email of ['a@example.com', 'b@example.com']) await post(env, { ...ORDER_BODY, email, items: units(5) }, '203.0.113.90');
  await post(env, { ...ORDER_BODY, email: 'c@example.com', items: units(1) }, '203.0.113.91');
  const holds = await (await call(env, '/api/admin/holds', { headers: adminAuth })).json();
  assert.equal(holds.heldUnits, 11);
  assert.equal(holds.remainingUnits, 100);
  assert.deepEqual(holds.topClients.map((c: { orders: number; units: number }) => [c.orders, c.units]), [[2, 10], [1, 1]]);
  const hash = holds.topClients[0].clientHash;

  assert.equal((await call(env, '/api/admin/holds/release?client=bad', { method: 'POST', headers: adminAuth })).status, 400);
  assert.equal((await call(env, `/api/admin/holds/release?client=${hash}`, { method: 'POST' })).status, 401, 'admin only');
  const r = await (await call(env, `/api/admin/holds/release?client=${hash}`, { method: 'POST', headers: adminAuth })).json();
  assert.equal(r.released, 2);
  assert.equal(await stockOf(env, 'rose'), 49, 'only the other client\'s reservation remains');
});

// ── Domain rule ────────────────────────────────────────────────

test('R8: holdsStock / isPaidLate count from hold_until; old rows without it - 45 min from creation', () => {
  const now = 1_800_000_000_000;
  const short = { status: OrderStatus.PAYMENT_PENDING, createdAt: now - 11 * 60_000, holdUntil: now - 60_000 };
  assert.equal(holdsStock(short, now), false);
  assert.equal(isPaidLate(short, now), true, 'payment after a short reservation = PAID_AFTER_EXPIRY');
  assert.equal(holdsStock({ ...short, holdUntil: now + 1 }, now), true);
  assert.equal(holdsStock({ status: OrderStatus.PAYMENT_PENDING, createdAt: now - RESERVATION_MS + 1, holdUntil: null }, now), true);
  assert.equal(holdsStock({ status: OrderStatus.PAYMENT_PENDING, createdAt: now - RESERVATION_MS, holdUntil: null }, now), false);
});
