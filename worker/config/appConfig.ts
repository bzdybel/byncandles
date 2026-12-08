/**
 * The single interpretation of environment variables (Zod schema): which provider (real / noop / missing) and with
 * which settings. Used by: adapter selection (services/init.ts) and the configuration check (prerequisites.ts).
 *
 * An invalid value (e.g. SHIPX_PARCEL "tiny", SHOP_EMAIL "abc") is treated as missing and goes to
 * `issues` - prerequisites will show it in the logs, and missing HotPay keys will stop accepting orders.
 */
import * as z from 'zod/mini';
import { parsePromoCodes, type PromoCodes } from '../domain/promo.ts';
import type { HotPayConfig } from '../payments/HotPayProvider.ts';
import type { ShipXConfig } from '../shipping/ShipXProvider.ts';
import type { Env } from './env.ts';

/** Empty / whitespace only = missing. */
const text = z.pipe(z.optional(z.string()), z.transform((v) => v?.trim() || undefined));
const flag = z.pipe(text, z.transform((v) => v === '1' || v === 'true'));

export const PARCEL_TEMPLATES = ['small', 'medium', 'large'] as const;
export const SENDING_METHODS = ['parcel_locker', 'dispatch_order', 'pop'] as const;
/**
 * Admin password outside the sandbox (fallback mode without Cloudflare Access): generated, not made up -
 * e.g. `openssl rand -base64 32`. Security relies on the password's entropy, not on request limits
 * (Cloudflare limits count per location, so they are not global).
 */
export const MIN_ADMIN_PASSWORD = 32;
const ADMIN_AUTH_MODES = ['access', 'password'] as const;

export const envSchema = z.object({
  SITE_URL: z.pipe(text, z.optional(z.url())),
  SANDBOX: flag,
  MOCK_PAYMENTS: flag,
  MOCK_INPOST: flag,
  MOCK_EMAIL: flag,
  HOTPAY_SECRET: text,
  HOTPAY_NOTIFY_PASSWORD: text,
  HOTPAY_API_KEY: text,
  SHIPX_TOKEN: text,
  SHIPX_ORG_ID: text,
  SHIPX_PARCEL: z.pipe(text, z.optional(z.enum(PARCEL_TEMPLATES))),
  SHIPX_SENDING_METHOD: z.pipe(text, z.optional(z.enum(SENDING_METHODS))),
  RESEND_API_KEY: text,
  MAIL_FROM: text,
  SHOP_EMAIL: z.pipe(text, z.optional(z.email())),
  ADMIN_PASSWORD: text,
  ADMIN_AUTH_MODE: z.pipe(text, z.optional(z.enum(ADMIN_AUTH_MODES))),
  ACCESS_TEAM_DOMAIN: z.pipe(text, z.optional(z.url())),
  ACCESS_AUD: text,
  ADMIN_EMAILS: text,
  TURNSTILE_SECRET: text,
  CLIENT_HASH_SALT: text,
  PROMO_CODES: text,
});
type ParsedEnv = z.infer<typeof envSchema>;

export type PaymentsConfig = { kind: 'noop' } | { kind: 'hotpay'; config: HotPayConfig } | { kind: 'missing'; missing: string[] };
export type ShippingConfig = { kind: 'noop' } | { kind: 'shipx'; config: ShipXConfig } | { kind: 'disabled' };
export type EmailConfig = { kind: 'noop' } | { kind: 'resend'; apiKey: string; from: string } | { kind: 'disabled' };
/**
 * Access to /api/admin/*:
 * - `access`: Cloudflare Access in front of the Worker + JWT verification in the Worker (security/AccessJwt.ts) and the ADMIN_EMAILS list;
 *   no password is checked at all then - there is nothing to guess;
 * - `password`: Basic auth with ADMIN_PASSWORD (outside the sandbox only a strong, generated password);
 * - `disabled`: the panel responds 503 (e.g. incomplete Access configuration - never a silent fallback to password).
 */
export type AdminAuthConfig =
  | { kind: 'access'; teamDomain: string; aud: string; allowed: string[] }
  | { kind: 'password'; password: string }
  | { kind: 'disabled'; reason: string };

export interface AppConfig {
  sandbox: boolean;
  siteUrl?: string;
  payments: PaymentsConfig;
  shipping: ShippingConfig;
  email: EmailConfig;
  /** Check the parcel locker code against the public InPost API (disabled with MOCK_INPOST). */
  validatePoints: boolean;
  shopEmail?: string;
  admin: AdminAuthConfig;
  turnstileSecret?: string;
  clientHashSalt: string;
  /** Promo codes (normalized code → rule); empty = the code field always answers "unknown code". */
  promoCodes: PromoCodes;
  /** Invalid variable values (ignored), e.g. "SHIPX_PARCEL: Invalid option". */
  issues: string[];
}

/** Parses env; variables with an invalid value are treated as unset and a description of the problem is returned. */
function parseEnv(env: Env): { values: ParsedEnv; issues: string[] } {
  const raw: Record<string, unknown> = { ...env };
  const first = z.safeParse(envSchema, raw);
  if (first.success) return { values: first.data, issues: [] };
  const issues = first.error.issues.map((i) => `${String(i.path[0])}: ${i.message}`);
  for (const i of first.error.issues) delete raw[String(i.path[0])];
  return { values: z.parse(envSchema, raw), issues };
}

function payments(e: ParsedEnv): PaymentsConfig {
  if (e.MOCK_PAYMENTS) return { kind: 'noop' };
  const required = { HOTPAY_SECRET: e.HOTPAY_SECRET, HOTPAY_NOTIFY_PASSWORD: e.HOTPAY_NOTIFY_PASSWORD };
  const missing = Object.entries(required).filter(([, v]) => v === undefined).map(([k]) => k);
  if (missing.length) return { kind: 'missing', missing };
  return { kind: 'hotpay', config: { secret: e.HOTPAY_SECRET!, notifyPassword: e.HOTPAY_NOTIFY_PASSWORD!, apiKey: e.HOTPAY_API_KEY } };
}

function shipping(e: ParsedEnv, sandbox: boolean): ShippingConfig {
  if (e.MOCK_INPOST) return { kind: 'noop' };
  if (!e.SHIPX_TOKEN || !e.SHIPX_ORG_ID) return { kind: 'disabled' };
  return {
    kind: 'shipx',
    config: { token: e.SHIPX_TOKEN, organizationId: e.SHIPX_ORG_ID, sandbox, parcelTemplate: e.SHIPX_PARCEL ?? 'small', sendingMethod: e.SHIPX_SENDING_METHOD ?? 'parcel_locker' },
  };
}

function email(e: ParsedEnv): EmailConfig {
  if (e.MOCK_EMAIL) return { kind: 'noop' };
  return e.RESEND_API_KEY && e.MAIL_FROM ? { kind: 'resend', apiKey: e.RESEND_API_KEY, from: e.MAIL_FROM } : { kind: 'disabled' };
}

/** Strong password: at least MIN_ADMIN_PASSWORD characters and at least 3 character classes (lowercase, uppercase, digits, other). */
export function isStrongAdminPassword(p: string): boolean {
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^a-zA-Z0-9]/].filter((r) => r.test(p)).length;
  return p.length >= MIN_ADMIN_PASSWORD && classes >= 3;
}

/**
 * Admin panel mode. Outside the sandbox ADMIN_AUTH_MODE must be set explicitly - a branch preview with different variables
 * or a lost variable must not silently switch the panel from Access to password.
 */
function adminAuth(e: ParsedEnv): AdminAuthConfig {
  const access = { ACCESS_TEAM_DOMAIN: e.ACCESS_TEAM_DOMAIN, ACCESS_AUD: e.ACCESS_AUD, ADMIN_EMAILS: e.ADMIN_EMAILS };
  const anyAccess = Object.values(access).some((v) => v !== undefined);
  const mode = e.ADMIN_AUTH_MODE ?? (e.SANDBOX ? (anyAccess ? 'access' : 'password') : undefined);
  if (!mode) return { kind: 'disabled', reason: 'ADMIN_AUTH_MODE is not set (required outside SANDBOX=1: access or password)' };

  if (mode === 'access') {
    const missing = Object.entries(access).filter(([, v]) => v === undefined).map(([k]) => k);
    if (missing.length) return { kind: 'disabled', reason: `Cloudflare Access: missing ${missing.join(', ')}` };
    const team = new URL(e.ACCESS_TEAM_DOMAIN!);
    if (team.protocol !== 'https:') return { kind: 'disabled', reason: 'ACCESS_TEAM_DOMAIN must start with https://' };
    const allowed = e.ADMIN_EMAILS!.split(/[\s,]+/).map((a) => a.toLowerCase()).filter(Boolean);
    return { kind: 'access', teamDomain: team.origin, aud: e.ACCESS_AUD!, allowed };
  }

  if (!e.ADMIN_PASSWORD) return { kind: 'disabled', reason: 'ADMIN_PASSWORD is empty' };
  if (!e.SANDBOX && !isStrongAdminPassword(e.ADMIN_PASSWORD))
    return { kind: 'disabled', reason: `ADMIN_PASSWORD too weak (min. ${MIN_ADMIN_PASSWORD} characters, 3 character classes; generate one: openssl rand -base64 32)` };
  return { kind: 'password', password: e.ADMIN_PASSWORD };
}

/** Fixed salt when CLIENT_HASH_SALT is not set - the hash never leaves the database anyway. */
const DEFAULT_SALT = 'byncandles-client';

/**
 * Mock adapters only in the sandbox: MOCK_PAYMENTS in production would mean orders paid with a single
 * request without any money (and real shipments). Outside SANDBOX=1 the MOCK_* flags are ignored with a warning.
 */
function enforceSandbox(e: ParsedEnv, issues: string[]): ParsedEnv {
  if (e.SANDBOX) return e;
  const mocks = (['MOCK_PAYMENTS', 'MOCK_INPOST', 'MOCK_EMAIL'] as const).filter((k) => e[k]);
  for (const k of mocks) issues.push(`${k}: only allowed with SANDBOX=1 - ignored`);
  return { ...e, MOCK_PAYMENTS: false, MOCK_INPOST: false, MOCK_EMAIL: false };
}

/** Invalid PROMO_CODES = no codes (reported in issues) - orders keep working, only the codes do not. */
function promoCodes(e: ParsedEnv, issues: string[]): PromoCodes {
  if (!e.PROMO_CODES) return new Map();
  try {
    return parsePromoCodes(e.PROMO_CODES);
  } catch (err) {
    issues.push(`PROMO_CODES: ${(err as Error).message} - ignored`);
    return new Map();
  }
}

export function loadConfig(env: Env): AppConfig {
  const parsed = parseEnv(env);
  const issues = parsed.issues;
  const e = enforceSandbox(parsed.values, issues);
  return {
    sandbox: e.SANDBOX,
    siteUrl: e.SITE_URL,
    payments: payments(e),
    shipping: shipping(e, e.SANDBOX),
    email: email(e),
    validatePoints: !e.MOCK_INPOST,
    shopEmail: e.SHOP_EMAIL,
    admin: adminAuth(e),
    turnstileSecret: e.TURNSTILE_SECRET,
    clientHashSalt: e.CLIENT_HASH_SALT ?? DEFAULT_SALT,
    promoCodes: promoCodes(e, issues),
    issues,
  };
}
