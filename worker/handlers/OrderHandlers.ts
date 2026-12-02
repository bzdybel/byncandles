/**
 * Orders - HTTP layer (logic in services/PlaceOrderService.ts and services/PaymentService.ts):
 *   POST /api/orders               place an order from the /zamowienie/ form
 *   GET  /api/orders/:id           status for the thank-you page
 *   POST /api/payments/webhook     HotPay notification (notification URL from the service panel)
 */
import { checkPrerequisites } from '../config/prerequisites.ts';
import { publicStatus } from '../domain/order.ts';
import { CaptchaError, ConfigurationError, NotFoundError, UnsupportedMediaTypeError } from '../errors/AppError.ts';
import { clientHash, clientIp, formToJson, json, readBody, readJson } from '../utils/http.ts';
import { isUuid } from '../utils/ports.ts';
import type { Handler } from './types.ts';

export const CreateOrderHandler: Handler = async ({ request, url, services: s }) => {
  const config = checkPrerequisites(s.config);
  if (!config.passed) throw new ConfigurationError(config.errors);
  if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) throw new UnsupportedMediaTypeError();

  const body = await readJson(request);
  const captcha = await s.captcha.verify((body as { captcha?: unknown } | null)?.captcha, clientIp(request), url.hostname);
  if (captcha) throw new CaptchaError(captcha);

  const placed = await s.placeOrder.place(body, { origin: url.origin, clientHash: await clientHash(request, s.config.clientHashSalt) });
  return json(placed, 201);
};

/**
 * Status for the thank-you page (also checks the payment with the provider - PaymentService.refreshForReturnPage).
 * The key is the UUID from the return link - not guessable; we return only the number and status. Read limit: READ_LIMITER.
 */
export const OrderStatusHandler: Handler = async ({ params, services: s, defer }) => {
  const stored = isUuid(params.id) ? await s.storage.getById(params.id) : null;
  if (!stored) throw new NotFoundError('Order');
  const order = await s.payment.refreshForReturnPage(stored, defer);
  return json({ number: order.number, status: publicStatus(order, s.clock.now()) });
};

/** Response ≠ 200 = the provider will retry the notification (bad signature, unknown order, temporary failure). */
export const PaymentWebhookHandler: Handler = async ({ request, services: s }) => {
  const raw = await formToJson(await readBody(request, 8_192), request.headers.get('Content-Type'));
  const { error } = await s.payment.handleNotification(raw);
  if (error) throw error;
  return new Response('OK');
};
