/**
 * „Nie jestem robotem” przed rezerwacją sztuk - jedyna ochrona przed botami zmieniającymi IP
 * (limit per IP i limit nieopłaconych rezerwacji tego nie zatrzymają). Wzorzec z lavirant-vc: port + noop.
 *
 * Cloudflare Turnstile: https://developers.cloudflare.com/turnstile/get-started/server-side-validation/
 * - token jednorazowy, ważny 300 s (ponowne użycie → `timeout-or-duplicate`);
 * - poza sandboxem sprawdzamy też `action` (widżet formularza ma data-action="order") i `hostname` (adres, z którego
 *   przyszło żądanie) - token wygenerowany na innej stronie albo dla innego widżetu nie przejdzie;
 * - chwilowa awaria siteverify: jedna ponowna próba z tym samym `idempotency_key`, potem zamówienie przechodzi
 *   (z ostrzeżeniem w logach) - nie blokujemy sprzedaży przez cudzą awarię; pozostałe limity nadal działają.
 */
import * as z from 'zod/mini';
import type { LoggerPort } from '../utils/logger.ts';
import { callProvider, defaultFetch } from '../utils/providerHttp.ts';

export interface CaptchaVerifier {
  readonly name: string;
  /**
   * @param hostname adres, na którym klient rozwiązał wyzwanie (host żądania)
   * @returns null = poprawny; tekst = powód odrzucenia
   */
  verify(token: unknown, ip: string, hostname: string): Promise<string | null>;
}

/** Akcja widżetu na formularzu zamówienia (src/pages/zamowienie.astro → data-action). */
export const CAPTCHA_ACTION = 'order';
export const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

const siteverifyResponse = z.object({
  success: z.boolean(),
  'error-codes': z.optional(z.array(z.string())),
  action: z.optional(z.string()),
  hostname: z.optional(z.string()),
});
const TOKEN_MAX = 2048; // limit Turnstile

export class TurnstileVerifier implements CaptchaVerifier {
  readonly name = 'turnstile';
  private readonly secret: string;
  private readonly logger: LoggerPort;
  private readonly fetchFn: typeof fetch;
  /** Sprawdzanie action i hostname - wyłączone w sandboxie (klucze testowe Turnstile zwracają inne wartości). */
  private readonly strict: boolean;

  constructor(secret: string, logger: LoggerPort, opts: { strict?: boolean; fetchFn?: typeof fetch } = {}) {
    this.secret = secret;
    this.logger = logger;
    this.fetchFn = opts.fetchFn ?? defaultFetch;
    this.strict = opts.strict ?? true;
  }

  async verify(token: unknown, ip: string, hostname: string): Promise<string | null> {
    if (typeof token !== 'string' || !token || token.length > TOKEN_MAX) return 'missing-input-response';
    const body = JSON.stringify({ secret: this.secret, response: token, remoteip: ip, idempotency_key: crypto.randomUUID() });
    let lastError: unknown;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const res = await callProvider(this.name, SITEVERIFY_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }, this.fetchFn, 5_000);
        const parsed = z.safeParse(siteverifyResponse, res.json);
        if (!parsed.success) throw new Error(`unexpected response HTTP ${res.status}`);
        const r = parsed.data;
        if (!r.success) {
          const codes = r['error-codes'] ?? [];
          if (codes.includes('internal-error') && attempt === 1) continue;
          return codes.join(',') || 'rejected';
        }
        if (this.strict && r.action !== CAPTCHA_ACTION) return 'action-mismatch';
        if (this.strict && r.hostname !== hostname) return 'hostname-mismatch';
        return null;
      } catch (error) {
        lastError = error;
      }
    }
    this.logger.warn({ message: 'Captcha verification unavailable - allowing request', error: lastError });
    return null;
  }
}

/** Bez TURNSTILE_SECRET (lokalnie, testy) - każde żądanie przechodzi. */
export const CaptchaNoop: CaptchaVerifier = { name: 'noop', verify: async () => null };
