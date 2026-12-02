import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../../worker/config/appConfig.ts';
import { checkPrerequisites } from '../../worker/config/prerequisites.ts';
import type { Env } from '../../worker/config/env.ts';
import { CatalogService } from '../../worker/services/CatalogService.ts';
import { expectResponse } from '../../worker/utils/providerHttp.ts';
import { ProviderError } from '../../worker/errors/AppError.ts';
import * as z from 'zod/mini';
import { assets, CATALOG, CONFIG } from './helpers.ts';

const env = (vars: Record<string, string | undefined>) => ({ ASSETS: assets(), DB: {}, ...vars }) as unknown as Env;
const HOTPAY = { HOTPAY_SECRET: 's', HOTPAY_NOTIFY_PASSWORD: 'h' };

test('config: valid HotPay/ShipX/Resend → real providers, empty values = missing', () => {
  const c = loadConfig(env({ ...HOTPAY, SHIPX_TOKEN: 't', SHIPX_ORG_ID: '1', SHIPX_PARCEL: 'medium', RESEND_API_KEY: 'r', MAIL_FROM: 'a <a@b.pl>', SHOP_EMAIL: 'shop@b.pl', SANDBOX: '1' }));
  assert.equal(c.payments.kind, 'hotpay');
  assert.equal(c.payments.kind === 'hotpay' && c.payments.config.apiKey, undefined, 'API key optional');
  assert.equal(c.shipping.kind === 'shipx' && c.shipping.config.parcelTemplate, 'medium');
  assert.equal(c.email.kind, 'resend');
  assert.deepEqual(c.issues, []);
  assert.deepEqual(loadConfig(env({ ...HOTPAY, HOTPAY_NOTIFY_PASSWORD: '   ' })).payments, { kind: 'missing', missing: ['HOTPAY_NOTIFY_PASSWORD'] });
  assert.ok(checkPrerequisites(c).warnings.some((w) => w.includes('HOTPAY_API_KEY')));
});

test('config: invalid values ignored with a description; missing HotPay keys block orders', () => {
  const c = loadConfig(env({ HOTPAY_SECRET: 's', SHIPX_TOKEN: 't', SHIPX_ORG_ID: '1', SHIPX_PARCEL: 'tiny', SHOP_EMAIL: 'not-an-email', ADMIN_PASSWORD: 'short' }));
  assert.deepEqual(c.payments, { kind: 'missing', missing: ['HOTPAY_NOTIFY_PASSWORD'] });
  assert.equal(c.shipping.kind === 'shipx' && c.shipping.config.parcelTemplate, 'small', 'invalid value → default');
  assert.equal(c.shopEmail, undefined);
  assert.deepEqual(c.issues.map((i) => i.split(':')[0]).sort(), ['SHIPX_PARCEL', 'SHOP_EMAIL']);
  const r = checkPrerequisites(c);
  assert.equal(r.passed, false);
  assert.ok(r.warnings.some((w) => w.includes('SHIPX_PARCEL')));
  assert.equal(c.admin.kind, 'disabled', 'outside the sandbox without ADMIN_AUTH_MODE the panel is disabled, not protected by a weak password');
  const disabledReason = c.admin.kind === 'disabled' ? c.admin.reason : '';
  assert.match(disabledReason, /^ADMIN_AUTH_MODE /, 'disabled because ADMIN_AUTH_MODE is not set');
  assert.ok(r.warnings.some((w) => w.includes(disabledReason)));
});

test('provider contract: unexpected response shape → ProviderError with a list of mismatches', () => {
  const schema = z.object({ id: z.string() });
  assert.deepEqual(expectResponse('x', 'send', { ok: true, status: 200, json: { id: 'a' } }, schema), { id: 'a' });
  assert.throws(
    () => expectResponse('x', 'send', { ok: true, status: 200, json: { id: 5 } }, schema),
    (e: unknown) => e instanceof ProviderError && JSON.stringify(e.details).includes('id: '),
  );
  assert.throws(
    () => expectResponse('shipx', 'create', { ok: false, status: 422, json: { error: 'validation_failed', details: {} } }, schema),
    (e: unknown) => e instanceof ProviderError && /HTTP 422 validation_failed/.test(e.message),
    'provider message in the error text (goes into the shop email)',
  );
});

test('build contract: catalog and config validated by a schema', async () => {
  const ok = new CatalogService(assets(), 'https://x');
  assert.deepEqual(await ok.catalog(), CATALOG);
  assert.deepEqual(await ok.config(), CONFIG);
  const broken = new CatalogService(assets({ rose: ['Rose', '40 PLN', 2, '/x/'] } as never), 'https://x');
  await assert.rejects(broken.catalog(), /catalog\.json/);
});
