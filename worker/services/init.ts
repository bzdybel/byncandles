/**
 * Dependency wiring (composition root) - the only place that picks an adapter: real, noop or none.
 * The configuration is interpreted by config/appConfig.ts; here we only apply it.
 * Called once per request / cron run with a logger bound to its correlationId.
 */
import { loadConfig, type AppConfig } from '../config/appConfig.ts';
import type { Env } from '../config/env.ts';
import { EmailNoop } from '../email/EmailNoop.ts';
import type { EmailProvider } from '../email/EmailProvider.ts';
import { ResendProvider } from '../email/ResendProvider.ts';
import { HotPayProvider } from '../payments/HotPayProvider.ts';
import { PaymentNoop, PaymentUnavailable } from '../payments/PaymentNoop.ts';
import type { PaymentProvider } from '../payments/PaymentProvider.ts';
import { InPostPoints, PointsNoop } from '../shipping/PointsDirectory.ts';
import { ShipXProvider } from '../shipping/ShipXProvider.ts';
import { ShippingNoop } from '../shipping/ShippingNoop.ts';
import type { ShippingProvider } from '../shipping/ShippingProvider.ts';
import { CaptchaNoop, TurnstileVerifier, type CaptchaVerifier } from '../security/Captcha.ts';
import { OrderStorage } from '../storage/OrderStorage.ts';
import type { LoggerPort } from '../utils/logger.ts';
import { CryptoIdProvider, SystemClock, type ClockPort } from '../utils/ports.ts';
import { CatalogService } from './CatalogService.ts';
import { FulfillmentService } from './FulfillmentService.ts';
import { OrderJournal } from './OrderJournal.ts';
import { PaymentService } from './PaymentService.ts';
import { PlaceOrderService } from './PlaceOrderService.ts';
import { StockService } from './StockService.ts';

/** Site URL for links in emails - in the cron job there is no request to take it from. */
export const DEFAULT_SITE_URL = 'https://byncandles.pl';

export interface Services {
  config: AppConfig;
  logger: LoggerPort;
  clock: ClockPort;
  storage: OrderStorage;
  stock: StockService;
  catalog: CatalogService;
  placeOrder: PlaceOrderService;
  payment: PaymentService;
  fulfillment: FulfillmentService;
  captcha: CaptchaVerifier;
}

/** No configuration → a provider that rejects everything (never noop - that one accepts unsigned notifications). */
function paymentProvider(c: AppConfig, siteUrl: string): PaymentProvider {
  if (c.payments.kind === 'hotpay') return new HotPayProvider(c.payments.config);
  if (c.payments.kind === 'noop') return new PaymentNoop(siteUrl);
  return new PaymentUnavailable();
}

const shippingProvider = (c: AppConfig): ShippingProvider | null =>
  c.shipping.kind === 'shipx' ? new ShipXProvider(c.shipping.config) : c.shipping.kind === 'noop' ? new ShippingNoop() : null;

const emailProvider = (c: AppConfig, logger: LoggerPort): EmailProvider | null =>
  c.email.kind === 'resend' ? new ResendProvider(c.email) : c.email.kind === 'noop' ? new EmailNoop(logger) : null;

export function createServices(env: Env, logger: LoggerPort, origin?: string): Services {
  const config = loadConfig(env);
  const clock = SystemClock;
  const siteUrl = (origin ?? config.siteUrl ?? DEFAULT_SITE_URL).replace(/\/$/, '');
  const storage = new OrderStorage(env.DB);
  const journal = new OrderJournal({ storage, logger, clock });
  const stock = new StockService({ storage, clock });
  const catalog = new CatalogService(env.ASSETS, siteUrl);
  const payments = paymentProvider(config, siteUrl);

  const fulfillment = new FulfillmentService({
    storage, journal, logger, clock, siteUrl,
    shipping: shippingProvider(config),
    email: emailProvider(config, logger),
    shopEmail: config.shopEmail,
    catalog,
  });

  return {
    config,
    logger,
    clock,
    storage,
    stock,
    catalog,
    fulfillment,
    captcha: config.turnstileSecret ? new TurnstileVerifier(config.turnstileSecret, logger, { strict: !config.sandbox }) : CaptchaNoop,
    payment: new PaymentService({ storage, journal, logger, clock, payments, fulfillment }),
    placeOrder: new PlaceOrderService({
      storage, journal, logger, clock, catalog, stock, payments,
      ids: CryptoIdProvider,
      promoCodes: config.promoCodes,
      points: config.validatePoints ? new InPostPoints() : PointsNoop,
    }),
  };
}
