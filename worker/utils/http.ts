/** HTTP helper functions. */
import { AppError, UnauthorizedError } from '../errors/AppError.ts';

export const CORRELATION_HEADER = 'correlation-id';

export function json(data: unknown, status = 200, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
  });
}

/**
 * Request body with a size limit, counted in bytes and enforced WHILE reading -
 * 20 MB of junk never reaches the Worker's memory (Content-Length first, then the stream).
 */
export async function readBody(request: Request, maxBytes = 16_384): Promise<string> {
  const tooLarge = () => new AppError('Request body too large', { statusCode: 413, code: 'too_large' });
  if (Number(request.headers.get('Content-Length') ?? 0) > maxBytes) throw tooLarge();
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw tooLarge();
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

export async function readJson(request: Request, maxBytes?: number): Promise<unknown> {
  try {
    return JSON.parse(await readBody(request, maxBytes));
  } catch (e) {
    if (e instanceof AppError) throw e;
    throw new AppError('Invalid JSON', { statusCode: 400, code: 'invalid_json' });
  }
}

/**
 * Form (multipart / urlencoded - that is how HotPay sends it) → JSON with the text fields; other bodies unchanged.
 * This way providers always parse JSON, and readable content lands in webhook_events.
 */
export async function formToJson(raw: string, contentType: string | null): Promise<string> {
  const ct = contentType?.toLowerCase() ?? '';
  if (!ct.startsWith('multipart/form-data') && !ct.startsWith('application/x-www-form-urlencoded')) return raw;
  try {
    const form = await new Response(raw, { headers: { 'Content-Type': contentType! } }).formData();
    const fields: Record<string, string> = {};
    for (const [k, v] of form) if (typeof v === 'string') fields[k] = v;
    return JSON.stringify(fields);
  } catch {
    return raw; // malformed form - the provider will reject it as invalid_payload
  }
}

/** Constant-time comparison - the secret does not "leak" through response timing. */
export function safeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

/** Basic auth: any username, password = ADMIN_PASSWORD. No password in the configuration = always denied. */
export function requireAdmin(request: Request, password: string | undefined): void {
  const header = request.headers.get('Authorization') ?? '';
  if (!password || !header.startsWith('Basic ')) throw new UnauthorizedError();
  let decoded = '';
  try {
    decoded = atob(header.slice(6));
  } catch {
    throw new UnauthorizedError();
  }
  if (!safeEqual(decoded.slice(decoded.indexOf(':') + 1), password)) throw new UnauthorizedError();
}

/** Short SHA-1 of the body as ETag (browsers revalidate the catalog via If-None-Match → 304). */
export async function etag(body: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(body));
  return `"${[...new Uint8Array(hash)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('')}"`;
}

/**
 * Client identifier for the unpaid reservation limits: SHA-256 hash of the salt and the client's network - IPv4 or IPv6 /64
 * (CF-Connecting-IP is set by Cloudflare - the client cannot forge it; one IPv6 client usually has a whole /64, so changing the address
 * within it does not give a new limit). The IP itself never reaches the database. For IPv4 the hash is the same as before.
 */
export async function clientHash(request: Request, salt: string): Promise<string> {
  const key = clientNetwork(request, 64);
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${key}`));
  return [...new Uint8Array(hash)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const clientIp = (request: Request) => request.headers.get('CF-Connecting-IP') ?? 'unknown';

/**
 * IPv6 address → 8 groups (expands "::"; case and leading zeros do not matter).
 * null for IPv4, IPv4 in dotted notation (::ffff:a.b.c.d), zones (%eth0) and anything invalid.
 */
export function ipv6Groups(ip: string): number[] | null {
  if (!ip.includes(':') || /[.%]/.test(ip)) return null;
  const halves = ip.toLowerCase().split('::');
  if (halves.length > 2) return null;
  const part = (s: string) => (s === '' ? [] : s.split(':'));
  const head = part(halves[0]);
  const tail = halves.length === 2 ? part(halves[1]) : [];
  const fill = 8 - head.length - tail.length;
  if (halves.length === 1 ? head.length !== 8 : fill < 1) return null;
  const groups = [...head, ...Array<string>(halves.length === 2 ? fill : 0).fill('0'), ...tail];
  if (!groups.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return null;
  return groups.map((g) => parseInt(g, 16));
}

/**
 * Client "network" key: IPv6 truncated to a /64 or /56 prefix (one client usually gets at least a /64),
 * IPv4 and unusual addresses unchanged. Addresses with the first 64 bits zero (::1, ::ffff:… written in hex)
 * are also unchanged - otherwise all IPv4-mapped IPv6 addresses would share one key.
 */
export function clientNetwork(request: Request, bits: 56 | 64): string {
  const ip = clientIp(request);
  const g = ipv6Groups(ip);
  if (!g || g.slice(0, 4).every((x) => x === 0)) return ip;
  const prefix = g.slice(0, 4);
  if (bits === 56) prefix[3] &= 0xff00;
  return `${prefix.map((x) => x.toString(16)).join(':')}::/${bits}`;
}
