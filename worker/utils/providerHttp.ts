/**
 * Shared provider API call (HotPay, ShipX, Resend, InPost points): timeout, JSON, uniform network error.
 * A hanging provider does not block the customer's request or the order fulfillment lease.
 */
import * as z from 'zod/mini';
import { ProviderError } from '../errors/AppError.ts';

export const PROVIDER_TIMEOUT_MS = 15_000;

export interface ProviderResponse<T = unknown> {
  status: number;
  ok: boolean;
  json: T;
}

export async function callProvider<T = unknown>(
  provider: string,
  url: string,
  init: RequestInit,
  fetchFn: typeof fetch,
  timeoutMs = PROVIDER_TIMEOUT_MS,
): Promise<ProviderResponse<T>> {
  let res: Response;
  try {
    res = await fetchFn(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    const timeout = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
    throw new ProviderError(provider, timeout ? `timeout after ${timeoutMs} ms` : 'network error', { url, cause: String(e) });
  }
  const json = (await res.json().catch(() => ({}))) as T;
  return { status: res.status, ok: res.ok, json };
}

const providerMessage = z.object({
  error: z.catch(z.optional(z.string()), undefined),
  message: z.catch(z.optional(z.string()), undefined),
  WIADOMOSC: z.catch(z.optional(z.string()), undefined), // HotPay
});

/**
 * A provider response matching the schema, or a ProviderError with the whole response (and the list of mismatches) -
 * an API change on the provider's side shows up in the order journal instead of blowing up later as `undefined`.
 */
export function expectResponse<S extends z.ZodMiniType>(provider: string, label: string, res: ProviderResponse, schema: S): z.infer<S> {
  const parsed = z.safeParse(schema, res.json);
  if (res.ok && parsed.success) return parsed.data;
  const issues = res.ok && !parsed.success ? parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`) : undefined;
  // The provider's message (e.g. ShipX "validation_failed") in the error text - it goes to the shop email and the journal.
  const hint = z.safeParse(providerMessage, res.json);
  const detail = hint.success ? [hint.data.error, hint.data.message, hint.data.WIADOMOSC].filter(Boolean).join(' ') : '';
  throw new ProviderError(provider, `${label} HTTP ${res.status}${detail ? ` ${detail}` : ''}`, { response: res.json, ...(issues && { issues }) });
}

/** Wrapped default fetch - without it `this` can be wrong when calling the method in Workers. */
export const defaultFetch: typeof fetch = (...args) => fetch(...args);
