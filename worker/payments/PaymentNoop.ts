/**
 * Płatności „na niby” do lokalnego rozwoju (MOCK_PAYMENTS=1): zamiast bramki HotPay klient trafia na
 * /api/dev/payments/:id/complete, który wysyła powiadomienie tą samą ścieżką co prawdziwy HotPay
 * (webhook → zapis w webhook_events → opłacenie → przesyłka → e-maile).
 */
import * as z from 'zod/mini';
import type { ParsedNotification, PaymentNotification, PaymentProvider, ProviderPaymentState, RegisterPaymentInput } from './PaymentProvider.ts';

export const DEV_PAYMENT_PATH = '/api/dev/payments/';

const noopNotification = z.object({ sessionId: z.string(), reference: z.string(), amount: z.int(), currency: z.string() });

export class PaymentNoop implements PaymentProvider {
  readonly name = 'noop';
  private readonly origin: string;
  constructor(origin: string) {
    this.origin = origin;
  }

  async register(input: RegisterPaymentInput) {
    return { redirectUrl: `${this.origin}${DEV_PAYMENT_PATH}${input.sessionId}/complete` };
  }

  async parseNotification(rawBody: string): Promise<ParsedNotification> {
    let json: unknown;
    try {
      json = JSON.parse(rawBody);
    } catch {
      return { valid: false, reason: 'invalid_json' };
    }
    const parsed = z.safeParse(noopNotification, json);
    return parsed.success ? { valid: true, paid: true, notification: parsed.data } : { valid: false, reason: 'invalid_payload' };
  }

  async verify(_n: PaymentNotification) {}

  async status(_sessionId: string): Promise<ProviderPaymentState> {
    return { state: 'unpaid', providerStatus: 'noop' };
  }
}

/**
 * Brak skonfigurowanego dostawcy (np. usunięte klucze HotPay): każda operacja odrzucona. NIE noop - noop przyjmuje
 * powiadomienia bez podpisu, więc jako „zapas” pozwoliłby opłacić istniejące zamówienia jednym żądaniem.
 */
export class PaymentUnavailable implements PaymentProvider {
  readonly name = 'unavailable';
  async register(): Promise<never> {
    throw new Error('Payments are not configured');
  }
  async parseNotification(): Promise<ParsedNotification> {
    return { valid: false, reason: 'payments_not_configured' };
  }
  async verify(): Promise<never> {
    throw new Error('Payments are not configured');
  }
  async status(): Promise<never> {
    throw new Error('Payments are not configured');
  }
}
