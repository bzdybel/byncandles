/**
 * Full flow through worker/index.ts: order → payment → shipment → emails → event log.
 * Noop adapters (as locally) or real HotPay/ShipX with a replaced fetch.
 */
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../../worker/index.ts';
import { reconcileOrders } from '../../worker/jobs/ReconcileOrdersJob.ts';
import { createServices } from '../../worker/services/init.ts';
import { createLogger } from '../../worker/utils/logger.ts';
import { OrderEvent } from '../../worker/domain/events.ts';
import { MAX_ATTEMPTS } from '../../worker/domain/order.ts';
import { RETURN_PATH } from '../../worker/services/PlaceOrderService.ts';
import { HotPayProvider } from '../../worker/payments/HotPayProvider.ts';
import { admin as adminTexts, emails } from '../../src/i18n/pl.ts';
import { adminAuth, assets, CATALOG, CONFIG, captureConsole, HOTPAY_ENV, hotpayFetch, hotpayNotification, ORDER_BODY, rateLimiter, routeFetch, testEnv } from './helpers.ts';

const ORIGIN = 'https://shop.test';
/** Background tasks (waitUntil) - `settle()` waits for them to finish, like the Workers runtime after the response. */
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

test('local (noop): order → payment → paid, shipment, emails and full event log', async () => {
  const env = testEnv();
  const res = await post(env, '/api/orders', ORDER_BODY);
  assert.equal(res.status, 201);
  const correlationId = res.headers.get('correlation-id');
  const { orderId, number, redirect } = await res.json();
  assert.equal(redirect, `${ORIGIN}/api/dev/payments/${orderId}/complete`);

  assert.equal((await (await call(env, `/api/orders/${orderId}`)).json()).status, 'pending');
  const pay = await call(env, `/api/dev/payments/${orderId}/complete`);
  assert.equal(pay.status, 303);
  assert.equal(pay.headers.get('Location'), `${ORIGIN}${RETURN_PATH}?id=${orderId}`);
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
  assert.equal(detail.events[0].correlationId, correlationId, 'event log points to the request in the logs');
  assert.equal(detail.webhooks[0].outcome, 'ACCEPTED');
  assert.ok(con.logs.some((l) => l.correlationId === correlationId && (l.metadata as Record<string, unknown>)?.orderNumber === number));
  assert.ok(!JSON.stringify(con.logs).includes(ORDER_BODY.email), 'customer email address does not end up in the logs');
});

test('colour and scent: stored with the order item and shown in the admin panel', async () => {
  const options = { colors: ['Pink', 'White'], scents: ['Brownie', 'None'], products: ['rose'] };
  const env = testEnv({ ASSETS: assets(CATALOG, { ...CONFIG, options }) });
  const items = [{ id: 'rose', qty: 1, variant: { color: 'Pink', scent: 'Brownie' } }, { id: 'rose', qty: 1, variant: { color: 'White', scent: 'None' } }];
  const res = await post(env, '/api/orders', { ...ORDER_BODY, items });
  assert.equal(res.status, 201);
  const detail = await admin(env, (await res.json()).number);
  assert.deepEqual(detail.items, [
    { productId: 'rose', name: 'Rose', unitPrice: 4000, quantity: 2, variants: [{ color: 'Pink', scent: 'Brownie', qty: 1 }, { color: 'White', scent: 'None', qty: 1 }] },
  ]);
  const sold = await post(env, '/api/orders', { ...ORDER_BODY, email: 'b@example.com', items: [{ id: 'rose', qty: 1, variant: { color: 'Pink', scent: 'None' } }] });
  assert.equal(sold.status, 409, 'both units of rose are reserved, whatever the colour');
});

test('catalog: sold and reserved units disappear from /catalog.json, ETag → 304', async () => {
  const env = testEnv();
  const { orderId } = await (await post(env, '/api/orders', { ...ORDER_BODY, items: [{ id: 'rose', qty: 1 }] })).json();
  await call(env, `/api/dev/payments/${orderId}/complete`);
  await post(env, '/api/orders', { ...ORDER_BODY, items: [{ id: 'shell', qty: 1 }] });
  const res = await call(env, '/catalog.json');
  const catalog = await res.json();
  assert.equal(catalog.shell, undefined, 'reserved');
  assert.equal(catalog.rose[2], 1, 'one sold');
  const again = await call(env, '/catalog.json', { headers: { 'If-None-Match': res.headers.get('ETag')! } });
  assert.equal(again.status, 304);
});

test('errors: validation 400 with fields, out of stock 409, wrong Content-Type 415 - always with correlationId', async () => {
  const env = testEnv();
  const bad = await post(env, '/api/orders', { ...ORDER_BODY, email: 'bad' });
  assert.equal(bad.status, 400);
  const badJson = await bad.json();
  assert.deepEqual(badJson.fields, ['email']);
  assert.equal(badJson.correlationId, bad.headers.get('correlation-id'));

  await post(env, '/api/orders', { ...ORDER_BODY, items: [{ id: 'shell', qty: 1 }] });
  const sold = await post(env, '/api/orders', { ...ORDER_BODY, items: [{ id: 'shell', qty: 1 }] });
  assert.equal(sold.status, 409);
  assert.equal((await sold.json()).error, 'stock');

  // A form on a foreign site (text/plain needs no CORS preflight) cannot place an order.
  const csrf = await call(env, '/api/orders', { method: 'POST', body: JSON.stringify(ORDER_BODY), headers: { 'Content-Type': 'text/plain' } });
  assert.equal(csrf.status, 415);
  assert.equal((await post(env, '/api/orders', '{not json')).status, 400);
  assert.equal((await call(env, '/api/missing')).status, 404);
});

test('rate limit: repeated orders from one IP → 429', async () => {
  const env = testEnv({ RATE_LIMITER: rateLimiter(2) });
  const ip = { 'CF-Connecting-IP': '1.2.3.4' };
  const statuses = [];
  for (let i = 0; i < 3; i++) statuses.push((await post(env, '/api/orders', { ...ORDER_BODY, email: 'bad' }, ip)).status);
  assert.deepEqual(statuses, [400, 400, 429]);
  assert.equal((await post(env, '/api/orders', { ...ORDER_BODY, email: 'bad' }, { 'CF-Connecting-IP': '5.6.7.8' })).status, 400, 'other IP not limited');
});

test('parcel locker: unknown code → 400 with a reason before the customer pays; InPost API outage does not block', async () => {
  const env = testEnv({ MOCK_INPOST: undefined });
  globalThis.fetch = routeFetch([['/points/NOPE01', 404, {}], ['/points/KRA01M', 200, { name: 'KRA01M' }]]);
  const res = await post(env, '/api/orders', { ...ORDER_BODY, locker: 'nope01' });
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json().then((j) => [j.fields, j.reasons]), [['locker'], { locker: 'not_found' }]);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM orders').get()?.n, 0, 'nothing reserved');

  assert.equal((await post(env, '/api/orders', ORDER_BODY)).status, 201);
  globalThis.fetch = routeFetch([]); // points API returns 500
  assert.equal((await post(env, '/api/orders', { ...ORDER_BODY, items: [{ id: 'shell', qty: 1 }] })).status, 201);
});

test('a retry from the same browser releases the unit of the previous order', async () => {
  const env = testEnv();
  const body = { ...ORDER_BODY, items: [{ id: 'shell', qty: 1 }] };
  const first = await (await post(env, '/api/orders', body)).json();
  const retry = await post(env, '/api/orders', { ...body, previous: first.orderId });
  assert.equal(retry.status, 201);
  const old = await admin(env, first.number);
  assert.equal(old.order.status, 'CANCELED');
  assert.equal(old.events.at(-1).type, OrderEvent.ORDER_CANCELED_BY_RETRY);
});

const HOTPAY_API = { ...HOTPAY_ENV, HOTPAY_API_KEY: 'api-key' };
const webhook = (env: TestEnv, form: FormData) => call(env, '/api/payments/webhook', { method: 'POST', body: form });

test('HotPay: missing config → 503, orders are not accepted without payments', async () => {
  const env = testEnv({ MOCK_PAYMENTS: undefined });
  const res = await post(env, '/api/orders', ORDER_BODY);
  assert.equal(res.status, 503);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM orders').get()?.n, 0);
});

test('HotPay: payment creation refused → 502, units released, error in the event log', async () => {
  const env = testEnv(HOTPAY_ENV);
  globalThis.fetch = routeFetch([['platnosc.hotpay.pl', 200, { STATUS: false, WIADOMOSC: 'Service inactive' }]]);
  const res = await post(env, '/api/orders', { ...ORDER_BODY, items: [{ id: 'shell', qty: 1 }] });
  assert.equal(res.status, 502);
  const [{ number }] = env.DB.raw.prepare('SELECT number FROM orders').all() as Array<{ number: string }>;
  const detail = await admin(env, number);
  assert.equal(detail.order.status, 'FAILED');
  assert.equal(detail.events.at(-1).type, OrderEvent.PAYMENT_REGISTER_FAILED);
  assert.match(JSON.stringify(detail.events.at(-1).data), /Service inactive/);
  assert.ok((await (await call(env, '/catalog.json')).json()).shell, 'the unit is back on sale');
});

async function hotpayOrder(env: TestEnv) {
  globalThis.fetch = hotpayFetch();
  const res = await post(env, '/api/orders', ORDER_BODY);
  const { orderId, number, redirect } = await res.json();
  assert.equal(redirect, 'https://platnosc.hotpay.pl/platnosc/T');
  const paid = { KWOTA: '54.99', ID_PLATNOSCI: 'HP-555', ID_ZAMOWIENIA: orderId, STATUS: 'SUCCESS' }; // 40 PLN + 14.99 PLN shipping
  return { orderId, number, paid };
}

test('HotPay: forged notification rejected (logs only); genuine one pays (stored without the secret); repeat has no effect', async () => {
  const env = testEnv(HOTPAY_ENV);
  const { orderId, number, paid } = await hotpayOrder(env);
  assert.equal((await webhook(env, await hotpayNotification(paid, { hash: 'bad' }))).status, 400);
  assert.equal((await webhook(env, await hotpayNotification(paid))).status, 200);
  assert.equal((await webhook(env, await hotpayNotification(paid))).status, 200);

  const detail = await admin(env, number);
  assert.equal(detail.order.status, 'PAID');
  assert.equal(detail.order.paymentReference, 'HP-555');
  assert.deepEqual(detail.webhooks.map((w: { outcome: string; repeatCount: number }) => [w.outcome, w.repeatCount]), [['ACCEPTED', 2]], 'repeat = counter, not a new row');
  assert.ok(!types(detail).includes(OrderEvent.WEBHOOK_DUPLICATE), 'repeat without an event log entry');
  assert.ok(!types(detail).includes(OrderEvent.WEBHOOK_REJECTED));
  assert.ok(con.logs.some((l) => l.message === 'Webhook rejected' && (l.metadata as Record<string, unknown>)?.orderId === orderId));
  const masked = JSON.parse(new HotPayProvider({ secret: 's', notifyPassword: 'p' }).redact(JSON.stringify({ SEKRET: 's' }))).SEKRET;
  assert.notEqual(masked, 's');
  assert.ok(detail.webhooks[0].rawPayload.includes(`"SEKRET":${JSON.stringify(masked)}`), 'secret replaced by the redaction placeholder');
  assert.ok(detail.webhooks.every((w: { rawPayload: string }) => !w.rawPayload.includes(HOTPAY_ENV.HOTPAY_SECRET)), 'service secret is not stored in the database');
  assert.equal(types(detail).filter((t) => t === OrderEvent.SHIPMENT_CREATED).length, 1, 'one shipment despite the repeat');
});

test('HotPay: PENDING/FAILURE → 200 without payment; amount mismatch → not paid, HotPay will retry', async () => {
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

test('HotPay: notification lost → cron asks the HotPay API and pays; unpaid after reservation → EXPIRED', async () => {
  const env = testEnv(HOTPAY_API);
  const paid = await hotpayOrder(env);
  const unpaid = await (await post(env, '/api/orders', { ...ORDER_BODY, items: [{ id: 'shell', qty: 1 }] })).json();
  env.DB.raw.prepare('UPDATE orders SET created_at = created_at - ?1, hold_until = hold_until - ?1').run(2 * 60 * 60_000); // 2 h ago
  globalThis.fetch = hotpayFetch({ [paid.orderId]: '54.99' });
  const stats = await reconcileOrders(services(env));
  assert.deepEqual([stats.paid, stats.expired, stats.failed], [1, 1, 0]);
  assert.equal((await admin(env, paid.number)).order.status, 'PAID');
  assert.equal((await admin(env, unpaid.number)).order.status, 'EXPIRED');
});

test('HotPay without an API key: cron expires unpaid orders, a late notification still pays (with a warning)', async () => {
  const env = testEnv(HOTPAY_ENV);
  const { number, paid } = await hotpayOrder(env);
  env.DB.raw.prepare('UPDATE orders SET created_at = created_at - ?1, hold_until = hold_until - ?1').run(2 * 60 * 60_000);
  assert.equal((await reconcileOrders(services(env))).expired, 1);
  assert.equal((await webhook(env, await hotpayNotification(paid))).status, 200);
  const detail = await admin(env, number);
  assert.equal(detail.order.status, 'PAID');
  assert.ok(types(detail).includes(OrderEvent.PAID_AFTER_EXPIRY), 'the shop will check whether the unit is still in stock');
});

test('HotPay: notification does not arrive → the return page asks the HotPay API and shows "paid"', async () => {
  const env = testEnv(HOTPAY_API);
  const { orderId, number } = await hotpayOrder(env);
  assert.equal((await (await call(env, `/api/orders/${orderId}`)).json()).status, 'pending', 'not paid yet');

  globalThis.fetch = routeFetch([]); // HotPay unavailable - the page works, status from the database, warning in the logs
  const down = await call(env, `/api/orders/${orderId}`);
  assert.deepEqual([down.status, (await down.json()).status], [200, 'pending']);
  assert.ok(con.logs.some((l) => l.level === 'warn' && l.message === 'Payment check on return page failed'));

  globalThis.fetch = hotpayFetch({ [orderId]: '54.99' });
  assert.equal((await (await call(env, `/api/orders/${orderId}`)).json()).status, 'paid');
  assert.equal(background.length, 1, 'shipment and emails in the background - the customer does not wait for ShipX and Resend');

  await settle();
  const detail = await admin(env, number);
  assert.equal(detail.order.paymentReference, 'HP-555');
  const checked = detail.events.find((e: { type: string }) => e.type === OrderEvent.PAYMENT_CONFIRMED_BY_CHECK);
  assert.deepEqual([checked.level, checked.data.source], ['info', 'return_page']);
  assert.ok(!types(detail).includes(OrderEvent.PAYMENT_RECOVERED), '"recovered" only for the cron (anomaly)');
  assert.ok(types(detail).includes(OrderEvent.SHIPMENT_CREATED) && detail.order.emailSentAt, 'fulfillment after the response');
});

test('admin: "customer says they paid" → on-demand payment check in HotPay', async () => {
  const env = testEnv(HOTPAY_API);
  const { orderId, number } = await hotpayOrder(env);
  globalThis.fetch = hotpayFetch({ [orderId]: '54.99' });
  const res = await call(env, `/api/admin/orders/${number}/check-payment`, { method: 'POST', headers: adminAuth });
  assert.equal((await res.json()).order.status, 'PAID');
  assert.equal((await call(env, `/api/admin/orders/${number}/check-payment`, { method: 'POST', headers: adminAuth })).status, 409, 'already paid');
  assert.equal((await call(env, `/api/admin/orders/${number}/check-payment`, { method: 'POST' })).status, 401);
});

test('ShipX unavailable: error in the event log, shop waits, cron finishes; after attempts run out the shop gets a warning', async () => {
  const env = testEnv({ MOCK_INPOST: undefined, SHIPX_TOKEN: 't', SHIPX_ORG_ID: '1' });
  globalThis.fetch = routeFetch([['/points/', 200, {}], ['/shipments', 503, { error: 'down' }]]);
  const { orderId, number } = await (await post(env, '/api/orders', ORDER_BODY)).json();
  await call(env, `/api/dev/payments/${orderId}/complete`);

  let detail = await admin(env, number);
  assert.equal(detail.order.shipmentId, null);
  assert.equal(detail.order.shopNotifiedAt, null, 'shop waits for the shipment outcome');
  assert.ok(detail.order.emailSentAt, 'customer gets the confirmation regardless of ShipX');
  assert.deepEqual(detail.problems, [adminTexts.problems.missing_shipment, adminTexts.problems.shop_not_notified]);

  for (let i = 1; i < MAX_ATTEMPTS; i++) await reconcileOrders(services(env));
  detail = await admin(env, number);
  assert.equal(detail.order.shipmentAttempts, MAX_ATTEMPTS);
  assert.ok(detail.order.shopNotifiedAt, 'after attempts run out the shop gets a notification with the error');
  assert.equal((await reconcileOrders(services(env))).followedUp, 0, 'no further attempts');

  // After a fix (e.g. of the token) - manual retry from the panel.
  globalThis.fetch = routeFetch([['/shipments', 201, { id: 99, status: 'created' }]]);
  const retried = await (await call(env, `/api/admin/orders/${number}/retry`, { method: 'POST', headers: adminAuth })).json();
  assert.equal(retried.order.shipmentId, '99');
  assert.deepEqual(retried.problems, []);
});

test('fulfillment: webhook and cron in parallel → one shipment (lease)', async () => {
  const env = testEnv({ MOCK_INPOST: undefined, SHIPX_TOKEN: 't', SHIPX_ORG_ID: '1' });
  const calls: string[] = [];
  globalThis.fetch = routeFetch([['/points/', 200, {}], ['/shipments', 503, {}]]);
  const { orderId, number } = await (await post(env, '/api/orders', ORDER_BODY)).json();
  await call(env, `/api/dev/payments/${orderId}/complete`); // 1st attempt fails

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
  assert.equal(results.filter((r) => r === null).length, 1, 'the second worker backs off');
});

test('Resend temporarily unavailable: shop notification waits until the customer email is resolved', async () => {
  const env = testEnv({ MOCK_EMAIL: undefined, RESEND_API_KEY: 'k', MAIL_FROM: 'shop <a@b.pl>' });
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
  assert.ok(!sent[1].includes(emails.shopCustomerEmailFailed), 'no false alarm');
});

test('admin: no or wrong password 401, unconfigured panel 503, list with problems', async () => {
  const env = testEnv();
  assert.equal((await call(env, '/api/admin/orders')).status, 401);
  assert.equal((await call(env, '/api/admin/orders', { headers: { Authorization: `Basic ${btoa('a:wrong')}` } })).status, 401);
  assert.equal((await call(env, '/api/admin/orders', { headers: { Authorization: 'Basic !!!' } })).status, 401);
  const off = await call(testEnv({ ADMIN_PASSWORD: undefined }), '/api/admin/orders', { headers: adminAuth });
  assert.deepEqual([off.status, (await off.json()).error], [503, 'admin_disabled'], 'no password = panel disabled');
  await post(env, '/api/orders', ORDER_BODY);
  const list = await (await call(env, '/api/admin/orders?status=PAYMENT_PENDING', { headers: adminAuth })).json();
  assert.equal(list.length, 1);
  assert.equal((await call(env, '/api/admin/orders?status=XYZ', { headers: adminAuth })).status, 400);
  assert.equal((await (await call(env, '/api/admin/orders?status=payment_pending&limit=abc', { headers: adminAuth })).json()).length, 1, 'letter case and invalid limit');
});

test('promo code: API stores the code and charges the reduced amount; unknown code → field error', async () => {
  const env = testEnv({ PROMO_CODES: '{"TEST1": {"total": 100}}' });
  const res = await post(env, '/api/orders', { ...ORDER_BODY, promo: 'test1' });
  assert.equal(res.status, 201);
  const { number } = await res.json();
  const detail = await admin(env, number);
  assert.deepEqual([detail.order.total, detail.order.discount, detail.order.promoCode], [100, 4000 + 1499 - 100, 'TEST1']);
  assert.equal(detail.events[0].data.promoCode, 'TEST1');

  const bad = await post(env, '/api/orders', { ...ORDER_BODY, promo: 'WRONG' });
  assert.equal(bad.status, 400);
  assert.deepEqual((await bad.json()).fields, ['promo']);
});

test('promo check: known code → its rule (case-insensitive), unknown or missing → field error', async () => {
  const env = testEnv({ PROMO_CODES: '{"TEST1": {"total": 100}}' });
  const ok = await post(env, '/api/promo', { code: ' test1 ' });
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { code: 'TEST1', rule: { total: 100 } });
  for (const body of [{ code: 'NOPE' }, { code: 5 }, {}, { code: 'x'.repeat(41) }]) {
    const bad = await post(env, '/api/promo', body);
    assert.equal(bad.status, 400, JSON.stringify(body));
    assert.deepEqual((await bad.json()).fields, ['promo']);
  }
  assert.equal((await post(testEnv(), '/api/promo', { code: 'TEST1' })).status, 400, 'no PROMO_CODES = no codes');
});
