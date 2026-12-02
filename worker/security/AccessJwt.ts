/**
 * Cloudflare Access token verification in the Worker - a second layer behind the Access policy at the edge.
 * Without it the panel would be reachable on hostnames the Access application does not cover (workers.dev, previews,
 * version URLs - the latter work even with workers.dev disabled).
 *
 * Documentation: https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/
 * - token from the `Cf-Access-Jwt-Assertion` header (the cookie does not always arrive);
 * - RS256 signature with a key from `<ACCESS_TEAM_DOMAIN>/cdn-cgi/access/certs` - only from the configured domain,
 *   never from the `iss` given in the token;
 * - `iss`, `aud` (string or list), `exp` (required), `nbf` (if present);
 * - the identity (`email` or a service token's `common_name`) must be on the ADMIN_EMAILS list - a wrong Access policy
 *   ("Everyone", email code for any domain) does not open the panel.
 * Access keys rotate every 6 weeks and the old key keeps working for 7 more days - if fetching fails we use
 * cached keys for up to 7 days; an unknown `kid` refreshes keys at most once per 5 min (junk tokens generate no traffic).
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

/** Key cache per Worker isolate. */
let cache: KeyCache | null = null;

/** For tests: clears the cached keys. */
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
 * @returns the identity from the token (email or service token Client ID)
 * @throws AccessDeniedError (403) | AdminUnavailableError (503, no keys for more than 7 days)
 */
export async function verifyAccessJwt(token: string | null, cfg: AccessConfig, now = Date.now(), fetchFn: typeof fetch = defaultFetch): Promise<string> {
  if (!token || token.length > TOKEN_MAX) throw new AccessDeniedError('missing_token');
  const parts = token.split('.');
  if (parts.length !== 3) throw new AccessDeniedError('malformed');
  const header = json(parts[0]);
  const claims = json(parts[1]);
  if (!header || !claims) throw new AccessDeniedError('malformed');
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') throw new AccessDeniedError('alg');

  // Cheap checks before fetching keys - junk tokens cause no traffic to Access.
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
