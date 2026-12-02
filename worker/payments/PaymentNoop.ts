/**
 * Mock payments for local development (MOCK_PAYMENTS=1): instead of the HotPay gateway the customer lands on
 * /api/dev/payments/:id/complete, which sends a notification along the same path as the real HotPay
 * (webhook → record in webhook_events → payment → shipment → emails).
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
 * No provider configured (e.g. HotPay keys removed): every operation is rejected. NOT noop - noop accepts
 * unsigned notifications, so as a "fallback" it would allow paying existing orders with a single request.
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
