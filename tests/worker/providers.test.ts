import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { fromHotPayAmount, hotpayHash, HotPayProvider, toHotPayAmount } from '../../worker/payments/HotPayProvider.ts';
import { shipmentBody, ShipXProvider } from '../../worker/shipping/ShipXProvider.ts';
import { ProviderError } from '../../worker/errors/AppError.ts';
import { InPostPoints } from '../../worker/shipping/PointsDirectory.ts';
import { callProvider } from '../../worker/utils/providerHttp.ts';

const cfg = { secret: 'sekret', notifyPassword: 'haslo' };
type Call = { url: string; init: RequestInit };
function mockFetch(responses: Array<[number, unknown]>) {
  const calls: Call[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const [status, body] = responses.shift() ?? [500, {}];
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { fn, calls };
}

test('HotPay: kwoty grosze ↔ zł bez błędów zaokrągleń', () => {
  assert.deepEqual([toHotPayAmount(5499), toHotPayAmount(100), toHotPayAmount(5), toHotPayAmount(4000)], ['54.99', '1.00', '0.05', '40.00']);
  assert.deepEqual(['54.99', '54,9', '54', '0.05'].map(fromHotPayAmount), [5499, 5490, 5400, 5]);
  assert.deepEqual(['', 'abc', '1.234', '-5'].map(fromHotPayAmount), [undefined, undefined, undefined, undefined]);
});

test('HotPay: podpis = SHA-256 z pól sklejonych „;”', async () => {
  assert.equal(await hotpayHash(['a', 'b', 'ż']), createHash('sha256').update('a;b;ż').digest('hex'));
});

test('HotPay: INIT wysyła podpisany formularz i zwraca adres bramki', async () => {
  const { fn, calls } = mockFetch([[200, { STATUS: true, URL: 'https://platnosc.hotpay.pl/x/TOKEN' }]]);
  const { redirectUrl } = await new HotPayProvider(cfg, fn).register({
    sessionId: 's1', amount: 5499, description: 'Zamówienie BN-1', email: 'a@b.pl', client: 'Anna', phone: '600100200', urlReturn: 'https://x/r', urlStatus: 'https://x/s',
  });
  assert.equal(redirectUrl, 'https://platnosc.hotpay.pl/x/TOKEN');
  assert.equal(calls[0].url, 'https://platnosc.hotpay.pl/');
  const body = calls[0].init.body as FormData;
  assert.deepEqual([body.get('TYP'), body.get('KWOTA'), body.get('ID_ZAMOWIENIA'), body.get('ADRES_WWW')], ['INIT', '54.99', 's1', 'https://x/r']);
  assert.equal(body.get('HASH'), await hotpayHash(['haslo', '54.99', 'Zamówienie BN-1', 'https://x/r', 's1', 'sekret']));
});

test('HotPay: odmowa INIT → ProviderError z komunikatem HotPay (do dziennika)', async () => {
  const { fn } = mockFetch([[200, { STATUS: false, WIADOMOSC: 'Niepoprawny HASH' }]]);
  await assert.rejects(new HotPayProvider(cfg, fn).register({ sessionId: 's', amount: 100 } as never), (e: unknown) => e instanceof ProviderError && /Niepoprawny HASH/.test(e.message));
});

async function notification(overrides: Record<string, string> = {}, password = 'haslo') {
  const n = { KWOTA: '54.99', ID_PLATNOSCI: 'HP-1', ID_ZAMOWIENIA: 's1', STATUS: 'SUCCESS', SECURE: 'sec', SEKRET: 'sekret', ...overrides };
  return { ...n, HASH: await hotpayHash([password, n.KWOTA, n.ID_PLATNOSCI, n.ID_ZAMOWIENIA, n.STATUS, n.SECURE, n.SEKRET]) };
}

test('HotPay: powiadomienie - poprawny podpis przechodzi, podrobiony nie', async () => {
  const hp = new HotPayProvider(cfg);
  const good = await notification();
  assert.deepEqual(await hp.parseNotification(JSON.stringify(good)), {
    valid: true, paid: true, notification: { sessionId: 's1', reference: 'HP-1', amount: 5499, currency: 'PLN' }, dedupeKey: `hotpay:${good.HASH}`,
  });
  const upper = await hp.parseNotification(JSON.stringify({ ...good, HASH: good.HASH.toUpperCase(), junk: 'x' }));
  assert.equal(upper.valid && upper.dedupeKey, `hotpay:${good.HASH}`, 'klucz z policzonego podpisu - wielkość liter i pola spoza podpisu bez znaczenia');
  const forged = { ...(await notification()), KWOTA: '0.01' };
  assert.deepEqual(await hp.parseNotification(JSON.stringify(forged)), { valid: false, reason: 'bad_signature', sessionId: 's1', reference: 'HP-1' });
  assert.equal((await hp.parseNotification(JSON.stringify(await notification({}, 'zgadniete')))).valid, false, 'podpis innym hasłem');
  assert.equal((await hp.parseNotification('nie json')).valid, false);
});

test('HotPay: powiadomienie bez podpisu, z obcej usługi albo niepełne → odrzucone; PENDING/FAILURE → bez opłacenia', async () => {
  const hp = new HotPayProvider(cfg);
  const n = await notification();
  assert.equal((await hp.parseNotification(JSON.stringify({ ...n, HASH: undefined }))).valid, false);
  assert.equal((await hp.parseNotification('null')).valid, false);
  assert.deepEqual(await hp.parseNotification(JSON.stringify(await notification({ SEKRET: 'obca' }))), { valid: false, reason: 'service_mismatch', sessionId: 's1', reference: 'HP-1' });
  const failure = await notification({ STATUS: 'FAILURE' });
  assert.deepEqual(await hp.parseNotification(JSON.stringify(failure)), {
    valid: true, paid: false, sessionId: 's1', reference: 'HP-1', providerStatus: 'FAILURE', dedupeKey: `hotpay:${failure.HASH}`,
  });
  assert.equal((await hp.parseNotification(JSON.stringify(await notification({ KWOTA: 'dużo' })))).valid, false);
  assert.doesNotMatch(hp.redact(JSON.stringify(n)), /"sekret"/, 'sekret usługi nie trafia do bazy');
});

test('HotPay: stan transakcji - bez klucza API wyłączony; SUCCESS opłacona; brak transakcji nieopłacona', async () => {
  assert.deepEqual(await new HotPayProvider(cfg).status('s'), { state: 'unpaid', providerStatus: 'status_api_disabled' });
  const { fn, calls } = mockFetch([
    [200, { STATUS: true, TRANSAKCJE: [{ ID_PLATNOSCI: 'HP-9', KWOTA: '1.00', STATUS: 'SUCCESS' }] }],
    [200, { STATUS: true, TRANSAKCJE: [{ ID_PLATNOSCI: 'HP-9', KWOTA: '1.00', STATUS: 'PENDING' }] }],
    [200, { STATUS: false, WIADOMOSC: 'Brak transakcji' }],
  ]);
  const hp = new HotPayProvider({ ...cfg, apiKey: 'api' }, fn);
  assert.deepEqual(await hp.status('s'), { state: 'paid', reference: 'HP-9', amount: 100, providerStatus: 'SUCCESS' });
  assert.equal((await hp.status('s')).state, 'unpaid');
  assert.equal((await hp.status('s')).state, 'unpaid');
  assert.equal((calls[0].init.body as FormData).get('ID_ZAMOWIENIA'), 's');
});

test('ShipX: przesyłka paczkomatowa z imieniem, nazwiskiem i kodem paczkomatu', async () => {
  const shipCfg = { token: 't', organizationId: '42', sandbox: true, parcelTemplate: 'small', sendingMethod: 'parcel_locker' };
  const input = { orderNumber: 'BN-1', customerName: 'Anna Maria Kowalska', email: 'a@b.pl', phone: '600100200', deliveryPointId: 'KRA01M' };
  assert.deepEqual(shipmentBody(shipCfg, input).receiver, { first_name: 'Anna', last_name: 'Maria Kowalska', email: 'a@b.pl', phone: '600100200' });
  const { fn, calls } = mockFetch([[201, { id: 123, status: 'created' }], [422, { error: 'validation_failed', details: { target_point: ['does_not_exist'] } }]]);
  const shipx = new ShipXProvider(shipCfg, fn);
  assert.deepEqual(await shipx.createShipment(input), { id: '123', status: 'created' });
  assert.equal(calls[0].url, 'https://sandbox-api-shipx-pl.easypack24.net/v1/organizations/42/shipments');
  await assert.rejects(shipx.createShipment(input), (e: unknown) => e instanceof ProviderError && /does_not_exist/.test(JSON.stringify(e.details)));
});

test('dostawca: zawieszone API → ProviderError „timeout” zamiast wiszącego żądania', async () => {
  const hanging = ((_: string, init: RequestInit) =>
    new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(init.signal!.reason)))) as unknown as typeof fetch;
  const keepAlive = setTimeout(() => {}, 1000); // w Node timer AbortSignal.timeout nie podtrzymuje procesu
  await assert.rejects(callProvider('x', 'https://x', {}, hanging, 20), (e: unknown) => e instanceof ProviderError && /timeout after 20 ms/.test(e.message));
  clearTimeout(keepAlive);
});

test('paczkomaty: 200 istnieje, 404 nie istnieje, awaria API = nie wiadomo (nie blokuje)', async () => {
  const { fn } = mockFetch([[200, { name: 'KRA01M' }], [404, {}], [500, {}]]);
  const points = new InPostPoints(fn);
  assert.equal(await points.exists('KRA01M'), true);
  assert.equal(await points.exists('XXX99'), false);
  assert.equal(await points.exists('KRA01M'), null);
  assert.equal(await new InPostPoints((() => Promise.reject(new Error('offline'))) as unknown as typeof fetch).exists('KRA01M'), null);
});
