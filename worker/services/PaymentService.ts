/**
 * Płatności po stronie sklepu: obsługa powiadomienia od dostawcy, potwierdzenie wpłaty, odzyskanie
 * zgubionego powiadomienia (cron). Po pierwszym opłaceniu przekazuje zamówienie do realizacji.
 */
import { LogKey } from '../constants/logKeys.ts';
import { OrderEvent, WebhookOutcome, type WebhookOutcomeType } from '../domain/events.ts';
import { holdsStock, isAwaitingPayment, isPaidLate, OrderStatus, type Order } from '../domain/order.ts';
import { AppError } from '../errors/AppError.ts';
import { notificationIds, type ParsedNotification, type PaymentNotification, type PaymentProvider } from '../payments/PaymentProvider.ts';
import type { OrderStorage, StoredWebhook } from '../storage/OrderStorage.ts';
import type { LoggerPort } from '../utils/logger.ts';
import { isUuid, type ClockPort, type Defer } from '../utils/ports.ts';
import type { FulfillmentService } from './FulfillmentService.ts';
import type { OrderJournal } from './OrderJournal.ts';

export interface PaymentDeps {
  storage: OrderStorage;
  journal: OrderJournal;
  logger: LoggerPort;
  clock: ClockPort;
  payments: PaymentProvider;
  fulfillment: FulfillmentService;
}

/** Powtórzenia powiadomienia z wynikiem ERROR: ile razy przetwarzać ponownie i nie częściej niż co tyle. */
export const WEBHOOK_MAX_RETRIES = 10;
export const WEBHOOK_RETRY_GAP_MS = 60_000;

export class PaymentAmountMismatchError extends AppError {
  constructor() {
    super('Payment amount does not match order total', { statusCode: 400, code: 'amount_mismatch' });
  }
}

/** Wynik obsługi powiadomienia: co zapisać w webhook_events i co odpowiedzieć dostawcy. */
export interface NotificationResult {
  outcome: WebhookOutcomeType;
  /** Błąd do zwrócenia dostawcy (≠ 200 → dostawca ponowi powiadomienie). */
  error?: unknown;
}

export type CheckSource = 'cron' | 'return_page' | 'admin';

export interface ConfirmOptions {
  /** false, gdy dostawca już potwierdził wpłatę (stan „paid” odczytany z jego API). */
  verify?: boolean;
  /** Realizacja (przesyłka, e-maile) w tle - gdy klient czeka na odpowiedź. Domyślnie od razu. */
  defer?: Defer;
}

export class PaymentService {
  private readonly d: PaymentDeps;
  constructor(deps: PaymentDeps) {
    this.d = deps;
  }

  /**
   * Powiadomienie od dostawcy. Każde przyjęte przez parseNotification (poprawny podpis i treść) dotyczące istniejącego
   * zamówienia - także powtórzone - trafia do webhook_events z surową treścią, żeby dało się odtworzyć, co dokładnie
   * przyszło. Odrzucone zostają tylko w logach.
   */
  async handleNotification(raw: string): Promise<NotificationResult> {
    const { payments, storage } = this.d;
    const parsed = await payments.parseNotification(raw);
    const ids = notificationIds(parsed);
    const reference = ids.reference ?? null;

    // To samo podpisane powiadomienie drugi raz (ponowienie HotPay albo odtworzenie przez kogoś, kto je zdobył):
    // licznik w istniejącym wierszu, bez ponownego przetwarzania i bez wpisów w dzienniku.
    const dedupeKey = parsed.valid ? parsed.dedupeKey : undefined;
    const seen = dedupeKey ? await storage.findWebhook(dedupeKey) : null;
    if (dedupeKey && seen) {
      const replay = await this.replay(dedupeKey, seen, ids.sessionId);
      if (replay) return replay;
    }

    // Do bazy (webhook_events, order_events) tylko powiadomienia z poprawnym podpisem dotyczące istniejących zamówień.
    // UUID zamówienia zna każdy, kto złożył własne - gdyby wystarczał, każdy mógłby zapychać D1 i zużywać dzienny
    // limit zapisów podrobionymi powiadomieniami. Śmieci z internetu zostają w logach.
    const order = parsed.valid && isUuid(ids.sessionId) ? await storage.getById(ids.sessionId) : null;

    const result = await this.process(parsed, order, reference);
    if (order) {
      if (dedupeKey && seen) await storage.bumpWebhook(dedupeKey, this.d.clock.now(), result.outcome);
      else await this.recordWebhook(payments.redact?.(raw) ?? raw, order, reference, parsed.valid, result.outcome, dedupeKey);
    }
    return result;
  }

  /**
   * Powtórzenie zapisanego powiadomienia. Obsłużone (ACCEPTED / DUPLICATE / IGNORED) → 200 bez przetwarzania.
   * ERROR (np. chwilowa awaria D1) przetwarzamy ponownie, ale najwyżej co WEBHOOK_RETRY_GAP_MS i WEBHOOK_MAX_RETRIES razy -
   * potem 200, żeby dostawca przestał ponawiać; wpłatę dokończy cron (HOTPAY_API_KEY) albo panel (check-payment).
   * @returns odpowiedź albo null = przetwórz ponownie
   */
  private async replay(dedupeKey: string, seen: StoredWebhook, sessionId?: string): Promise<NotificationResult | null> {
    const { storage, clock, logger } = this.d;
    const now = clock.now();
    if (seen.outcome !== WebhookOutcome.ERROR) {
      await storage.bumpWebhook(dedupeKey, now);
      return { outcome: seen.outcome };
    }
    if (seen.repeatCount >= WEBHOOK_MAX_RETRIES) {
      await storage.bumpWebhook(dedupeKey, now);
      if (seen.repeatCount === WEBHOOK_MAX_RETRIES) {
        logger.error({ message: 'Webhook keeps failing - stopped reprocessing', metadata: { [LogKey.ORDER_ID]: sessionId, attempts: seen.repeatCount } });
      }
      return { outcome: WebhookOutcome.ERROR };
    }
    if (now - seen.lastReceivedAt < WEBHOOK_RETRY_GAP_MS) {
      await storage.bumpWebhook(dedupeKey, now);
      return { outcome: WebhookOutcome.ERROR, error: new AppError('Retry later', { statusCode: 503, code: 'retry_later' }) };
    }
    return null;
  }

  private async process(parsed: ParsedNotification, order: Order | null, reference: string | null): Promise<NotificationResult> {
    const { journal, logger } = this.d;
    if (!parsed.valid) {
      // Bez zapisu w dzienniku zamówienia (order_events) - patrz handleNotification.
      const orderId = isUuid(parsed.sessionId) ? parsed.sessionId : undefined;
      logger.warn({ message: 'Webhook rejected', metadata: { reason: parsed.reason, [LogKey.ORDER_ID]: orderId, [LogKey.PAYMENT_REFERENCE]: reference } });
      return { outcome: WebhookOutcome.REJECTED, error: new AppError(`Webhook rejected: ${parsed.reason}`, { statusCode: 400, code: 'webhook_rejected' }) };
    }
    if (!order) {
      logger.warn({ message: 'Webhook for unknown order', metadata: { [LogKey.PAYMENT_REFERENCE]: reference } });
      return { outcome: WebhookOutcome.REJECTED, error: new AppError('Order not found', { statusCode: 404, code: 'not_found' }) };
    }
    if (!parsed.paid) {
      // Płatność w toku albo odrzucona - rezerwację wygasi cron, a klient może ponowić z koszyka.
      await journal.info(order, OrderEvent.WEBHOOK_NOT_PAID, { [LogKey.PAYMENT_REFERENCE]: reference, [LogKey.PROVIDER_STATUS]: parsed.providerStatus });
      return { outcome: WebhookOutcome.IGNORED };
    }
    if (order.status === OrderStatus.PAID) {
      await journal.info(order, OrderEvent.WEBHOOK_DUPLICATE, { [LogKey.PAYMENT_REFERENCE]: reference });
      return { outcome: WebhookOutcome.DUPLICATE };
    }

    await journal.info(order, OrderEvent.WEBHOOK_RECEIVED, {
      [LogKey.PAYMENT_REFERENCE]: reference,
      [LogKey.AMOUNT]: parsed.notification.amount,
      [LogKey.STATUS]: order.status,
    });
    try {
      const first = await this.confirmPaid(order, parsed.notification);
      return { outcome: first ? WebhookOutcome.ACCEPTED : WebhookOutcome.DUPLICATE };
    } catch (error) {
      return { outcome: WebhookOutcome.ERROR, error };
    }
  }

  private async recordWebhook(raw: string, order: Order, reference: string | null, signatureValid: boolean, outcome: WebhookOutcomeType, dedupeKey?: string) {
    const { storage, clock, logger, payments } = this.d;
    try {
      const stored = await storage.recordWebhook({
        receivedAt: clock.now(),
        provider: payments.name,
        orderId: order.id,
        paymentReference: reference,
        signatureValid,
        outcome,
        correlationId: logger.correlationId,
        rawPayload: raw,
        dedupeKey,
      });
      // Powyżej limitu wierszy na zamówienie powiadomienie i tak zostało przetworzone (wpłata nie przepada) - tylko nie zapisane.
      if (!stored) logger.warn({ message: 'Webhook not stored: per-order limit reached', metadata: { [LogKey.ORDER_ID]: order.id, [LogKey.PAYMENT_REFERENCE]: reference, outcome } });
    } catch (error) {
      logger.error({ message: 'Webhook record failed', metadata: { [LogKey.ORDER_ID]: order.id, raw }, error });
    }
  }

  /**
   * Potwierdza wpłatę u dostawcy i oznacza zamówienie jako opłacone; przy pierwszym opłaceniu - realizacja.
   * @returns true przy pierwszym opłaceniu, false przy powtórzeniu
   * @throws przy niezgodnej kwocie lub nieudanej weryfikacji - dostawca albo cron spróbują ponownie
   */
  async confirmPaid(order: Order, n: PaymentNotification, { verify = true, defer }: ConfirmOptions = {}): Promise<boolean> {
    const { journal, payments, storage, clock } = this.d;
    const meta = { [LogKey.PAYMENT_REFERENCE]: n.reference, [LogKey.AMOUNT]: n.amount, [LogKey.PROVIDER]: payments.name };

    if (n.amount !== order.total || n.currency !== 'PLN') {
      await journal.error(order, OrderEvent.PAYMENT_AMOUNT_MISMATCH, { ...meta, expected: order.total, currency: n.currency });
      throw new PaymentAmountMismatchError();
    }
    if (verify) await this.verify(order, n, meta);

    const now = clock.now();
    if (!(await storage.markPaid(order.id, n.reference, now))) return false;

    const late = isPaidLate(order, now);
    await journal.info(order, OrderEvent.ORDER_PAID, { ...meta, previousStatus: order.status });
    if (late) await journal.warn(order, OrderEvent.PAID_AFTER_EXPIRY, { previousStatus: order.status, createdAt: order.createdAt });

    const paid = await storage.getById(order.id);
    if (!paid) return true;
    const fulfill = this.fulfillSafely(paid, late);
    if (defer) defer(fulfill);
    else await fulfill;
    return true;
  }

  /** Błąd realizacji nie cofa opłacenia - zostaje w logach, a cron ponowi brakujące kroki. */
  private async fulfillSafely(order: Order, paidLate: boolean): Promise<void> {
    try {
      await this.d.fulfillment.fulfill(order, { paidLate });
    } catch (error) {
      this.d.logger.error({ message: 'Fulfillment failed after payment', metadata: { [LogKey.ORDER_ID]: order.id, [LogKey.ORDER_NUMBER]: order.number }, error });
    }
  }

  private async verify(order: Order, n: PaymentNotification, meta: Record<string, unknown>): Promise<void> {
    try {
      await this.d.payments.verify(n);
    } catch (e) {
      await this.d.journal.error(order, OrderEvent.PAYMENT_VERIFY_FAILED, meta, e);
      throw e;
    }
    await this.d.journal.info(order, OrderEvent.PAYMENT_VERIFIED, meta);
  }

  /**
   * Pyta dostawcę o stan transakcji; opłacona → confirmPaid. Nie wygasza zamówień.
   * Źródła: cron (zgubione powiadomienie), strona podziękowania (powiadomienie jeszcze w drodze - albo nie dotrze,
   * np. lokalnie, gdy dostawca nie widzi localhost), panel admina („klient pisze, że zapłacił”).
   */
  async checkWithProvider(order: Order, source: CheckSource, defer?: Defer): Promise<{ result: 'paid' | 'unpaid' | 'unchanged'; providerStatus: unknown }> {
    const state = await this.d.payments.status(order.id);
    if (state.state === 'unpaid') return { result: 'unpaid', providerStatus: state.providerStatus };
    const data = { source, [LogKey.PAYMENT_REFERENCE]: state.reference, [LogKey.PROVIDER_STATUS]: state.providerStatus };
    // Dla crona to anomalia (powiadomienie zginęło), przy sprawdzeniu na żądanie - zwykły wyścig z powiadomieniem.
    if (source === 'cron') await this.d.journal.warn(order, OrderEvent.PAYMENT_RECOVERED, data);
    else await this.d.journal.info(order, OrderEvent.PAYMENT_CONFIRMED_BY_CHECK, data);
    const notification = { sessionId: order.id, reference: state.reference, amount: state.amount, currency: 'PLN' };
    const first = await this.confirmPaid(order, notification, { verify: state.state === 'paid_unverified', defer });
    return { result: first ? 'paid' : 'unchanged', providerStatus: state.providerStatus };
  }

  /**
   * Strona podziękowania: zamówienie czekające na płatność sprawdzamy od razu u dostawcy - klient wraca z bramki zwykle
   * szybciej niż powiadomienie, a gdy ono nie dotrze (awaria, lokalnie localhost), i tak zobaczy „opłacone”.
   * Realizacja idzie w tle (`defer`), żeby klient nie czekał na ShipX i e-maile.
   * Niedostępny dostawca nie psuje strony - zostaje stan z bazy, a powiadomienie / cron dokończą sprawę.
   * @returns aktualne zamówienie
   */
  async refreshForReturnPage(order: Order, defer: Defer): Promise<Order> {
    if (!isAwaitingPayment(order) || !order.paymentPendingAt) return order;
    try {
      const { result } = await this.checkWithProvider(order, 'return_page', defer);
      if (result === 'unpaid') return order;
      return (await this.d.storage.getById(order.id)) ?? order;
    } catch (error) {
      this.d.logger.warn({ message: 'Payment check on return page failed', metadata: { [LogKey.ORDER_ID]: order.id, [LogKey.ORDER_NUMBER]: order.number }, error });
      return order;
    }
  }

  /** Cron: opłacone u dostawcy → opłacamy; nieopłacone po czasie rezerwacji → EXPIRED. */
  async reconcile(order: Order): Promise<'paid' | 'expired' | 'unchanged'> {
    const { journal, storage, clock } = this.d;
    const { result, providerStatus } = await this.checkWithProvider(order, 'cron');
    if (result !== 'unpaid') return result;
    if (holdsStock(order, clock.now())) return 'unchanged';
    if (!(await storage.markReleased(order.id, OrderStatus.EXPIRED))) return 'unchanged';
    await journal.info(order, OrderEvent.ORDER_EXPIRED, { [LogKey.PROVIDER_STATUS]: providerStatus });
    return 'expired';
  }
}
