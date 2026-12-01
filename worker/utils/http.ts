/** Pomocnicze funkcje HTTP. */
import { AppError, UnauthorizedError } from '../errors/AppError.ts';

export const CORRELATION_HEADER = 'correlation-id';

export function json(data: unknown, status = 200, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
  });
}

/**
 * Treść żądania z limitem rozmiaru, liczonym w bajtach i egzekwowanym PODCZAS czytania -
 * 20 MB śmieci nie trafia do pamięci Workera (najpierw Content-Length, potem strumień).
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
 * Formularz (multipart / urlencoded - tak wysyła HotPay) → JSON z polami tekstowymi; inne treści bez zmian.
 * Dzięki temu dostawcy parsują zawsze JSON, a w webhook_events ląduje czytelna treść.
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
    return raw; // uszkodzony formularz - dostawca odrzuci jako invalid_payload
  }
}

/** Porównanie w stałym czasie - sekret nie „wycieka” przez czas odpowiedzi. */
export function safeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

/** Basic auth: dowolny użytkownik, hasło = ADMIN_PASSWORD. Brak hasła w konfiguracji = zawsze odmowa. */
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

/** Krótki SHA-1 treści jako ETag (przeglądarki walidują katalog przez If-None-Match → 304). */
export async function etag(body: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(body));
  return `"${[...new Uint8Array(hash)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('')}"`;
}

/**
 * Identyfikator klienta do limitów nieopłaconych rezerwacji: skrót SHA-256 z soli i sieci klienta - IPv4 albo IPv6 /64
 * (CF-Connecting-IP ustawia Cloudflare - klient go nie podrobi; jeden klient IPv6 ma zwykle całą /64, więc zmiana adresu
 * w jej obrębie nie daje nowego limitu). Samo IP nie trafia do bazy. Dla IPv4 skrót jest taki sam jak wcześniej.
 */
export async function clientHash(request: Request, salt: string): Promise<string> {
  const key = clientNetwork(request, 64);
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${key}`));
  return [...new Uint8Array(hash)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const clientIp = (request: Request) => request.headers.get('CF-Connecting-IP') ?? 'unknown';

/**
 * Adres IPv6 → 8 grup (rozwija „::”, wielkość liter i zera wiodące bez znaczenia).
 * null dla IPv4, IPv4 w zapisie z kropkami (::ffff:a.b.c.d), strefy (%eth0) i wszystkiego niepoprawnego.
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
 * Klucz „sieci” klienta: IPv6 skrócone do prefiksu /64 albo /56 (jeden klient zwykle dostaje co najmniej /64),
 * IPv4 i nietypowe adresy bez zmian. Adresy z zerowymi pierwszymi 64 bitami (::1, ::ffff:… zapisane szesnastkowo)
 * też bez zmian - inaczej wszystkie IPv4 zmapowane na IPv6 trafiłyby do jednego klucza.
 */
export function clientNetwork(request: Request, bits: 56 | 64): string {
  const ip = clientIp(request);
  const g = ipv6Groups(ip);
  if (!g || g.slice(0, 4).every((x) => x === 0)) return ip;
  const prefix = g.slice(0, 4);
  if (bits === 56) prefix[3] &= 0xff00;
  return `${prefix.map((x) => x.toString(16)).join(':')}::/${bits}`;
}
