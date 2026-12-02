/**
 * Panel admina (F2): Cloudflare Access + weryfikacja JWT w Workerze, tryb hasła awaryjnego,
 * brak blokady właściciela przez cudze próby. Klucze RSA generowane w teście, certs Access podmienione przez fetch.
 */
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../../worker/index.ts';
import { loadConfig } from '../../worker/config/appConfig.ts';
import type { Env } from '../../worker/config/env.ts';
import { resetAccessKeyCache, verifyAccessJwt } from '../../worker/security/AccessJwt.ts';
import { clientNetwork, ipv6Groups } from '../../worker/utils/http.ts';
import { assets, captureConsole, HOTPAY_ENV, hotpayFetch, ORDER_BODY, rateLimiter, routeFetch, testEnv } from './helpers.ts';

const ORIGIN = 'https://sklep.test';
const TEAM = 'https://byncandles.cloudflareaccess.com';
const AUD = 'aud-tag-123';
const OWNER = 'wlascicielka@example.pl';
const STRONG = 'Xk7#pQ2v-Lm9$Rt4wZ8!bN3&cF6yH1@d';
const ctx = { waitUntil: () => {} };
type TestEnv = ReturnType<typeof testEnv>;
const call = (env: TestEnv, path: string, init: RequestInit = {}) => worker.fetch(new Request(`${ORIGIN}${path}`, init), env, ctx);
const ACCESS_ENV = { ADMIN_AUTH_MODE: 'access', ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD, ADMIN_EMAILS: `${OWNER}, svc-client-id.access` };

// ── JWT w teście ───────────────────────────────────────────────

const enc = (v: unknown) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');

async function rsaKey(kid = 'kid-1') {
  const pair = (await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair;
  const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid };
  return { privateKey: pair.privateKey, jwk, kid };
}

async function signJwt(claims: Record<string, unknown>, key: { privateKey: CryptoKey; kid: string }, header: Record<string, unknown> = {}) {
  const head = enc({ alg: 'RS256', typ: 'JWT', kid: key.kid, ...header });
  const body = enc(claims);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key.privateKey, new TextEncoder().encode(`${head}.${body}`));
  return `${head}.${body}.${Buffer.from(sig).toString('base64url')}`;
}

async function hs256Jwt(claims: Record<string, unknown>, secret: string, kid: string) {
  const head = enc({ alg: 'HS256', kid });
  const body = enc(claims);
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(`${head}.${body}`));
  return `${head}.${body}.${Buffer.from(sig).toString('base64url')}`;
}

/** fetch udający certs Access; zapisuje adresy wywołań. */
function certsFetch(jwks: JsonWebKey[], calls: string[] = [], fail = false): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push(url);
    if (fail || url !== `${TEAM}/cdn-cgi/access/certs`) return new Response('no', { status: 500 });
    return Response.json({ keys: jwks });
  }) as typeof fetch;
}

const claims = (over: Record<string, unknown> = {}) => {
  const now = Math.floor(Date.now() / 1000);
  return { iss: TEAM, aud: [AUD], exp: now + 300, nbf: now - 10, iat: now - 10, email: OWNER, ...over };
};
const withToken = (token: string, extra: Record<string, string> = {}) => ({ headers: { 'Cf-Access-Jwt-Assertion': token, ...extra } });

let con: ReturnType<typeof captureConsole>;
const realFetch = globalThis.fetch;
beforeEach(() => {
  con = captureConsole();
  resetAccessKeyCache();
});
afterEach(() => {
  con.restore();
  globalThis.fetch = realFetch;
});

// ── Tryb Access ────────────────────────────────────────────────

test('K1: Access włączony - bez tokenu 403, hasło w ogóle nie jest sprawdzane (dobre i złe dają to samo)', async () => {
  const env = testEnv(ACCESS_ENV);
  const right = await call(env, '/api/admin/orders', { headers: { Authorization: `Basic ${btoa('a:tajne')}` } });
  const wrong = await call(env, '/api/admin/orders', { headers: { Authorization: `Basic ${btoa('a:zle')}` } });
  assert.deepEqual([right.status, (await right.json()).error], [403, 'access_denied']);
  assert.deepEqual([wrong.status, (await wrong.json()).error], [403, 'access_denied']);
});

test('K2: weryfikacja JWT odrzuca każdy wadliwy wariant i przyjmuje prawdziwy', async () => {
  const key = await rsaKey('kid-1');
  const foreign = await rsaKey('kid-1'); // ten sam kid, inny klucz - podrobiony podpis
  globalThis.fetch = certsFetch([key.jwk]);
  const env = testEnv(ACCESS_ENV);
  const now = Math.floor(Date.now() / 1000);
  const { exp: _omit, ...noExp } = claims();
  const unsigned = `${enc({ alg: 'none', kid: 'kid-1' })}.${enc(claims())}.`;
  const cases: Array<[string, string, number]> = [
    ['prawdziwy', await signJwt(claims(), key), 200],
    ['aud jako tekst', await signJwt(claims({ aud: AUD }), key), 200],
    ['token usługi z listy', await signJwt(claims({ email: undefined, common_name: 'svc-client-id.access' }), key), 200],
    ['wielkość liter e-maila', await signJwt(claims({ email: OWNER.toUpperCase() }), key), 200],
    ['obcy aud', await signJwt(claims({ aud: ['inny'] }), key), 403],
    ['wygasły', await signJwt(claims({ exp: now - 120 }), key), 403],
    ['bez exp', await signJwt(noExp, key), 403],
    ['nbf w przyszłości', await signJwt(claims({ nbf: now + 600 }), key), 403],
    ['obcy iss', await signJwt(claims({ iss: 'https://zly.cloudflareaccess.com' }), key), 403],
    ['e-mail spoza listy', await signJwt(claims({ email: 'ktos@example.pl' }), key), 403],
    ['podpis obcym kluczem z tym samym kid', await signJwt(claims(), foreign), 403],
    ['nieznany kid', await signJwt(claims(), { ...key, kid: 'kid-x' }), 403],
    ['alg none', unsigned, 403],
    ['HS256 z kluczem publicznym jako sekretem', await hs256Jwt(claims(), JSON.stringify(key.jwk), 'kid-1'), 403],
    ['śmieci', 'abc.def', 403],
    ['pusty', '', 403],
  ];
  for (const [name, token, status] of cases) assert.equal((await call(env, '/api/admin/orders', withToken(token))).status, status, name);
});

test('K3: klucze pobierane tylko ze skonfigurowanej domeny zespołu, nigdy z iss tokenu', async () => {
  const key = await rsaKey('kid-1');
  const calls: string[] = [];
  globalThis.fetch = certsFetch([key.jwk], calls);
  const env = testEnv(ACCESS_ENV);
  await call(env, '/api/admin/orders', withToken(await signJwt(claims(), key)));
  await call(env, '/api/admin/orders', withToken(await signJwt(claims({ iss: 'https://evil.example' }), key)));
  assert.ok(calls.length >= 1, 'klucze faktycznie pobrane');
  assert.ok(calls.every((u) => u === `${TEAM}/cdn-cgi/access/certs`), calls.join());
});

test('K3b: nieznane kid nie generują ruchu do Access częściej niż raz na 5 min', async () => {
  const key = await rsaKey('kid-1');
  const calls: string[] = [];
  const cfg = { teamDomain: TEAM, aud: AUD, allowed: [OWNER] };
  const fetchFn = certsFetch([key.jwk], calls);
  const t = Date.now();
  await verifyAccessJwt(await signJwt(claims(), key), cfg, t, fetchFn);
  for (let i = 0; i < 20; i++) await assert.rejects(verifyAccessJwt(await signJwt(claims(), { ...key, kid: `x${i}` }), cfg, t + 1000, fetchFn), /kid/);
  assert.equal(calls.length, 1);
  const long = claims({ exp: Math.floor(t / 1000) + 3600 });
  await assert.rejects(verifyAccessJwt(await signJwt(long, { ...key, kid: 'x99' }), cfg, t + 6 * 60_000, fetchFn), /kid/);
  assert.equal(calls.length, 2, 'po 5 min jedno odświeżenie');
});

test('K3c: awaria certs - klucze z pamięci działają do 7 dni, potem 503 (zamówienia bez wpływu)', async () => {
  const key = await rsaKey('kid-1');
  const cfg = { teamDomain: TEAM, aud: AUD, allowed: [OWNER] };
  const t = Date.now();
  await verifyAccessJwt(await signJwt(claims(), key), cfg, t, certsFetch([key.jwk]));
  const down = certsFetch([], [], true);
  const later = (days: number) => t + days * 86_400_000;
  const tokenAt = (ms: number) => signJwt(claims({ exp: Math.floor(ms / 1000) + 300, nbf: Math.floor(ms / 1000) - 10 }), key);
  assert.equal(await verifyAccessJwt(await tokenAt(later(2)), cfg, later(2), down), OWNER);
  await assert.rejects(verifyAccessJwt(await tokenAt(later(8)), cfg, later(8), down), (e: { code?: string }) => e.code === 'access_unavailable');
});

test('K3d: pierwsze pobranie kluczy nieudane → 503, nie 200 i nie wyciek', async () => {
  const key = await rsaKey('kid-1');
  globalThis.fetch = certsFetch([], [], true);
  const res = await call(testEnv(ACCESS_ENV), '/api/admin/orders', withToken(await signJwt(claims(), key)));
  assert.deepEqual([res.status, (await res.json()).error], [503, 'access_unavailable']);
});

// ── Konfiguracja ───────────────────────────────────────────────

test('K4: poza sandboxem - brak trybu, niepełny Access albo słabe hasło wyłączają tylko panel; zamówienia działają', async () => {
  const prod = { SANDBOX: undefined, ...HOTPAY_ENV };
  const cases: Array<[string, Partial<Env>]> = [
    ['brak ADMIN_AUTH_MODE', { ADMIN_PASSWORD: STRONG }],
    ['niepełny Access', { ADMIN_AUTH_MODE: 'access', ACCESS_TEAM_DOMAIN: TEAM, ADMIN_EMAILS: OWNER }],
    ['Access po http', { ...ACCESS_ENV, ACCESS_TEAM_DOMAIN: 'http://byncandles.cloudflareaccess.com' }],
    ['słabe hasło', { ADMIN_AUTH_MODE: 'password', ADMIN_PASSWORD: 'NataliaSwiece2026!!!' }],
  ];
  for (const [name, vars] of cases) {
    const env = testEnv({ ...prod, ...vars } as Partial<Env>);
    const res = await call(env, '/api/admin/orders', { headers: { Authorization: `Basic ${btoa(`a:${vars.ADMIN_PASSWORD ?? ''}`)}` } });
    assert.deepEqual([res.status, (await res.json()).error], [503, 'admin_disabled'], name);
  }
  const strong = testEnv({ ...prod, ADMIN_AUTH_MODE: 'password', ADMIN_PASSWORD: STRONG } as Partial<Env>);
  assert.equal((await call(strong, '/api/admin/orders', { headers: { Authorization: `Basic ${btoa(`a:${STRONG}`)}` } })).status, 200);
  globalThis.fetch = hotpayFetch({}, routeFetch([['/points/', 200, {}], ['siteverify', 200, { success: true, action: 'order', hostname: 'sklep.test' }]]));
  const order = await call(testEnv({ ...prod, TURNSTILE_SECRET: 's' } as Partial<Env>), '/api/orders', {
    method: 'POST', body: JSON.stringify({ ...ORDER_BODY, captcha: 't' }), headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.60' },
  });
  assert.equal(order.status, 201, 'zamówienia bez wpływu');
});

test('K4b: domena zespołu normalizowana (ukośnik na końcu nie psuje porównania iss)', () => {
  const c = loadConfig({ ASSETS: assets(), DB: {}, SANDBOX: '1', ...ACCESS_ENV, ACCESS_TEAM_DOMAIN: `${TEAM}/` } as unknown as Env);
  assert.deepEqual(c.admin, { kind: 'access', teamDomain: TEAM, aud: AUD, allowed: [OWNER, 'svc-client-id.access'] });
});

// ── Tryb hasła: brak blokady właściciela ───────────────────────

test('K5: porażki z jednej /56 dławione wspólnie; właściciel z innego adresu wchodzi', async () => {
  const env = testEnv({ ADMIN_PASSWORD: STRONG, ADMIN_FAIL_LIMITER: rateLimiter(5) });
  const bad = { Authorization: `Basic ${btoa('a:zgaduje')}` };
  const codes = [];
  for (let i = 0; i < 8; i++) codes.push((await call(env, '/api/admin/orders', { headers: { ...bad, 'CF-Connecting-IP': `2001:db8:1:${i.toString(16)}::1` } })).status);
  assert.deepEqual(codes, [401, 401, 401, 401, 401, 429, 429, 429], 'różne /64 w jednej /56 dzielą licznik porażek');
  const owner = await call(env, '/api/admin/orders', { headers: { Authorization: `Basic ${btoa(`a:${STRONG}`)}`, 'CF-Connecting-IP': '198.51.100.7' } });
  assert.equal(owner.status, 200);
});

test('K6: właściciel w tej samej /56 co atakujący, z poprawnym hasłem, nie jest blokowany', async () => {
  const fail = rateLimiter(2);
  const env = testEnv({ ADMIN_PASSWORD: STRONG, ADMIN_FAIL_LIMITER: fail });
  for (let i = 0; i < 6; i++) await call(env, '/api/admin/orders', { headers: { Authorization: `Basic ${btoa('a:x')}`, 'CF-Connecting-IP': `2001:db8:1:1${i}::1` } });
  const owner = await call(env, '/api/admin/orders', { headers: { Authorization: `Basic ${btoa(`a:${STRONG}`)}`, 'CF-Connecting-IP': '2001:db8:1:ff::9' } });
  assert.equal(owner.status, 200, 'licznik porażek nie jest sprawdzany przy poprawnym haśle');
});

// ── Adresy ─────────────────────────────────────────────────────

test('prefiks klienta IPv6: rozwija „::”, ignoruje wielkość liter; IPv4 i adresy nietypowe bez zmian', () => {
  const net = (ip: string, bits: 56 | 64) => clientNetwork(new Request(ORIGIN, { headers: { 'CF-Connecting-IP': ip } }), bits);
  assert.equal(net('2001:db8:1:2::a', 64), '2001:db8:1:2::/64');
  assert.equal(net('2001:0DB8:0001:0002:0:0:0:B', 64), '2001:db8:1:2::/64');
  assert.equal(net('2001:db8:1:2ab::1', 56), '2001:db8:1:200::/56');
  assert.equal(net('2001:db8::1', 64), '2001:db8:0:0::/64');
  for (const ip of ['203.0.113.5', '::ffff:203.0.113.5', '::ffff:cb00:7105', '::1', '::', 'fe80::1%eth0', '1::2::3', '1:2:3:4:5:6:7:8:9', 'zz::1', 'unknown'])
    assert.equal(net(ip, 64), ip, ip);
  assert.deepEqual(ipv6Groups('1:2:3:4:5:6:7:8'), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(net('', 64), '', 'pusty nagłówek');
});
