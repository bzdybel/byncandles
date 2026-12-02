/** Port płatności: HotPay na produkcji, noop lokalnie (MOCK_PAYMENTS=1). */

export interface RegisterPaymentInput {
  sessionId: string;
  amount: number; // grosze
  description: string;
  email: string;
  client: string;
  phone: string;
  urlReturn: string;
  /** Adres powiadomień - dostawcy, którzy przyjmują go per transakcja (HotPay: ustawiany w panelu usługi). */
  urlStatus: string;
}

/** Powiadomienie o wpłacie po sprawdzeniu podpisu, w formie niezależnej od dostawcy. */
export interface PaymentNotification {
  sessionId: string;
  reference: string; // identyfikator płatności u dostawcy
  amount: number;
  currency: string;
}

/**
 * `dedupeKey`: tożsamość podpisanego powiadomienia (HotPay: `hotpay:` + podpis policzony przez Workera) - to samo
 * powiadomienie wysłane drugi raz ma ten sam klucz i nie jest przetwarzane ani zapisywane ponownie.
 */
export type ParsedNotification =
  /** Podpis poprawny, wpłata przyjęta. */
  | { valid: true; paid: true; notification: PaymentNotification; dedupeKey?: string }
  /** Podpis poprawny, ale to nie wpłata (np. HotPay PENDING / FAILURE) - odnotowujemy, nie opłacamy. */
  | { valid: true; paid: false; sessionId: string; reference: string; providerStatus: string; dedupeKey?: string }
  | { valid: false; reason: string; sessionId?: string; reference?: string };

/** Zamówienie (sessionId) i płatność (reference), których dotyczy powiadomienie - także odrzucone. */
export function notificationIds(p: ParsedNotification): { sessionId?: string; reference?: string } {
  if (p.valid && p.paid) return { sessionId: p.notification.sessionId, reference: p.notification.reference };
  return { sessionId: p.sessionId, reference: p.reference };
}

export type ProviderPaymentState =
  | { state: 'unpaid'; providerStatus: unknown }
  | { state: 'paid_unverified' | 'paid'; reference: string; amount: number; providerStatus: unknown };

export interface PaymentProvider {
  readonly name: string;
  /** Zwraca adres, na który przekierowujemy klienta. */
  register(input: RegisterPaymentInput): Promise<{ redirectUrl: string }>;
  /** Sprawdza podpis surowego powiadomienia - bez tego każdy mógłby „opłacić” zamówienie. */
  parseNotification(rawBody: string): Promise<ParsedNotification>;
  /** Surowe powiadomienie bez sekretów - do zapisu w bazie (webhook_events). */
  redact?(rawBody: string): string;
  /** Potwierdza transakcję u dostawcy, jeśli ten tego wymaga (HotPay: nie). */
  verify(n: PaymentNotification): Promise<void>;
  /** Stan transakcji u dostawcy - zadanie cykliczne łapie zgubione powiadomienia. */
  status(sessionId: string): Promise<ProviderPaymentState>;
}
