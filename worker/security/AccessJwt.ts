/**
 * Weryfikacja tokenu Cloudflare Access w Workerze - druga warstwa za polityką Access na krawędzi.
 * Bez niej panel byłby dostępny na adresach, których aplikacja Access nie obejmuje (workers.dev, podglądy,
 * adresy wersji - te ostatnie działają nawet po wyłączeniu workers.dev).
 *
 * Dokumentacja: https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/
 * - token z nagłówka `Cf-Access-Jwt-Assertion` (ciasteczko nie zawsze dociera);
 * - podpis RS256 kluczem z `<ACCESS_TEAM_DOMAIN>/cdn-cgi/access/certs` - wyłącznie ze skonfigurowanej domeny,
 *   nigdy z `iss` podanego w tokenie;
 * - `iss`, `aud` (tekst albo lista), `exp` (wymagane), `nbf` (jeśli jest);
 * - tożsamość (`email` albo `common_name` tokenu usługi) musi być na liście ADMIN_EMAILS - błędna polityka Access
 *   („Everyone”, kod e-mail dla dowolnej domeny) nie otwiera panelu.
 * Klucze Access zmieniają się co 6 tygodni, a stary klucz działa jeszcze 7 dni - przy awarii pobierania używamy
 * kluczy z pamięci do 7 dni; nieznany `kid` odświeża klucze najwyżej raz na 5 min (śmieciowe tokeny nie generują ruchu).
 */
import { AccessDeniedError, AdminUnavailableError } from '../errors/AppError.ts';
import { defaultFetch } from '../utils/providerHttp.ts';

export interface AccessConfig {
  teamDomain: string;
  aud: string;
  allowed: string[];
}

export const ACCESS_HEADER = 'Cf-Access-Jwt-Assertion';
const KEYS_FRESH_MS = 60 * 60_000;
const KEYS_STALE_MAX_MS = 7 * 24 * 60 * 60_000;
const REFRESH_MIN_MS = 5 * 60_000;
const LEEWAY_S = 60;
const TOKEN_MAX = 16_384;

interface KeyCache {
  teamDomain: string;
  keys: Map<string, CryptoKey>;
  fetchedAt: number;
  lastAttempt: number;
}

/** Pamięć kluczy na izolat Workera. */
let cache: KeyCache | null = null;

/** Dla testów: czyści klucze w pamięci. */
export function resetAccessKeyCache(): void {
  cache = null;
}

const b64url = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const json = (s: string): Record<string, unknown> | null => {
  try {
    const v = JSON.parse(new TextDecoder().decode(b64url(s)));
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
};

async function fetchKeys(teamDomain: string, fetchFn: typeof fetch): Promise<Map<string, CryptoKey>> {
  const res = await fetchFn(`${teamDomain}/cdn-cgi/access/certs`);
  if (!res.ok) throw new Error(`certs HTTP ${res.status}`);
  const body = (await res.json()) as { keys?: Array<JsonWebKey & { kid?: string }> };
  const keys = new Map<string, CryptoKey>();
  for (const jwk of body.keys ?? []) {
    if (jwk.kty !== 'RSA' || !jwk.kid) continue;
    const { kid, ...rest } = jwk;
    keys.set(kid, await crypto.subtle.importKey('jwk', { ...rest, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']));
  }
  if (keys.size === 0) throw new Error('certs: no RSA keys');
  return keys;
}

async function keyFor(kid: string, cfg: AccessConfig, now: number, fetchFn: typeof fetch): Promise<CryptoKey | undefined> {
  if (cache?.teamDomain !== cfg.teamDomain) cache = null;
  const fresh = cache !== null && now - cache.fetchedAt < KEYS_FRESH_MS;
  const known = cache?.keys.has(kid) ?? false;
  const mayFetch = cache === null || now - cache.lastAttempt >= REFRESH_MIN_MS;

  if (!(fresh && known) && mayFetch) {
    try {
      const keys = await fetchKeys(cfg.teamDomain, fetchFn);
      cache = { teamDomain: cfg.teamDomain, keys, fetchedAt: now, lastAttempt: now };
    } catch {
      if (cache) cache.lastAttempt = now;
      else cache = { teamDomain: cfg.teamDomain, keys: new Map(), fetchedAt: -Infinity, lastAttempt: now };
    }
  }
  if (now - cache!.fetchedAt >= KEYS_STALE_MAX_MS) throw new AdminUnavailableError('access_unavailable', 'Access signing keys unavailable');
  return cache!.keys.get(kid);
}

/**
 * @returns tożsamość z tokenu (e-mail albo Client ID tokenu usługi)
 * @throws AccessDeniedError (403) | AdminUnavailableError (503, brak kluczy dłużej niż 7 dni)
 */
export async function verifyAccessJwt(token: string | null, cfg: AccessConfig, now = Date.now(), fetchFn: typeof fetch = defaultFetch): Promise<string> {
  if (!token || token.length > TOKEN_MAX) throw new AccessDeniedError('missing_token');
  const parts = token.split('.');
  if (parts.length !== 3) throw new AccessDeniedError('malformed');
  const header = json(parts[0]);
  const claims = json(parts[1]);
  if (!header || !claims) throw new AccessDeniedError('malformed');
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') throw new AccessDeniedError('alg');

  // Tanie sprawdzenia przed pobraniem kluczy - śmieciowe tokeny nie powodują ruchu do Access.
  const nowS = now / 1000;
  if (claims.iss !== cfg.teamDomain) throw new AccessDeniedError('iss');
  const aud = typeof claims.aud === 'string' ? [claims.aud] : Array.isArray(claims.aud) ? claims.aud : [];
  if (!aud.includes(cfg.aud)) throw new AccessDeniedError('aud');
  if (typeof claims.exp !== 'number' || claims.exp + LEEWAY_S <= nowS) throw new AccessDeniedError('exp');
  if (claims.nbf !== undefined && (typeof claims.nbf !== 'number' || claims.nbf - LEEWAY_S > nowS)) throw new AccessDeniedError('nbf');

  const key = await keyFor(header.kid, cfg, now, fetchFn);
  if (!key) throw new AccessDeniedError('kid');
  let signature: Uint8Array<ArrayBuffer>;
  try {
    signature = b64url(parts[2]);
  } catch {
    throw new AccessDeniedError('malformed');
  }
  const signed = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  if (!(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, signature, signed))) throw new AccessDeniedError('signature');

  const identity = typeof claims.email === 'string' && claims.email ? claims.email : typeof claims.common_name === 'string' ? claims.common_name : '';
  if (!identity || !cfg.allowed.includes(identity.toLowerCase())) throw new AccessDeniedError('identity');
  return identity;
}
