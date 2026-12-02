/**
 * Access to /api/admin/* (modes: config/appConfig.ts → AdminAuthConfig).
 *
 * The security boundary is the strength of authentication (Cloudflare Access with MFA at the identity provider or a generated
 * password ≥ 32 characters), not request limits: Cloudflare limits count per location, so they are not global.
 * There is also no global counter or lockout - any such counter would be a panel kill switch in an attacker's hands.
 */
import type { RateLimiter } from '../config/env.ts';
import type { AdminAuthConfig } from '../config/appConfig.ts';
import { AdminUnavailableError, RateLimitedError, UnauthorizedError } from '../errors/AppError.ts';
import { clientNetwork, requireAdmin } from '../utils/http.ts';
import { ACCESS_HEADER, verifyAccessJwt } from './AccessJwt.ts';

export async function requireAdminAuth(request: Request, admin: AdminAuthConfig, failLimiter?: RateLimiter): Promise<void> {
  if (admin.kind === 'disabled') throw new AdminUnavailableError('admin_disabled', admin.reason);
  if (admin.kind === 'access') {
    // No password is checked: without a valid Access token there is nothing to guess.
    await verifyAccessJwt(request.headers.get(ACCESS_HEADER), admin);
    return;
  }
  try {
    requireAdmin(request, admin.password);
  } catch (e) {
    // We count only failures, per source (IPv6 /56) - the correct password never hits this limit.
    if (e instanceof UnauthorizedError && failLimiter) {
      const { success } = await failLimiter.limit({ key: `adminfail:${clientNetwork(request, 56)}` });
      if (!success) throw new RateLimitedError();
    }
    throw e;
  }
}
