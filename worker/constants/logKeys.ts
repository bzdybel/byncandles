/**
 * Canonical metadata keys in logs - one name per value (no "orderID" next to "order_id").
 * We filter by them in Cloudflare → Workers → Logs, e.g. `metadata.orderNumber = "BN-7K3Q9X"`.
 */
export const LogKey = {
  // Identifiers
  ORDER_ID: 'orderId', // order UUID (D1)
  ORDER_NUMBER: 'orderNumber', // human-readable number, e.g. BN-7K3Q9X
  PAYMENT_REFERENCE: 'paymentReference', // ID_PLATNOSCI in HotPay
  PROVIDER_SHIPMENT_ID: 'providerShipmentId', // shipment ID in ShipX
  PRODUCT_ID: 'productId',
  EVENT: 'event', // event type from OrderEvent

  // HTTP
  METHOD: 'method',
  PATH: 'path',
  STATUS_CODE: 'statusCode',
  DURATION_MS: 'durationMs',

  // Payment and cart
  AMOUNT: 'amount', // grosze (minor units)
  ITEMS: 'items',
  STATUS: 'status',
  PROVIDER: 'provider',
  PROVIDER_STATUS: 'providerStatus',

  // E-mail
  MESSAGE_ID: 'messageId',

  // Jobs
  JOB: 'job',
  ATTEMPT: 'attempt',

  // Configuration
  WARNINGS: 'warnings',
  ERRORS: 'errors',
} as const;

export type LogKeyType = (typeof LogKey)[keyof typeof LogKey];
