/**
 * Structured logs (JSON) → Cloudflare Workers Logs (`observability` in wrangler.jsonc).
 * Every entry has the `correlationId` of the request or job - one filter shows the whole history of a single click
 * of "Place order", a single payment notification or a single cron run.
 *
 * Instead of AsyncLocalStorage (the Node pattern) the logger is explicitly bound to the correlationId
 * and passed along in dependencies - in Workers this is simpler and needs no compatibility flags.
 */
import type { LogKeyType } from '../constants/logKeys.ts';
import { serializeError } from '../errors/AppError.ts';

export type LogMetadata = Partial<Record<LogKeyType, unknown>> & Record<string, unknown>;

export interface LogEntry {
  message: string;
  metadata?: LogMetadata;
  error?: unknown;
}

export interface LoggerPort {
  readonly correlationId: string;
  info(entry: LogEntry): void;
  warn(entry: LogEntry): void;
  error(entry: LogEntry): void;
}

type Level = 'info' | 'warn' | 'error';
type Sink = (level: Level, record: Record<string, unknown>) => void;

/** An object (not a string) - Workers Logs indexes the fields and allows filtering by them. */
const consoleSink: Sink = (level, record) => console[level === 'info' ? 'log' : level](record);

export function createLogger(correlationId: string, component: string, sink: Sink = consoleSink): LoggerPort {
  const write = (level: Level) => (e: LogEntry) =>
    sink(level, {
      level,
      timestamp: new Date().toISOString(),
      correlationId,
      component,
      message: e.message,
      ...(e.metadata && { metadata: e.metadata }),
      ...(e.error !== undefined && { error: serializeError(e.error) }),
    });
  return { correlationId, info: write('info'), warn: write('warn'), error: write('error') };
}
