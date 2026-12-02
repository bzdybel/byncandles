/**
 * "I am not a robot" before reserving items - the only protection against bots rotating IPs
 * (the per-IP limit and the unpaid reservation limit will not stop them). Pattern from lavirant-vc: port + noop.
 *
 * Cloudflare Turnstile: https://developers.cloudflare.com/turnstile/get-started/server-side-validation/
 * - single-use token, valid for 300 s (reuse → `timeout-or-duplicate`);
 * - outside the sandbox we also check `action` (the form widget has data-action="order") and `hostname` (the host the
 *   request came from) - a token generated on another site or for another widget will not pass;
 * - temporary siteverify outage: one retry with the same `idempotency_key`, then the order goes through
 *   (with a warning in the logs) - we do not block sales because of someone else's outage; the other limits still apply.
 */
import * as z from 'zod/mini';
import type { LoggerPort } from '../utils/logger.ts';
import { callProvider, defaultFetch } from '../utils/providerHttp.ts';

export interface CaptchaVerifier {
  readonly name: string;
  /**
   * @param hostname the host on which the client solved the challenge (request host)
   * @returns null = valid; string = rejection reason
   */
  verify(token: unknown, ip: string, hostname: string): Promise<string | null>;
}

/** Widget action on the order form (src/pages/zamowienie.astro → data-action). */
export const CAPTCHA_ACTION = 'order';
export const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

const siteverifyResponse = z.object({
  success: z.boolean(),
  'error-codes': z.optional(z.array(z.string())),
  action: z.optional(z.string()),
  hostname: z.optional(z.string()),
});
const TOKEN_MAX = 2048; // Turnstile limit

export class TurnstileVerifier implements CaptchaVerifier {
  readonly name = 'turnstile';
  private readonly secret: string;
  private readonly logger: LoggerPort;
  private readonly fetchFn: typeof fetch;
  /** Checking action and hostname - disabled in the sandbox (Turnstile test keys return different values). */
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

/** Without TURNSTILE_SECRET (locally, tests) - every request passes. */
export const CaptchaNoop: CaptchaVerifier = { name: 'noop', verify: async () => null };
