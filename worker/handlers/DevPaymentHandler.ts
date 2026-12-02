/**
 * GET /api/dev/payments/:id/complete - only with MOCK_PAYMENTS=1 (locally).
 * Fakes the payment gateway: the notification follows the same path as one from HotPay (webhook_events → payment → fulfillment).
 */
import { NotFoundError } from '../errors/AppError.ts';
import { RETURN_PATH } from '../services/PlaceOrderService.ts';
import { isUuid } from '../utils/ports.ts';
import type { Handler } from './types.ts';

export const DevPaymentHandler: Handler = async ({ url, params, services: s }) => {
  if (s.config.payments.kind !== 'noop') throw new NotFoundError('Route');
  const order = isUuid(params.id) ? await s.storage.getById(params.id) : null;
  if (!order) throw new NotFoundError('Order');
  const notification = { sessionId: order.id, reference: `noop-${order.number}`, amount: order.total, currency: 'PLN' };
  const { error } = await s.payment.handleNotification(JSON.stringify(notification));
  if (error) throw error;
  return Response.redirect(`${url.origin}${RETURN_PATH}?id=${order.id}`, 303);
};
