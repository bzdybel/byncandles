/**
 * Worker environment: bindings from wrangler.jsonc, variables (`vars`) and secrets (`npx wrangler secret put NAME`).
 * Locally: the `.dev.vars` file (template: `.dev.vars.example`).
 */
import type { D1Database, Fetcher } from '../storage/d1.ts';

export interface Env {
  ASSETS: Fetcher;
  DB: D1Database;

  /** Site URL for links in emails sent by the cron job (in requests we take it from the request URL). */
  SITE_URL?: string;

  /** "1" = ShipX sandbox and MOCK_* adapters allowed (HotPay has no sandbox - test payments with MOCK_PAYMENTS). */
  SANDBOX?: string;
  /** "1" = noop adapters (local development without provider accounts). Not allowed in production - see prerequisites. */
  MOCK_PAYMENTS?: string;
  MOCK_INPOST?: string;
  MOCK_EMAIL?: string;

  // HotPay - panel → Services (transfers) → service settings
  HOTPAY_SECRET?: string; // the service's "Secret"
  HOTPAY_NOTIFY_PASSWORD?: string; // the service's "Notification password" (notification URL: https://<domain>/api/payments/webhook)
  HOTPAY_API_KEY?: string; // optional: account API key (hotpay.pl/profil) - payment status checks

  // InPost ShipX - Parcel Manager (Manager Paczek) → My account → API
  SHIPX_TOKEN?: string;
  SHIPX_ORG_ID?: string;
  /** Parcel size: small (A), medium (B), large (C). Defaults to small. */
  SHIPX_PARCEL?: string;
  /** How the shop sends parcels: parcel_locker (at a parcel locker), dispatch_order (courier pickup), pop (drop-off point). */
  SHIPX_SENDING_METHOD?: string;

  // Resend - emails
  RESEND_API_KEY?: string;
  /** Sender in a verified domain, e.g. "by N. candles <zamowienia@byncandles.pl>". */
  MAIL_FROM?: string;
  /** Shop mailbox - order notifications and the Reply-To address for customers. */
  SHOP_EMAIL?: string;

  /**
   * Access to /api/admin/*: "access" (Cloudflare Access, recommended) or "password" (Basic auth with ADMIN_PASSWORD).
   * Required explicitly outside SANDBOX=1 - without it the panel responds 503.
   */
  ADMIN_AUTH_MODE?: string;
  /** Password for /api/admin/* in "password" mode (Basic auth, any username). Outside the sandbox: min. 32 characters, generated. */
  ADMIN_PASSWORD?: string;
  /** "access" mode: Zero Trust team domain, e.g. https://byncandles.cloudflareaccess.com */
  ACCESS_TEAM_DOMAIN?: string;
  /** "access" mode: the "Application Audience (AUD) Tag" of the Access application protecting /api/admin/*. */
  ACCESS_AUD?: string;
  /** "access" mode: emails (or service token Client IDs) allowed into the panel, comma-separated. */
  ADMIN_EMAILS?: string;

  /** Cloudflare Turnstile secret ("I am not a robot"). Site key: build variable PUBLIC_TURNSTILE_SITE_KEY. */
  TURNSTILE_SECRET?: string;
  /** Salt for the client IP hash (unpaid reservation limit). Without it - a fixed default. */
  CLIENT_HASH_SALT?: string;
  /** Promo codes, JSON: {"CODE": {"percent": 10}} or {"CODE": {"total": 100}} (grosze) - see domain/promo.ts. A secret: the repo is public. */
  PROMO_CODES?: string;

  /** Cloudflare Rate Limiting (wrangler.jsonc → ratelimits). No binding = no limit (e.g. tests). */
  RATE_LIMITER?: RateLimiter;
  /** Looser limit for reads (/catalog.json, order status). */
  READ_LIMITER?: RateLimiter;
  /**
   * Failed password logins to the panel, per source (IPv4 / IPv6 /56). Counted only after a wrong password, so the correct
   * password is never blocked. This is hygiene (less log noise), not security - that comes from the password's entropy.
   */
  ADMIN_FAIL_LIMITER?: RateLimiter;
}

export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

