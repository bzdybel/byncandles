/**
 * Dostęp do /api/admin/* (tryby: config/appConfig.ts → AdminAuthConfig).
 *
 * Granicą bezpieczeństwa jest siła uwierzytelnienia (Cloudflare Access z MFA u dostawcy tożsamości albo wygenerowane
 * hasło ≥ 32 znaki), a nie limity żądań: limity Cloudflare liczą per lokalizacja, więc nie są globalne.
 * Nie ma też globalnego licznika ani blokady - każdy taki licznik byłby wyłącznikiem panelu w rękach atakującego.
 */
import type { RateLimiter } from '../config/env.ts';
import type { AdminAuthConfig } from '../config/appConfig.ts';
import { AdminUnavailableError, RateLimitedError, UnauthorizedError } from '../errors/AppError.ts';
import { clientNetwork, requireAdmin } from '../utils/http.ts';
import { ACCESS_HEADER, verifyAccessJwt } from './AccessJwt.ts';

export async function requireAdminAuth(request: Request, admin: AdminAuthConfig, failLimiter?: RateLimiter): Promise<void> {
  if (admin.kind === 'disabled') throw new AdminUnavailableError('admin_disabled', admin.reason);
  if (admin.kind === 'access') {
    // Hasło nie jest sprawdzane: bez ważnego tokenu Access nie ma czego zgadywać.
    await verifyAccessJwt(request.headers.get(ACCESS_HEADER), admin);
    return;
  }
  try {
    requireAdmin(request, admin.password);
  } catch (e) {
    // Liczymy tylko porażki, per źródło (IPv6 /56) - poprawne hasło nigdy nie trafia na ten limit.
    if (e instanceof UnauthorizedError && failLimiter) {
      const { success } = await failLimiter.limit({ key: `adminfail:${clientNetwork(request, 56)}` });
      if (!success) throw new RateLimitedError();
    }
    throw e;
  }
}
