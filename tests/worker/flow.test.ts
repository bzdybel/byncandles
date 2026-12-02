/**
 * Pełny przepływ przez worker/index.ts: zamówienie → płatność → przesyłka → e-maile → dziennik.
 * Adaptery noop (jak lokalnie) albo prawdziwe HotPay/ShipX z podmienionym fetch.
 */
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../../worker/index.ts';
import { reconcileOrders } from '../../worker/jobs/ReconcileOrdersJob.ts';
import { createServices } from '../../worker/services/init.ts';
import { createLogger } from '../../worker/utils/logger.ts';
import { OrderEvent } from '../../worker/domain/events.ts';
import { MAX_ATTEMPTS } from '../../worker/domain/order.ts';
import { adminAuth, captureConsole, HOTPAY_ENV, hotpayFetch, hotpayNotification, ORDER_BODY, rateLimiter, routeFetch, testEnv } from './helpers.ts';

const ORIGIN = 'https://sklep.test';
/** Zadania w tle (waitUntil) - `settle()` czeka na ich koniec, jak runtime Workers po odpowiedzi. */
let background: Promise<unknown>[] = [];
const ctx = { waitUntil: (task: Promise<unknown>) => void background.push(task) };
const settle = async () => {
  while (background.length) await Promise.all(background.splice(0));
};
type TestEnv = ReturnType<typeof testEnv>;

const call = (env: TestEnv, path: string, init: RequestInit = {}) => worker.fetch(new Request(`${ORIGIN}${path}`, init), env, ctx);
const post = (env: TestEnv, path: string, body: unknown, headers: Record<string, string> = {}) =>
  call(env, path, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...headers } });
const admin = async (env: TestEnv, key: string) => (await call(env, `/api/admin/orders/${key}`, { headers: adminAuth })).json();
const services = (env: TestEnv) => createServices(env, createLogger('job-test', 'job'), ORIGIN);
const types = (detail: { events: Array<{ type: string }> }) => detail.events.map((e) => e.type);

let con: ReturnType<typeof captureConsole>;
const realFetch = globalThis.fetch;
beforeEach(() => {
  con = captureConsole();
  background = [];
});
afterEach(() => {
  con.restore();
  globalThis.fetch = realFetch;
});

test('lokalnie (noop): zamówienie → płatność → opłacone, przesyłka, e-maile i pełny dziennik', async () => {
  const env = testEnv();
  const res = await post(env, '/api/orders', ORDER_BODY);
  assert.equal(res.status, 201);
  const correlationId = res.headers.get('correlation-id');
  const { orderId, number, redirect } = await res.json();
  assert.equal(redirect, `${ORIGIN}/api/dev/payments/${orderId}/complete`);

  assert.equal((await (await call(env, `/api/orders/${orderId}`)).json()).status, 'pending');
  const pay = await call(env, `/api/dev/payments/${orderId}/complete`);
  assert.equal(pay.status, 303);
  assert.equal(pay.headers.get('Location'), `${ORIGIN}/zamowienie/dziekuje/?id=${orderId}`);
  assert.equal((await (await call(env, `/api/orders/${orderId}`)).json()).status, 'paid');

  const detail = await admin(env, number);
  assert.equal(detail.order.status, 'PAID');
  assert.equal(detail.order.shipmentId, `mock-${number}`);
  assert.ok(detail.order.emailSentAt && detail.order.shopNotifiedAt);
  assert.deepEqual(detail.problems, []);
  assert.deepEqual(types(detail), [
    OrderEvent.ORDER_CREATED, OrderEvent.PAYMENT_REGISTERED, OrderEvent.WEBHOOK_RECEIVED, OrderEvent.PAYMENT_VERIFIED,
    OrderEvent.ORDER_PAID, OrderEvent.SHIPMENT_CREATED, OrderEvent.EMAIL_SENT, OrderEvent.SHOP_NOTIFIED,
  ]);
  assert.equal(detail.events[0].correlationId, correlationId, 'dziennik wskazuje żądanie w logach');
  assert.equal(detail.webhooks[0].outcome, 'ACCEPTED');
  assert.ok(con.logs.some((l) => l.correlationId === correlationId && (l.metadata as Record<string, unknown>)?.orderNumber === number));
  assert.ok(!JSON.stringify(con.logs).includes('anna@example.pl'), 'adres e-mail klienta nie trafia do logów');
});

test('katalog: sprzedane i zarezerwowane sztuki znikają z /katalog.json, ETag → 304', async () => {
  const env = testEnv();
  const { orderId } = await (await post(env, '/api/orders', { ...ORDER_BODY, items: [{ id: 'roza', qty: 1 }] })).json();
  await call(env, `/api/dev/payments/${orderId}/complete`);
  await post(env, '/api/orders', { ...ORDER_BODY, items: [{ id: 'muszla', qty: 1 }] });
  const res = await call(env, '/katalog.json');
  const catalog = await res.json();
  assert.equal(catalog.muszla, undefined, 'zarezerwowana');
  assert.equal(catalog.roza[2], 1, 'jedna sprzedana');
  const again = await call(env, '/katalog.json', { headers: { 'If-None-Match': res.headers.get('ETag')! } });
  assert.equal(again.status, 304);
});

test('błędy: walidacja 400 z polami, brak sztuk 409, zły Content-Type 415 - zawsze z correlationId', async () => {
  const env = testEnv();
  const bad = await post(env, '/api/orders', { ...ORDER_BODY, email: 'zly' });
  assert.equal(bad.status, 400);
  const badJson = await bad.json();
  assert.deepEqual(badJson.fields, ['email']);
  assert.equal(badJson.correlationId, bad.headers.get('correlation-id'));

  await post(env, '/api/orders', { ...ORDER_BODY, items: [{ id: 'muszla', qty: 1 }] });
  const sold = await post(env, '/api/orders', { ...ORDER_BODY, items: [{ id: 'muszla', qty: 1 }] });
  assert.equal(sold.status, 409);
  assert.equal((await sold.json()).error, 'stock');

  // Formularz z obcej strony (text/plain nie wymaga preflightu CORS) nie złoży zamówienia.
  const csrf = await call(env, '/api/orders', { method: 'POST', body: JSON.stringify(ORDER_BODY), headers: { 'Content-Type': 'text/plain' } });
  assert.equal(csrf.status, 415);
  assert.equal((await post(env, '/api/orders', '{nie json')).status, 400);
  assert.equal((await call(env, '/api/nie-ma')).status, 404);
});

test('limit żądań: seryjne zamówienia z jednego IP → 429', async () => {
  const env = testEnv({ RATE_LIMITER: rateLimiter(2) });
  const ip = { 'CF-Connecting-IP': '1.2.3.4' };
  const statuses = [];
  for (let i = 0; i < 3; i++) statuses.push((await post(env, '/api/orders', { ...ORDER_BODY, email: 'zly' }, ip)).status);
  assert.deepEqual(statuses, [400, 400, 429]);
  assert.equal((await post(env, '/api/orders', { ...ORDER_BODY, email: 'zly' }, { 'CF-Connecting-IP': '5.6.7.8' })).status, 400, 'inne IP bez limitu');
});

test('paczkomat: nieistniejący kod → 400 z powodem, zanim klient zapłaci; awaria API InPost nie blokuje', async () => {
  const env = testEnv({ MOCK_INPOST: undefined });
  globalThis.fetch = routeFetch([['/points/NIEMA1', 404, {}], ['/points/KRA01M', 200, { name: 'KRA01M' }]]);
  const res = await post(env, '/api/orders', { ...ORDER_BODY, locker: 'niema1' });
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json().then((j) => [j.fields, j.reasons]), [['locker'], { locker: 'not_found' }]);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM orders').get()?.n, 0, 'nic nie zarezerwowano');

  assert.equal((await post(env, '/api/orders', ORDER_BODY)).status, 201);
  globalThis.fetch = routeFetch([]); // API punktów zwraca 500
  assert.equal((await post(env, '/api/orders', { ...ORDER_BODY, items: [{ id: 'muszla', qty: 1 }] })).status, 201);
});

test('ponowna próba z tej samej przeglądarki zwalnia sztukę poprzedniego zamówienia', async () => {
  const env = testEnv();
  const body = { ...ORDER_BODY, items: [{ id: 'muszla', qty: 1 }] };
  const first = await (await post(env, '/api/orders', body)).json();
  const retry = await post(env, '/api/orders', { ...body, previous: first.orderId });
  assert.equal(retry.status, 201);
  const old = await admin(env, first.number);
  assert.equal(old.order.status, 'CANCELED');
  assert.equal(old.events.at(-1).type, OrderEvent.ORDER_CANCELED_BY_RETRY);
});

const HOTPAY_API = { ...HOTPAY_ENV, HOTPAY_API_KEY: 'klucz-api' };
const webhook = (env: TestEnv, form: FormData) => call(env, '/api/payments/webhook', { method: 'POST', body: form });

test('HotPay: brak konfiguracji → 503, zamówienia nie są przyjmowane bez płatności', async () => {
  const env = testEnv({ MOCK_PAYMENTS: undefined });
  const res = await post(env, '/api/orders', ORDER_BODY);
  assert.equal(res.status, 503);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM orders').get()?.n, 0);
});

test('HotPay: odmowa utworzenia płatności → 502, sztuki zwolnione, błąd w dzienniku', async () => {
  const env = testEnv(HOTPAY_ENV);
  globalThis.fetch = routeFetch([['platnosc.hotpay.pl', 200, { STATUS: false, WIADOMOSC: 'Usługa nieaktywna' }]]);
  const res = await post(env, '/api/orders', { ...ORDER_BODY, items: [{ id: 'muszla', qty: 1 }] });
  assert.equal(res.status, 502);
  const [{ number }] = env.DB.raw.prepare('SELECT number FROM orders').all() as Array<{ number: string }>;
  const detail = await admin(env, number);
  assert.equal(detail.order.status, 'FAILED');
  assert.equal(detail.events.at(-1).type, OrderEvent.PAYMENT_REGISTER_FAILED);
  assert.match(JSON.stringify(detail.events.at(-1).data), /Usługa nieaktywna/);
  assert.ok((await (await call(env, '/katalog.json')).json()).muszla, 'sztuka wraca do sprzedaży');
});

async function hotpayOrder(env: TestEnv) {
  globalThis.fetch = hotpayFetch();
  const res = await post(env, '/api/orders', ORDER_BODY);
  const { orderId, number, redirect } = await res.json();
  assert.equal(redirect, 'https://platnosc.hotpay.pl/platnosc/T');
  const paid = { KWOTA: '54.99', ID_PLATNOSCI: 'HP-555', ID_ZAMOWIENIA: orderId, STATUS: 'SUCCESS' }; // 40 zł + 14,99 zł dostawa
  return { orderId, number, paid };
}

test('HotPay: podrobione powiadomienie odrzucone (tylko w logach); prawdziwe opłaca (zapis bez sekretu); powtórka bez skutków', async () => {
  const env = testEnv(HOTPAY_ENV);
  const { orderId, number, paid } = await hotpayOrder(env);
  assert.equal((await webhook(env, await hotpayNotification(paid, { hash: 'zly' }))).status, 400);
  assert.equal((await webhook(env, await hotpayNotification(paid))).status, 200);
  assert.equal((await webhook(env, await hotpayNotification(paid))).status, 200);

  const detail = await admin(env, number);
  assert.equal(detail.order.status, 'PAID');
  assert.equal(detail.order.paymentReference, 'HP-555');
  assert.deepEqual(detail.webhooks.map((w: { outcome: string; repeatCount: number }) => [w.outcome, w.repeatCount]), [['ACCEPTED', 2]], 'powtórka = licznik, nie nowy wiersz');
  assert.ok(!types(detail).includes(OrderEvent.WEBHOOK_DUPLICATE), 'powtórka bez wpisu w dzienniku');
  assert.ok(!types(detail).includes(OrderEvent.WEBHOOK_REJECTED));
  assert.ok(con.logs.some((l) => l.message === 'Webhook rejected' && (l.metadata as Record<string, unknown>)?.orderId === orderId));
  assert.match(detail.webhooks[0].rawPayload, /"SEKRET":"\[ukryty\]"/);
  assert.ok(detail.webhooks.every((w: { rawPayload: string }) => !w.rawPayload.includes(HOTPAY_ENV.HOTPAY_SECRET)), 'sekret usługi nie ląduje w bazie');
  assert.equal(types(detail).filter((t) => t === OrderEvent.SHIPMENT_CREATED).length, 1, 'jedna przesyłka mimo powtórki');
});

test('HotPay: PENDING/FAILURE → 200 bez opłacenia; kwota niezgodna → nie opłacamy, HotPay ponowi', async () => {
  const env = testEnv(HOTPAY_ENV);
  const { number, paid } = await hotpayOrder(env);
  assert.equal((await webhook(env, await hotpayNotification({ ...paid, STATUS: 'PENDING' }))).status, 200);
  assert.equal((await webhook(env, await hotpayNotification({ ...paid, STATUS: 'FAILURE' }))).status, 200);
  assert.equal((await webhook(env, await hotpayNotification({ ...paid, KWOTA: '0.01' }))).status, 400);
  const detail = await admin(env, number);
  assert.equal(detail.order.status, 'PAYMENT_PENDING');
  assert.equal(types(detail).filter((t) => t === OrderEvent.WEBHOOK_NOT_PAID).length, 2);
  assert.ok(types(detail).includes(OrderEvent.PAYMENT_AMOUNT_MISMATCH));
  assert.deepEqual(detail.webhooks.map((w: { outcome: string }) => w.outcome), ['IGNORED', 'IGNORED', 'ERROR']);
});

test('HotPay: powiadomienie zginęło → cron pyta API HotPay i opłaca; nieopłacone po rezerwacji → EXPIRED', async () => {
  const env = testEnv(HOTPAY_API);
  const paid = await hotpayOrder(env);
  const unpaid = await (await post(env, '/api/orders', { ...ORDER_BODY, items: [{ id: 'muszla', qty: 1 }] })).json();
  env.DB.raw.prepare('UPDATE orders SET created_at = created_at - ?1, hold_until = hold_until - ?1').run(2 * 60 * 60_000); // 2 h temu
  globalThis.fetch = hotpayFetch({ [paid.orderId]: '54.99' });
  const stats = await reconcileOrders(services(env));
  assert.deepEqual([stats.paid, stats.expired, stats.failed], [1, 1, 0]);
  assert.equal((await admin(env, paid.number)).order.status, 'PAID');
  assert.equal((await admin(env, unpaid.number)).order.status, 'EXPIRED');
});

test('HotPay bez klucza API: cron wygasza nieopłacone, a spóźnione powiadomienie i tak opłaca (z ostrzeżeniem)', async () => {
  const env = testEnv(HOTPAY_ENV);
  const { number, paid } = await hotpayOrder(env);
  env.DB.raw.prepare('UPDATE orders SET created_at = created_at - ?1, hold_until = hold_until - ?1').run(2 * 60 * 60_000);
  assert.equal((await reconcileOrders(services(env))).expired, 1);
  assert.equal((await webhook(env, await hotpayNotification(paid))).status, 200);
  const detail = await admin(env, number);
  assert.equal(detail.order.status, 'PAID');
  assert.ok(types(detail).includes(OrderEvent.PAID_AFTER_EXPIRY), 'sklep sprawdzi, czy sztuka jest jeszcze na stanie');
});

test('HotPay: powiadomienie nie dociera → strona powrotu pyta API HotPay i pokazuje „opłacone”', async () => {
  const env = testEnv(HOTPAY_API);
  const { orderId, number } = await hotpayOrder(env);
  assert.equal((await (await call(env, `/api/orders/${orderId}`)).json()).status, 'pending', 'jeszcze nie zapłacone');

  globalThis.fetch = routeFetch([]); // HotPay niedostępny - strona działa, status z bazy, ostrzeżenie w logach
  const down = await call(env, `/api/orders/${orderId}`);
  assert.deepEqual([down.status, (await down.json()).status], [200, 'pending']);
  assert.ok(con.logs.some((l) => l.level === 'warn' && l.message === 'Payment check on return page failed'));

  globalThis.fetch = hotpayFetch({ [orderId]: '54.99' });
  assert.equal((await (await call(env, `/api/orders/${orderId}`)).json()).status, 'paid');
  assert.equal(background.length, 1, 'przesyłka i e-maile w tle - klient nie czeka na ShipX i Resend');

  await settle();
  const detail = await admin(env, number);
  assert.equal(detail.order.paymentReference, 'HP-555');
  const checked = detail.events.find((e: { type: string }) => e.type === OrderEvent.PAYMENT_CONFIRMED_BY_CHECK);
  assert.deepEqual([checked.level, checked.data.source], ['info', 'return_page']);
  assert.ok(!types(detail).includes(OrderEvent.PAYMENT_RECOVERED), '„recovered” tylko dla crona (anomalia)');
  assert.ok(types(detail).includes(OrderEvent.SHIPMENT_CREATED) && detail.order.emailSentAt, 'realizacja po odpowiedzi');
});

test('admin: „klient pisze, że zapłacił” → sprawdzenie płatności w HotPay na żądanie', async () => {
  const env = testEnv(HOTPAY_API);
  const { orderId, number } = await hotpayOrder(env);
  globalThis.fetch = hotpayFetch({ [orderId]: '54.99' });
  const res = await call(env, `/api/admin/orders/${number}/check-payment`, { method: 'POST', headers: adminAuth });
  assert.equal((await res.json()).order.status, 'PAID');
  assert.equal((await call(env, `/api/admin/orders/${number}/check-payment`, { method: 'POST', headers: adminAuth })).status, 409, 'już opłacone');
  assert.equal((await call(env, `/api/admin/orders/${number}/check-payment`, { method: 'POST' })).status, 401);
});

test('ShipX niedostępny: błąd w dzienniku, sklep czeka, cron kończy; po wyczerpaniu prób sklep dostaje ostrzeżenie', async () => {
  const env = testEnv({ MOCK_INPOST: undefined, SHIPX_TOKEN: 't', SHIPX_ORG_ID: '1' });
  globalThis.fetch = routeFetch([['/points/', 200, {}], ['/shipments', 503, { error: 'down' }]]);
  const { orderId, number } = await (await post(env, '/api/orders', ORDER_BODY)).json();
  await call(env, `/api/dev/payments/${orderId}/complete`);

  let detail = await admin(env, number);
  assert.equal(detail.order.shipmentId, null);
  assert.equal(detail.order.shopNotifiedAt, null, 'sklep czeka na rozstrzygnięcie przesyłki');
  assert.ok(detail.order.emailSentAt, 'klient dostaje potwierdzenie niezależnie od ShipX');
  assert.deepEqual(detail.problems, ['brak przesyłki', 'sklep niepowiadomiony']);

  for (let i = 1; i < MAX_ATTEMPTS; i++) await reconcileOrders(services(env));
  detail = await admin(env, number);
  assert.equal(detail.order.shipmentAttempts, MAX_ATTEMPTS);
  assert.ok(detail.order.shopNotifiedAt, 'po wyczerpaniu prób sklep dostaje powiadomienie z błędem');
  assert.equal((await reconcileOrders(services(env))).followedUp, 0, 'bez kolejnych prób');

  // Po naprawie (np. tokenu) - ręczne ponowienie z panelu.
  globalThis.fetch = routeFetch([['/shipments', 201, { id: 99, status: 'created' }]]);
  const retried = await (await call(env, `/api/admin/orders/${number}/retry`, { method: 'POST', headers: adminAuth })).json();
  assert.equal(retried.order.shipmentId, '99');
  assert.deepEqual(retried.problems, []);
});

test('realizacja: webhook i cron równolegle → jedna przesyłka (lease)', async () => {
  const env = testEnv({ MOCK_INPOST: undefined, SHIPX_TOKEN: 't', SHIPX_ORG_ID: '1' });
  const calls: string[] = [];
  globalThis.fetch = routeFetch([['/points/', 200, {}], ['/shipments', 503, {}]]);
  const { orderId, number } = await (await post(env, '/api/orders', ORDER_BODY)).json();
  await call(env, `/api/dev/payments/${orderId}/complete`); // 1. próba nieudana

  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  globalThis.fetch = (async (input: string) => {
    calls.push(String(input));
    await gate;
    return new Response(JSON.stringify({ id: 7, status: 'created' }), { status: 201 });
  }) as unknown as typeof fetch;
  const order = (await services(env).storage.getByNumber(number))!;
  const a = services(env).fulfillment.fulfill(order);
  const b = services(env).fulfillment.fulfill(order);
  release();
  const results = await Promise.all([a, b]);
  assert.equal(calls.filter((u) => u.includes('/shipments')).length, 1);
  assert.equal(results.filter((r) => r === null).length, 1, 'drugi wykonawca odpuszcza');
});

test('Resend chwilowo niedostępny: sklep czeka z powiadomieniem, aż e-mail klienta się rozstrzygnie', async () => {
  const env = testEnv({ MOCK_EMAIL: undefined, RESEND_API_KEY: 'k', MAIL_FROM: 'sklep <a@b.pl>' });
  globalThis.fetch = routeFetch([['api.resend.com', 500, { message: 'down' }]]);
  const { orderId, number } = await (await post(env, '/api/orders', ORDER_BODY)).json();
  await call(env, `/api/dev/payments/${orderId}/complete`);
  let detail = await admin(env, number);
  assert.equal(detail.order.emailAttempts, 1);
  assert.equal(detail.order.shopNotifiedAt, null);

  const sent: string[] = [];
  globalThis.fetch = (async (_: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)).text);
    return new Response(JSON.stringify({ id: `m${sent.length}` }), { status: 200 });
  }) as unknown as typeof fetch;
  await reconcileOrders(services(env));
  detail = await admin(env, number);
  assert.ok(detail.order.emailSentAt && detail.order.shopNotifiedAt);
  assert.equal(sent.length, 2);
  assert.doesNotMatch(sent[1], /klient nie dostał/, 'bez fałszywego alarmu');
});

test('admin: bez hasła lub ze złym 401, panel bez konfiguracji 503, lista z problemami', async () => {
  const env = testEnv();
  assert.equal((await call(env, '/api/admin/orders')).status, 401);
  assert.equal((await call(env, '/api/admin/orders', { headers: { Authorization: `Basic ${btoa('a:zle')}` } })).status, 401);
  assert.equal((await call(env, '/api/admin/orders', { headers: { Authorization: 'Basic !!!' } })).status, 401);
  const off = await call(testEnv({ ADMIN_PASSWORD: undefined }), '/api/admin/orders', { headers: adminAuth });
  assert.deepEqual([off.status, (await off.json()).error], [503, 'admin_disabled'], 'brak hasła = panel wyłączony');
  await post(env, '/api/orders', ORDER_BODY);
  const list = await (await call(env, '/api/admin/orders?status=PAYMENT_PENDING', { headers: adminAuth })).json();
  assert.equal(list.length, 1);
  assert.equal((await call(env, '/api/admin/orders?status=XYZ', { headers: adminAuth })).status, 400);
  assert.equal((await (await call(env, '/api/admin/orders?status=payment_pending&limit=abc', { headers: adminAuth })).json()).length, 1, 'wielkość liter i zły limit');
});
