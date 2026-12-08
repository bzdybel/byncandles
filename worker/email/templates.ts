/** Email content - pure functions (texts from src/i18n/pl.ts → `emails`). */
import { cart, emails as t, variants } from '../../src/i18n/pl.ts';
import { fill } from '../../src/lib/i18n.ts';
import { formatMinor } from '../../src/lib/money.ts';
import type { Order, OrderItem } from '../domain/order.ts';
import { customerConfirmationHtml } from './html.ts';

/** Shared part: items, discount, shipping, total, gift, notes. */
function summary(order: Order, items: OrderItem[]): string[] {
  return [
    fill(t.number, { number: order.number }),
    '',
    ...items.flatMap((i) => [
      fill(t.line, { name: i.name, qty: i.quantity, price: formatMinor(i.unitPrice * i.quantity) }),
      ...(i.variants ?? []).map((v) => fill(t.variant, { qty: v.qty, color: v.color, scent: v.scent })),
    ]),
    ...(order.discount ? [fill(order.promoCode ? t.discountCode : t.discount, { price: formatMinor(order.discount), code: order.promoCode ?? '' })] : []),
    fill(t.shipping, { locker: order.deliveryPointId, price: order.deliveryCost ? formatMinor(order.deliveryCost) : cart.free }),
    fill(t.total, { price: formatMinor(order.total) }),
    ...(order.gift ? [t.gift] : []),
    ...(order.notes ? [fill(t.notes, { notes: order.notes })] : []),
  ];
}

/** `uniqueNote: false` - only beeswax candles (natural colour and scent), no "every candle differs" note. */
export function customerConfirmation(order: Order, items: OrderItem[], origin: string, { uniqueNote = true }: { uniqueNote?: boolean } = {}) {
  const firstName = order.customerName.split(/\s+/)[0];
  return {
    subject: fill(t.customerSubject, { number: order.number }),
    text: [
      fill(t.customerGreeting, { name: firstName }),
      '',
      t.customerIntro,
      '',
      ...summary(order, items),
      '',
      ...(uniqueNote ? [variants.unique, ''] : []),
      t.customerShipping,
      t.customerQuestions,
      '',
      t.customerSignature,
      '',
      fill(t.withdrawal, { url: `${origin}/dostawa-i-zwroty/#zwroty` }),
      fill(t.legal, { url: `${origin}/regulamin/` }),
    ].join('\n'),
    html: customerConfirmationHtml(order, items, origin, { uniqueNote }),
  };
}

export type ShipmentOutcome = { kind: 'created'; id: string } | { kind: 'failed'; error: string } | { kind: 'disabled' };

const shipmentLine = (s: ShipmentOutcome) =>
  s.kind === 'created' ? fill(t.shopShipmentOk, { id: s.id }) : s.kind === 'failed' ? fill(t.shopShipmentFailed, { error: s.error }) : t.shopShipmentDisabled;

export function shopNotification(
  order: Order,
  items: OrderItem[],
  opts: { shipment: ShipmentOutcome; paidLate: boolean; customerEmailSent: boolean; adminUrl: string },
) {
  return {
    subject: fill(t.shopSubject, { number: order.number, total: formatMinor(order.total) }),
    text: [
      ...(opts.paidLate ? [t.shopLate, ''] : []),
      ...(opts.customerEmailSent ? [] : [t.shopCustomerEmailFailed, '']),
      shipmentLine(opts.shipment),
      '',
      ...summary(order, items),
      '',
      fill(t.shopCustomer, { name: order.customerName, email: order.email, phone: order.phone }),
      '',
      fill(t.shopDetails, { url: opts.adminUrl }),
    ].join('\n'),
  };
}
