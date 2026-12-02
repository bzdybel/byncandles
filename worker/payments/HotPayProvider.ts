/**
 * HotPay. Dokumentacja: https://dokumentacja.hotpay.pl/ (przelewy_api, notyfikacje).
 *
 * - Płatność: POST multipart na https://platnosc.hotpay.pl/ z TYP=INIT → JSON { STATUS, URL } (adres bramki).
 * - Powiadomienie: POST multipart na adres notyfikacji ustawiony W PANELU usługi HotPay (nie per transakcja):
 *   https://<domena>/api/payments/webhook. Handler zamienia formularz na JSON (utils/http.ts → formToJson).
 * - Podpisy: SHA-256 (hex) z pól sklejonych „;”, z hasłem notyfikacji (ustawienia usługi) i sekretem usługi.
 * - Brak kroku „verify” jak w P24 - wpłatę potwierdza podpisane powiadomienie ze STATUS=SUCCESS.
 * - Stan transakcji (cron, strona powrotu): „API konta” - tylko z HOTPAY_API_KEY; bez niego polegamy na powiadomieniach.
 * - HotPay nie ma sandboxa - testy lokalne: MOCK_PAYMENTS=1.
 */
import * as z from 'zod/mini';
import { safeEqual } from '../utils/http.ts';
import { callProvider, defaultFetch, expectResponse } from '../utils/providerHttp.ts';
import type { ParsedNotification, PaymentNotification, PaymentProvider, ProviderPaymentState, RegisterPaymentInput } from './PaymentProvider.ts';

export interface HotPayConfig {
  /** SEKRET usługi z panelu HotPay (identyfikuje usługę). */
  secret: string;
  /** Hasło notyfikacji z ustawień usługi - składnik podpisów, nigdy nie wysyłane. */
  notifyPassword: string;
  /** Klucz API konta (hotpay.pl/profil) - opcjonalny, włącza sprawdzanie stanu transakcji. */
  apiKey?: string;
}

export const HOTPAY_PAY_URL = 'https://platnosc.hotpay.pl/';
/** „API konta” - pobieranie transakcji. Ścieżka wg dokumentacji; przed włączeniem HOTPAY_API_KEY potwierdź ją w HotPay. */
export const HOTPAY_TRANSACTIONS_URL = 'https://api.hotpay.pl/KONTO/PRZELEW/';

async function sha256(text: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Podpis HotPay: SHA-256 z wartości w ustalonej kolejności, separator „;”. */
export const hotpayHash = (parts: string[]) => sha256(parts.join(';'));

/** Minor → „54.99” (liczby całkowite - bez błędów zaokrągleń). */
export const toHotPayAmount = (minor: number) => `${Math.floor(minor / 100)}.${String(minor % 100).padStart(2, '0')}`;

/** „54.99” / „54,9” / „54” → grosze; niepoprawny format → undefined. */
export function fromHotPayAmount(amount: string): number | undefined {
  const m = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(amount.trim());
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '0').padEnd(2, '0')) : undefined;
}

const str = z.pipe(z.union([z.string(), z.number()]), z.transform((v) => String(v)));

/** Powiadomienie (pola formularza). SECURE jest w wariancie „z walidacją” - wtedy wchodzi do podpisu. */
const notificationSchema = z.object({
  KWOTA: str,
  ID_PLATNOSCI: str,
  ID_ZAMOWIENIA: str,
  STATUS: z.string(),
  SECURE: z.optional(str),
  SEKRET: z.string(),
  HASH: z.string(),
});
const looseIds = z.object({ ID_ZAMOWIENIA: z.catch(z.optional(str), undefined), ID_PLATNOSCI: z.catch(z.optional(str), undefined) });

const initResponse = z.object({ STATUS: z.literal(true), URL: z.url() });
const transactionsResponse = z.object({
  STATUS: z.boolean(),
  WIADOMOSC: z.optional(z.string()),
  TRANSAKCJE: z.optional(z.array(z.object({ ID_PLATNOSCI: str, KWOTA: str, STATUS: z.string() }))),
});

/** STATUS powiadomienia / transakcji: SUCCESS opłacona, PENDING w toku, FAILURE odrzucona. */
const PAID = 'SUCCESS';

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return f;
};

export class HotPayProvider implements PaymentProvider {
  readonly name = 'hotpay';
  private readonly cfg: HotPayConfig;
  private readonly fetchFn: typeof fetch;

  constructor(cfg: HotPayConfig, fetchFn: typeof fetch = defaultFetch) {
    this.cfg = cfg;
    this.fetchFn = fetchFn;
  }

  async register(input: RegisterPaymentInput): Promise<{ redirectUrl: string }> {
    const { secret, notifyPassword } = this.cfg;
    const fields = {
      SEKRET: secret,
      KWOTA: toHotPayAmount(input.amount),
      NAZWA_USLUGI: input.description,
      ADRES_WWW: input.urlReturn,
      ID_ZAMOWIENIA: input.sessionId,
      EMAIL: input.email,
      DANE_OSOBOWE: input.client,
      TYP: 'INIT',
    };
    const HASH = await hotpayHash([notifyPassword, fields.KWOTA, fields.NAZWA_USLUGI, fields.ADRES_WWW, fields.ID_ZAMOWIENIA, secret]);
    const res = await callProvider(this.name, HOTPAY_PAY_URL, { method: 'POST', body: form({ ...fields, HASH }) }, this.fetchFn);
    return { redirectUrl: expectResponse(this.name, 'init', res, initResponse).URL };
  }

  async parseNotification(rawBody: string): Promise<ParsedNotification> {
    let json: unknown;
    try {
      json = JSON.parse(rawBody);
    } catch {
      return { valid: false, reason: 'invalid_payload' };
    }
    const ids = z.safeParse(looseIds, json);
    const sessionId = ids.success ? ids.data.ID_ZAMOWIENIA : undefined;
    const reference = ids.success ? ids.data.ID_PLATNOSCI : undefined;
    const rejected = (reason: string): ParsedNotification => ({ valid: false, reason, sessionId, reference });

    const parsed = z.safeParse(notificationSchema, json);
    if (!parsed.success) return rejected('invalid_payload');
    const n = parsed.data;
    if (!safeEqual(n.SEKRET, this.cfg.secret)) return rejected('service_mismatch');
    const parts = [this.cfg.notifyPassword, n.KWOTA, n.ID_PLATNOSCI, n.ID_ZAMOWIENIA, n.STATUS, ...(n.SECURE !== undefined ? [n.SECURE] : []), n.SEKRET];
    const expected = await hotpayHash(parts);
    if (!safeEqual(expected, n.HASH.toLowerCase())) return rejected('bad_signature');
    // Klucz z podpisu policzonego przez nas (nie z przysłanego pola): obejmuje wszystkie podpisane pola.
    const dedupeKey = `${this.name}:${expected}`;

    if (n.STATUS !== PAID) return { valid: true, paid: false, sessionId: n.ID_ZAMOWIENIA, reference: n.ID_PLATNOSCI, providerStatus: n.STATUS, dedupeKey };
    const amount = fromHotPayAmount(n.KWOTA);
    if (amount === undefined) return rejected('invalid_amount');
    return { valid: true, paid: true, notification: { sessionId: n.ID_ZAMOWIENIA, reference: n.ID_PLATNOSCI, amount, currency: 'PLN' }, dedupeKey };
  }

  /** Powiadomienie zawiera SEKRET usługi - do bazy (webhook_events) trafia bez niego. */
  redact(rawBody: string): string {
    try {
      const json = JSON.parse(rawBody) as Record<string, unknown>;
      if (json && typeof json === 'object' && 'SEKRET' in json) return JSON.stringify({ ...json, SEKRET: '[ukryty]' });
    } catch {
      /* nie-JSON zapisujemy bez zmian - i tak nie przeszedł parsowania */
    }
    return rawBody;
  }

  /** HotPay nie ma osobnego potwierdzenia transakcji - podpisane powiadomienie SUCCESS jest ostateczne. */
  async verify(_n: PaymentNotification): Promise<void> {}

  async status(sessionId: string): Promise<ProviderPaymentState> {
    if (!this.cfg.apiKey) return { state: 'unpaid', providerStatus: 'status_api_disabled' };
    const body = form({ API_KEY: this.cfg.apiKey, USLUGA: this.cfg.secret, ID_ZAMOWIENIA: sessionId });
    const res = await callProvider(this.name, HOTPAY_TRANSACTIONS_URL, { method: 'POST', body }, this.fetchFn);
    const d = expectResponse(this.name, 'transactions', res, transactionsResponse);
    // STATUS=false: zapytanie nieudane (np. brak transakcji - klient nie wszedł do płatności).
    const paid = d.STATUS ? d.TRANSAKCJE?.find((t) => t.STATUS === PAID) : undefined;
    const amount = paid && fromHotPayAmount(paid.KWOTA);
    if (!paid || amount === undefined) return { state: 'unpaid', providerStatus: d.TRANSAKCJE?.map((t) => t.STATUS) ?? d.WIADOMOSC ?? d.STATUS };
    return { state: 'paid', reference: paid.ID_PLATNOSCI, amount, providerStatus: paid.STATUS };
  }
}
