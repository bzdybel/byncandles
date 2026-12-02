/** Payment port: HotPay in production, noop locally (MOCK_PAYMENTS=1). */

export interface RegisterPaymentInput {
  sessionId: string;
  amount: number; // grosze (minor units)
  description: string;
  email: string;
  client: string;
  phone: string;
  urlReturn: string;
  /** Notification URL - for providers that accept it per transaction (HotPay: set in the service panel). */
  urlStatus: string;
}

/** Payment notification after signature verification, in a provider-independent form. */
export interface PaymentNotification {
  sessionId: string;
  reference: string; // payment identifier at the provider
  amount: number;
  currency: string;
}

/**
 * `dedupeKey`: identity of a signed notification (HotPay: `hotpay:` + the signature computed by the Worker) - the same
 * notification sent a second time has the same key and is neither processed nor stored again.
 */
export type ParsedNotification =
  /** Valid signature, payment accepted. */
  | { valid: true; paid: true; notification: PaymentNotification; dedupeKey?: string }
  /** Valid signature, but not a payment (e.g. HotPay PENDING / FAILURE) - we record it, we do not mark as paid. */
  | { valid: true; paid: false; sessionId: string; reference: string; providerStatus: string; dedupeKey?: string }
  | { valid: false; reason: string; sessionId?: string; reference?: string };

/** The order (sessionId) and payment (reference) the notification refers to - also for rejected ones. */
export function notificationIds(p: ParsedNotification): { sessionId?: string; reference?: string } {
  if (p.valid && p.paid) return { sessionId: p.notification.sessionId, reference: p.notification.reference };
  return { sessionId: p.sessionId, reference: p.reference };
}

export type ProviderPaymentState =
  | { state: 'unpaid'; providerStatus: unknown }
  | { state: 'paid_unverified' | 'paid'; reference: string; amount: number; providerStatus: unknown };

export interface PaymentProvider {
  readonly name: string;
  /** Returns the URL we redirect the customer to. */
  register(input: RegisterPaymentInput): Promise<{ redirectUrl: string }>;
  /** Verifies the signature of the raw notification - without it anyone could "pay" for an order. */
  parseNotification(rawBody: string): Promise<ParsedNotification>;
  /** Raw notification without secrets - for storing in the database (webhook_events). */
  redact?(rawBody: string): string;
  /** Confirms the transaction with the provider, if it requires that (HotPay: no). */
  verify(n: PaymentNotification): Promise<void>;
  /** Transaction status at the provider - the scheduled job catches lost notifications. */
  status(sessionId: string): Promise<ProviderPaymentState>;
}
