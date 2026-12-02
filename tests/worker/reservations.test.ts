/**
 * Rezerwacje nieopłaconych zamówień (F3): jeden warunek „trzyma sztuki” (hold_until), krótsze rezerwacje pod presją,
 * limit sztuk na klienta (IPv4 / IPv6 /64), Turnstile wymagany na produkcji z kontrolą action i hostname,
 * panel „kto blokuje sklep”. Zachowanie dla zwykłego klienta (ponowna próba z `previous`) bez zmian.
 */
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../../worker/index.ts';
import { holdsStock, isPaidLate, MAX_PENDING_UNITS_PER_CLIENT, OrderStatus, PRESSURE_HOLD_MS, RESERVATION_MS } from '../../worker/domain/order.ts';
import type { Env } from '../../worker/config/env.ts';
import { adminAuth, assets, captureConsole, HOTPAY_ENV, hotpayFetch, ORDER_BODY, routeFetch, testEnv } from './helpers.ts';

const ORIGIN = 'https://sklep.test';
const ctx = { waitUntil: () => {} };
type TestEnv = ReturnType<typeof testEnv>;
const call = (env: TestEnv, path: string, init: RequestInit = {}) => worker.fetch(new Request(`${ORIGIN}${path}`, init), env, ctx);
const post = (env: TestEnv, body: unknown, ip: string) =>
  call(env, '/api/orders', { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip } });
const stockOf = async (env: TestEnv, id: string) => ((await (await call(env, '/catalog.json')).json()) as Record<string, [string, number, number]>)[id]?.[2] ?? 0;
const one = <T>(env: TestEnv, sql: string, ...p: Array<string | number>) => env.DB.raw.prepare(sql).get(...p) as T;

/** Katalog z dużym stanem - testy limitów klienta nie trafiają na brak sztuk. */
const BIG = { roza: ['Róża', 4000, 50, '/sklep/roza/', ''], muszla: ['Muszla', 3000, 50, '/sklep/muszla/', ''] } as const;

/** Nieopłacona rezerwacja wstawiona wprost (inny klient, dowolny koniec rezerwacji). */
function seedHold(env: TestEnv, o: { product?: string; qty: number; holdUntil: number; hash?: string; status?: string }) {
  const id = crypto.randomUUID();
  env.DB.raw
    .prepare(`INSERT INTO orders (id, number, status, correlation_id, created_at, client_hash, customer_name, email, phone, delivery_point_id,
      items_total, discount, delivery_cost, total, hold_until) VALUES (?, ?, ?, 'seed', ?, ?, 'X', 'x@example.pl', '+48600100200', 'KRA01M', 0, 0, 0, 0, ?)`)
    .run(id, `BN-S${id.slice(0, 5).toUpperCase()}`, o.status ?? OrderStatus.PAYMENT_PENDING, o.holdUntil - RESERVATION_MS, o.hash ?? `seed-${id}`, o.holdUntil);
  env.DB.raw.prepare(`INSERT INTO order_items VALUES (?, ?, 'X', 100, ?)`).run(id, o.product ?? 'roza', o.qty);
  return id;
}

/** Zamówienie na `qty` sztuk rozłożone na produkty (max 10 na produkt). */
const units = (qty: number) => [{ id: 'roza', qty: Math.min(qty, 10) }, ...(qty > 10 ? [{ id: 'muszla', qty: qty - 10 }] : [])];

let con: ReturnType<typeof captureConsole>;
const realFetch = globalThis.fetch;
beforeEach(() => (con = captureConsole()));
afterEach(() => {
  con.restore();
  globalThis.fetch = realFetch;
});

test('R1: rezerwacja po hold_until nie trzyma sztuk - bez crona; status dla klienta „expired”', async () => {
  const env = testEnv();
  const id = seedHold(env, { qty: 2, holdUntil: Date.now() - 1000 });
  assert.equal(await stockOf(env, 'roza'), 2, 'katalog: sztuki wolne');
  assert.equal((await (await call(env, `/api/orders/${id}`)).json()).status, 'expired');
  seedHold(env, { qty: 1, holdUntil: Date.now() + 60_000 });
  assert.equal(await stockOf(env, 'roza'), 1, 'aktywna rezerwacja dalej trzyma');
});

test('R2: pod presją (≥ 50% pozostałych sztuk w nieopłaconych) nowe zamówienie dostaje krótszą rezerwację', async () => {
  const env = testEnv({ ASSETS: assets({ roza: ['Róża', 4000, 10, '/sklep/roza/', ''] }) });
  seedHold(env, { qty: 4, holdUntil: Date.now() + RESERVATION_MS });
  const calm = await (await post(env, ORDER_BODY, '203.0.113.1')).json();
  const a = one<{ d: number }>(env, 'SELECT hold_until - created_at AS d FROM orders WHERE id = ?', calm.orderId).d;
  assert.equal(a, RESERVATION_MS, '4/10 - zwykła rezerwacja');

  seedHold(env, { qty: 1, holdUntil: Date.now() + RESERVATION_MS }); // 4 + 1 + 1 = 6 z 10
  const busy = await (await post(env, { ...ORDER_BODY, email: 'b@example.pl' }, '203.0.113.2')).json();
  const b = one<{ d: number }>(env, 'SELECT hold_until - created_at AS d FROM orders WHERE id = ?', busy.orderId).d;
  assert.equal(b, PRESSURE_HOLD_MS, '6/10 - krótsza rezerwacja');
  assert.ok(con.logs.some((l) => l.message === 'Hold pressure: short reservations'), 'alarm w logach');
});

test('R2b: presja liczona od pozostałych sztuk (stan − sprzedane), nie od całego stanu', async () => {
  const env = testEnv({ ASSETS: assets({ roza: ['Róża', 4000, 10, '/sklep/roza/', ''] }) });
  env.DB.raw.prepare(`INSERT INTO product_sales VALUES ('roza', 8)`).run(); // zostały 2
  seedHold(env, { qty: 1, holdUntil: Date.now() + RESERVATION_MS }); // 1/2 = 50%
  const r = await (await post(env, ORDER_BODY, '203.0.113.3')).json();
  assert.equal(one<{ d: number }>(env, 'SELECT hold_until - created_at AS d FROM orders WHERE id = ?', r.orderId).d, PRESSURE_HOLD_MS);
});

test('R3: limit sztuk na klienta - IPv6 liczone per /64, IPv4 per adres, zmapowane IPv4 bez sklejania', async () => {
  const env = testEnv({ ASSETS: assets(BIG as never) });
  const order = (qty: number, ip: string, email: string) => post(env, { ...ORDER_BODY, email, items: units(qty) }, ip);
  assert.equal(MAX_PENDING_UNITS_PER_CLIENT, 20);
  assert.equal((await order(15, '2001:db8:1:2::1', 'a@example.pl')).status, 201);
  const blocked = await order(6, '2001:DB8:1:2:0:0:0:ffff', 'b@example.pl');
  assert.deepEqual([blocked.status, (await blocked.json()).error], [429, 'pending_limit'], 'ta sama /64, inny zapis adresu');
  assert.equal((await order(5, '2001:db8:1:2::77', 'c@example.pl')).status, 201, '15 + 5 = 20 mieści się');
  assert.equal((await order(6, '2001:db8:1:3::1', 'd@example.pl')).status, 201, 'inna /64');
  assert.equal((await order(20, '203.0.113.40', 'e@example.pl')).status, 201);
  assert.equal((await order(1, '203.0.113.40', 'f@example.pl')).status, 429);
  assert.equal((await order(1, '203.0.113.41', 'g@example.pl')).status, 201, 'inny IPv4');
  assert.equal((await order(1, '::ffff:203.0.113.42', 'h@example.pl')).status, 201);
  assert.equal((await order(1, '::ffff:203.0.113.43', 'i@example.pl')).status, 201, 'zmapowane IPv4 nie dzielą jednego limitu');
});

test('R3b: ponowna próba klienta z `previous` nie zużywa limitu sztuk (zachowanie bez zmian)', async () => {
  const env = testEnv({ ASSETS: assets(BIG as never) });
  const first = await (await post(env, { ...ORDER_BODY, items: units(18) }, '203.0.113.50')).json();
  const retry = await post(env, { ...ORDER_BODY, items: units(18), previous: first.orderId }, '203.0.113.50');
  assert.equal(retry.status, 201, '18 + 18 > 20, ale poprzednie zwalniane w tym samym batchu');
  assert.equal(one<{ s: string }>(env, 'SELECT status AS s FROM orders WHERE id = ?', first.orderId).s, OrderStatus.CANCELED);
});

test('R3c: wygasła rezerwacja klienta nie liczy się do jego limitów', async () => {
  const env = testEnv({ ASSETS: assets(BIG as never) });
  await post(env, { ...ORDER_BODY, items: units(20) }, '203.0.113.51');
  env.DB.raw.prepare('UPDATE orders SET hold_until = ?').run(Date.now() - 1);
  assert.equal((await post(env, { ...ORDER_BODY, email: 'z@example.pl', items: units(20) }, '203.0.113.51')).status, 201);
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

test('R4: produkcja bez TURNSTILE_SECRET nie przyjmuje zamówień (503), w sandboxie tylko ostrzeżenie', async () => {
  globalThis.fetch = prodFetch([[200, { success: true }]]);
  const res = await post(testEnv(PROD), ORDER_BODY, '203.0.113.60');
  assert.deepEqual([res.status, (await res.json()).error], [503, 'unavailable']);
  assert.equal((await post(testEnv(), ORDER_BODY, '203.0.113.61')).status, 201);
});

test('R5: na produkcji token Turnstile musi być dla akcji „order” i z adresu sklepu', async () => {
  const env = testEnv({ ...PROD, TURNSTILE_SECRET: 's' });
  const cases: Array<[string, unknown, number]> = [
    ['poprawny', { success: true, action: 'order', hostname: 'sklep.test' }, 201],
    ['inna akcja', { success: true, action: 'login', hostname: 'sklep.test' }, 400],
    ['brak akcji', { success: true, hostname: 'sklep.test' }, 400],
    ['obca strona', { success: true, action: 'order', hostname: 'evil.example' }, 400],
    ['odrzucony', { success: false, 'error-codes': ['timeout-or-duplicate'] }, 400],
  ];
  let n = 70;
  for (const [name, verdict, status] of cases) {
    globalThis.fetch = prodFetch([[200, verdict]]);
    const res = await post(env, { ...ORDER_BODY, email: `t${n}@example.pl`, captcha: 'tok' }, `203.0.113.${n++}`);
    assert.equal(res.status, status, name);
    if (status === 400) assert.equal((await res.json()).error, 'captcha', name);
  }
});

test('R6: chwilowa awaria siteverify - jedna ponowna próba z tym samym idempotency_key', async () => {
  const env = testEnv({ ...PROD, TURNSTILE_SECRET: 's' });
  const calls: Array<{ url: string; body?: string }> = [];
  globalThis.fetch = prodFetch([[200, { success: false, 'error-codes': ['internal-error'] }], [200, { success: true, action: 'order', hostname: 'sklep.test' }]], calls);
  assert.equal((await post(env, { ...ORDER_BODY, captcha: 'tok' }, '203.0.113.80')).status, 201);
  assert.equal(calls.length, 2);
  const keys = calls.map((c) => JSON.parse(c.body!).idempotency_key);
  assert.ok(keys[0] && keys[0] === keys[1]);

  const down: typeof calls = [];
  globalThis.fetch = prodFetch([[500, {}]], down);
  assert.equal((await post(env, { ...ORDER_BODY, email: 'd@example.pl', captcha: 'tok' }, '203.0.113.81')).status, 201, 'awaria Turnstile nie blokuje sprzedaży');
  assert.equal(down.length, 2);
  assert.ok(con.logs.some((l) => l.message === 'Captcha verification unavailable - allowing request'));
});

// ── Panel: kto blokuje sklep ───────────────────────────────────

test('R7: panel pokazuje presję i klientów trzymających sztuki; zwolnienie po skrócie klienta oddaje stan', async () => {
  const env = testEnv({ ASSETS: assets(BIG as never) });
  for (const email of ['a@example.pl', 'b@example.pl']) await post(env, { ...ORDER_BODY, email, items: units(10) }, '203.0.113.90');
  await post(env, { ...ORDER_BODY, email: 'c@example.pl', items: units(1) }, '203.0.113.91');
  const holds = await (await call(env, '/api/admin/holds', { headers: adminAuth })).json();
  assert.equal(holds.heldUnits, 21);
  assert.equal(holds.remainingUnits, 100);
  assert.deepEqual(holds.topClients.map((c: { orders: number; units: number }) => [c.orders, c.units]), [[2, 20], [1, 1]]);
  const hash = holds.topClients[0].clientHash;

  assert.equal((await call(env, '/api/admin/holds/release?client=zly', { method: 'POST', headers: adminAuth })).status, 400);
  assert.equal((await call(env, `/api/admin/holds/release?client=${hash}`, { method: 'POST' })).status, 401, 'tylko dla admina');
  const r = await (await call(env, `/api/admin/holds/release?client=${hash}`, { method: 'POST', headers: adminAuth })).json();
  assert.equal(r.released, 2);
  assert.equal(await stockOf(env, 'roza'), 49, 'zostaje tylko rezerwacja drugiego klienta');
});

// ── Reguła w domenie ───────────────────────────────────────────

test('R8: holdsStock / isPaidLate liczą od hold_until; stare wiersze bez niego - 45 min od utworzenia', () => {
  const now = 1_800_000_000_000;
  const short = { status: OrderStatus.PAYMENT_PENDING, createdAt: now - 11 * 60_000, holdUntil: now - 60_000 };
  assert.equal(holdsStock(short, now), false);
  assert.equal(isPaidLate(short, now), true, 'wpłata po krótkiej rezerwacji = PAID_AFTER_EXPIRY');
  assert.equal(holdsStock({ ...short, holdUntil: now + 1 }, now), true);
  assert.equal(holdsStock({ status: OrderStatus.PAYMENT_PENDING, createdAt: now - RESERVATION_MS + 1, holdUntil: null }, now), true);
  assert.equal(holdsStock({ status: OrderStatus.PAYMENT_PENDING, createdAt: now - RESERVATION_MS, holdUntil: null }, now), false);
});
