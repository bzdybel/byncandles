/**
 * Order journal: every event goes both to the Workers logs (search by correlationId)
 * and to the order_events table in D1 (durable history of a single order - Workers logs expire after a few days).
 * A journal write failure never interrupts order handling - it stays in the logs.
 */
import { LogKey } from '../constants/logKeys.ts';
import type { OrderEventType } from '../domain/events.ts';
import type { OrderRef } from '../domain/order.ts';
import { serializeError } from '../errors/AppError.ts';
import type { OrderStorage } from '../storage/OrderStorage.ts';
import type { LoggerPort } from '../utils/logger.ts';
import type { ClockPort } from '../utils/ports.ts';

type Level = 'info' | 'warn' | 'error';
type Data = Record<string, unknown>;

export class OrderJournal {
  private readonly deps: { storage: OrderStorage; logger: LoggerPort; clock: ClockPort };
  constructor(deps: { storage: OrderStorage; logger: LoggerPort; clock: ClockPort }) {
    this.deps = deps;
  }

  info = (order: OrderRef, type: OrderEventType, data?: Data) => this.record('info', order, type, data);
  warn = (order: OrderRef, type: OrderEventType, data?: Data, error?: unknown) => this.record('warn', order, type, data, error);
  error = (order: OrderRef, type: OrderEventType, data?: Data, error?: unknown) => this.record('error', order, type, data, error);

  private async record(level: Level, order: OrderRef, type: OrderEventType, data?: Data, error?: unknown): Promise<void> {
    const { storage, logger, clock } = this.deps;
    logger[level]({
      message: `Order ${type}`,
      metadata: { [LogKey.ORDER_ID]: order.id, [LogKey.ORDER_NUMBER]: order.number, [LogKey.EVENT]: type, ...data },
      ...(error !== undefined && { error }),
    });
    // No stack trace in D1 - the message is enough; the full error is in the logs under the same correlationId.
    const stored = error === undefined ? data : { ...data, error: (({ stack: _, ...rest }) => rest)(serializeError(error)) };
    try {
      await storage.appendEvent(order.id, { createdAt: clock.now(), level, type, correlationId: logger.correlationId, data: stored });
    } catch (e) {
      logger.error({ message: 'Order journal write failed', metadata: { [LogKey.ORDER_ID]: order.id, [LogKey.EVENT]: type }, error: e });
    }
  }
}
