/** Time and identifier ports - replaced with deterministic ones in tests. */
import * as z from 'zod/mini';

export interface ClockPort {
  now(): number;
}
export interface IdProviderPort {
  uuid(): string;
  /** Random bytes, e.g. for the order number. */
  bytes(n: number): Uint8Array;
}

/** Runs a task in the background, after the response (in Workers: ExecutionContext.waitUntil). */
export type Defer = (task: Promise<unknown>) => void;

export const SystemClock: ClockPort = { now: () => Date.now() };
export const CryptoIdProvider: IdProviderPort = {
  uuid: () => crypto.randomUUID(),
  bytes: (n) => crypto.getRandomValues(new Uint8Array(n)),
};

export class Stopwatch {
  private readonly clock: ClockPort;
  private readonly start: number;
  constructor(clock: ClockPort) {
    this.clock = clock;
    this.start = clock.now();
  }
  stop(): { durationMs: number } {
    return { durationMs: this.clock.now() - this.start };
  }
}

/** UUID (RFC 9562) - order identifiers and correlationId. */
export const uuidSchema = z.uuid();
export const isUuid = (v: unknown): v is string => z.safeParse(uuidSchema, v).success;
