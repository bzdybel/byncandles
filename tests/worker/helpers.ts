/**
 * Worker tests on real SQLite (node:sqlite) with the same migrations as D1 -
 * we check the actual reservation SQL, not a fake.
 */
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import type { Env, RateLimiter } from '../../worker/config/env.ts';
import type { D1Database, D1PreparedStatement, D1Result, Fetcher } from '../../worker/storage/d1.ts';
import type { Catalog } from '../../src/scripts/cart-store.ts';
import type { ShopConfig } from '../../src/lib/pricing.ts';

type Value = string | number | null;

function statement(db: DatabaseSync, sql: string, params: Value[] = []): D1PreparedStatement & { exec(): D1Result } {
  const exec = (): D1Result => {
    const stmt = db.prepare(sql);
    if (/^\s*(SELECT|WITH)/i.test(sql)) return { results: stmt.all(...params) as unknown[], meta: { changes: 0 } };
    const r = stmt.run(...params);
    return { results: [], meta: { changes: Number(r.changes) } };
  };
  return {
    bind: (...values: unknown[]) => statement(db, sql, values as Value[]),
    first: async <T>() => ((db.prepare(sql).get(...params) as T) ?? null),
    all: async <T>() => exec() as D1Result<T>,
    run: async () => exec(),
    exec,
  };
}

export const MIGRATIONS = ['0001_orders.sql', '0002_sales_and_lease.sql', '0003_client_hash.sql', '0004_hold_until.sql', '0005_webhook_dedupe.sql', '0006_item_variants.sql', '0007_promo_code.sql'];

/** @param migrations all by default - the migration test passes only a subset */
export function createD1(migrations = MIGRATIONS): D1Database & { raw: DatabaseSync } {
  const db = new DatabaseSync(':memory:');
  for (const m of migrations) db.exec(readFileSync(new URL(`../../migrations/${m}`, import.meta.url), 'utf8'));
  return {
    raw: db,
    prepare: (sql) => statement(db, sql),
    // As in D1: a batch is a transaction - an error in one statement rolls back all of them.
    async batch(statements) {
      db.exec('BEGIN');
      try {
        const results = statements.map((s) => (s as ReturnType<typeof statement>).exec());
        db.exec('COMMIT');
        return results;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  };
}

export const CATALOG: Catalog = {
  rose: ['Rose', 4000, 2, '/shop/rose/', '/t/rose.webp'],
  shell: ['Shell', 3000, 1, '/shop/shell/', '/t/shell.webp'],
};
export const CONFIG: ShopConfig = { shipping: 1499, freeFrom: 20000, promo2plus1: true };

export function assets(catalog: Catalog = CATALOG, config: ShopConfig = CONFIG): Fetcher {
  return {
    async fetch(input) {
      const path = new URL(typeof input === 'string' ? input : input.url).pathname;
      if (path === '/catalog.json') return Response.json(catalog);
      if (path === '/shop-config.json') return Response.json(config);
      return new Response('static', { status: 200 });
    },
  };
}

export function testEnv(overrides: Partial<Env> = {}): Env & { DB: ReturnType<typeof createD1> } {
  return {
    ASSETS: assets(),
    DB: createD1(),
    SANDBOX: '1', // MOCK adapters only work in the sandbox
    MOCK_PAYMENTS: '1',
    MOCK_INPOST: '1',
    MOCK_EMAIL: '1',
    ADMIN_PASSWORD: 'secret',
    SHOP_EMAIL: 'shop@example.com',
    ...overrides,
  } as Env & { DB: ReturnType<typeof createD1> };
}

export const ORDER_BODY = {
  name: 'Anna Smith',
  email: 'anna@example.com',
  phone: '+48 600 100 200',
  locker: 'kra01m',
  terms: true,
  gift: true,
  notes: 'Please add a bow',
  items: [{ id: 'rose', qty: 1 }],
};

export const adminAuth = { Authorization: `Basic ${btoa('admin:secret')}` };

/** Silences logs in tests, keeping them for assertions. */
export function captureConsole() {
  const logs: Array<Record<string, unknown>> = [];
  const orig = { log: console.log, warn: console.warn, error: console.error };
  for (const k of ['log', 'warn', 'error'] as const) console[k] = (r: unknown) => void logs.push(r as Record<string, unknown>);
  return { logs, restore: () => Object.assign(console, orig) };
}

/** Limiter as in Cloudflare: `limit` requests per key. */
export function rateLimiter(limit: number): RateLimiter {
  const counts = new Map<string, number>();
  return {
    async limit({ key }) {
      counts.set(key, (counts.get(key) ?? 0) + 1);
      return { success: counts.get(key)! <= limit };
    },
  };
}

/** Global fetch replacement routed by URL: [URL fragment, status, body]. Unknown URL → 500. */
export function routeFetch(routes: Array<[string, number, unknown]>, calls: string[] = []): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push(url);
    const hit = routes.find(([part]) => url.includes(part));
    return new Response(JSON.stringify(hit?.[2] ?? {}), { status: hit?.[1] ?? 500 });
  }) as typeof fetch;
}

// ── HotPay ─────────────────────────────────────────────────────

export const HOTPAY_ENV = { MOCK_PAYMENTS: undefined, HOTPAY_SECRET: 'service-secret', HOTPAY_NOTIFY_PASSWORD: 'notify-password' };

/** HotPay notification as sent by the gateway: multipart form signed with SHA-256 (password;KWOTA;ID_PLATNOSCI;ID_ZAMOWIENIA;STATUS;SECURE;SEKRET). */
export async function hotpayNotification(fields: { KWOTA: string; ID_PLATNOSCI: string; ID_ZAMOWIENIA: string; STATUS: string; SECURE?: string }, opts: { hash?: string; secret?: string } = {}) {
  const { hotpayHash } = await import('../../worker/payments/HotPayProvider.ts');
  const n = { SECURE: 'sec-1', ...fields, SEKRET: opts.secret ?? HOTPAY_ENV.HOTPAY_SECRET };
  const HASH = opts.hash ?? (await hotpayHash([HOTPAY_ENV.HOTPAY_NOTIFY_PASSWORD, n.KWOTA, n.ID_PLATNOSCI, n.ID_ZAMOWIENIA, n.STATUS, n.SECURE, n.SEKRET]));
  const form = new FormData();
  for (const [k, v] of Object.entries({ ...n, HASH })) form.append(k, v);
  return form;
}

/**
 * fetch faking HotPay: INIT → gateway URL; transaction API → paid if ID_ZAMOWIENIA is in `paid`
 * (amount in PLN). Other URLs (parcel lockers, ShipX…) → `fallback`.
 */
export function hotpayFetch(paid: Record<string, string> = {}, fallback: typeof fetch = routeFetch([['/points/', 200, {}], ['/shipments', 201, { id: 1, status: 'created' }]])): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith('https://platnosc.hotpay.pl/')) return Response.json({ STATUS: true, URL: 'https://platnosc.hotpay.pl/platnosc/T', WIADOMOSC: '' });
    if (url.includes('api.hotpay.pl') && url.includes('/PRZELEW/')) {
      const id = String((init?.body as FormData).get('ID_ZAMOWIENIA'));
      if (!(id in paid)) return Response.json({ STATUS: false, WIADOMOSC: 'No transaction' });
      return Response.json({ STATUS: true, TRANSAKCJE: [{ ID_PLATNOSCI: 'HP-555', ID_ZAMOWIENIA: id, KWOTA: paid[id], STATUS: 'SUCCESS' }] });
    }
    return fallback(input, init);
  }) as typeof fetch;
}
