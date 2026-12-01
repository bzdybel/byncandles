/**
 * Środowisko Workera: wiązania z wrangler.jsonc, zmienne (`vars`) i sekrety (`npx wrangler secret put NAZWA`).
 * Lokalnie: plik `.dev.vars` (wzór: `.dev.vars.example`).
 */
import type { D1Database, Fetcher } from '../storage/d1.ts';

export interface Env {
  ASSETS: Fetcher;
  DB: D1Database;

  /** Adres strony do linków w e-mailach wysyłanych przez cron (w żądaniach bierzemy go z adresu żądania). */
  SITE_URL?: string;

  /** "1" = sandbox ShipX i zgoda na adaptery MOCK_* (HotPay nie ma sandboxa - płatności testuj z MOCK_PAYMENTS). */
  SANDBOX?: string;
  /** "1" = adaptery noop (lokalny rozwój bez kont u dostawców). Na produkcji niedozwolone - patrz prerequisites. */
  MOCK_PAYMENTS?: string;
  MOCK_INPOST?: string;
  MOCK_EMAIL?: string;

  // HotPay - panel → Usługi (przelewy) → ustawienia usługi
  HOTPAY_SECRET?: string; // „Sekret” usługi
  HOTPAY_NOTIFY_PASSWORD?: string; // „Hasło notyfikacji” usługi (adres notyfikacji: https://<domena>/api/payments/webhook)
  HOTPAY_API_KEY?: string; // opcjonalnie: klucz API konta (hotpay.pl/profil) - sprawdzanie stanu płatności

  // InPost ShipX - Manager Paczek → Moje konto → API
  SHIPX_TOKEN?: string;
  SHIPX_ORG_ID?: string;
  /** Gabaryt: small (A), medium (B), large (C). Domyślnie small. */
  SHIPX_PARCEL?: string;
  /** Jak sklep nadaje: parcel_locker (w paczkomacie), dispatch_order (kurier odbiera), pop (punkt). */
  SHIPX_SENDING_METHOD?: string;

  // Resend - e-maile
  RESEND_API_KEY?: string;
  /** Nadawca w zweryfikowanej domenie, np. "by N. candles <zamowienia@byncandles.pl>". */
  MAIL_FROM?: string;
  /** Skrzynka sklepu - powiadomienia o zamówieniach i adres Reply-To dla klientów. */
  SHOP_EMAIL?: string;

  /**
   * Dostęp do /api/admin/*: "access" (Cloudflare Access, zalecany) albo "password" (Basic auth ADMIN_PASSWORD).
   * Poza SANDBOX=1 wymagany jawnie - bez niego panel odpowiada 503.
   */
  ADMIN_AUTH_MODE?: string;
  /** Hasło do /api/admin/* w trybie "password" (Basic auth, użytkownik dowolny). Poza sandboxem: min. 32 znaki, wygenerowane. */
  ADMIN_PASSWORD?: string;
  /** Tryb "access": domena zespołu Zero Trust, np. https://byncandles.cloudflareaccess.com */
  ACCESS_TEAM_DOMAIN?: string;
  /** Tryb "access": „Application Audience (AUD) Tag” aplikacji Access chroniącej /api/admin/*. */
  ACCESS_AUD?: string;
  /** Tryb "access": e-maile (albo Client ID tokenów usług) wpuszczane do panelu, rozdzielone przecinkami. */
  ADMIN_EMAILS?: string;

  /** Sekret Cloudflare Turnstile („nie jestem robotem”). Klucz strony: zmienna buildu PUBLIC_TURNSTILE_SITE_KEY. */
  TURNSTILE_SECRET?: string;
  /** Sól skrótu IP klienta (limit nieopłaconych rezerwacji). Bez niej - stała domyślna. */
  CLIENT_HASH_SALT?: string;

  /** Cloudflare Rate Limiting (wrangler.jsonc → ratelimits). Brak wiązania = bez limitu (np. testy). */
  RATE_LIMITER?: RateLimiter;
  /** Łagodniejszy limit dla odczytów (/katalog.json, status zamówienia). */
  READ_LIMITER?: RateLimiter;
  /**
   * Nieudane logowania hasłem do panelu, per źródło (IPv4 / IPv6 /56). Liczone tylko po błędnym haśle, więc poprawne
   * hasło nigdy nie jest blokowane. To higiena (mniej śmieci w logach), nie zabezpieczenie - tym jest entropia hasła.
   */
  ADMIN_FAIL_LIMITER?: RateLimiter;
}

export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

