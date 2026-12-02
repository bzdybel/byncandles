/**
 * Configuration check (Prerequisites pattern): errors = the shop does not accept orders (503, instead of
 * accepting them without payment), warnings = it works, but without some automation. The result goes to the logs.
 */
import { isStrongAdminPassword, MIN_ADMIN_PASSWORD, type AppConfig } from './appConfig.ts';

export interface PrerequisiteResult {
  passed: boolean;
  errors: string[];
  warnings: string[];
}

export function checkPrerequisites(c: AppConfig): PrerequisiteResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  for (const issue of c.issues) warnings.push(`Invalid value - ignored: ${issue}`);
  if (c.payments.kind === 'missing') errors.push(`HotPay: missing ${c.payments.missing.join(', ')}`);
  if (c.payments.kind === 'hotpay' && !c.payments.config.apiKey)
    warnings.push('HOTPAY_API_KEY is empty - no payment status checks; a lost HotPay notification has to be resolved manually in the HotPay panel');
  if (c.payments.kind === 'noop') warnings.push('MOCK_PAYMENTS=1 - payments are simulated, nobody actually pays');

  if (c.shipping.kind === 'noop') warnings.push('MOCK_INPOST=1 - shipments are simulated');
  if (c.shipping.kind === 'disabled') warnings.push('ShipX not configured - shipments have to be created manually in Parcel Manager (Manager Paczek)');

  if (c.email.kind === 'noop') warnings.push('MOCK_EMAIL=1 - emails only in the logs');
  if (c.email.kind === 'disabled') warnings.push('Resend not configured - no confirmation emails (required by law: contract confirmation on a durable medium)');
  if (!c.shopEmail) warnings.push('SHOP_EMAIL is empty - the shop will not receive order notifications');
  // The admin panel does not affect orders - its problems are warnings, not errors (the shop keeps selling).
  if (c.admin.kind === 'disabled') warnings.push(`Admin panel /api/admin/* disabled (503): ${c.admin.reason}`);
  if (c.admin.kind === 'password' && !c.sandbox) warnings.push('Admin panel protected only by a password - Cloudflare Access recommended (ADMIN_AUTH_MODE=access)');
  if (c.admin.kind === 'password' && c.sandbox && !isStrongAdminPassword(c.admin.password))
    warnings.push(`ADMIN_PASSWORD is weak - outside the sandbox the panel will be disabled (min. ${MIN_ADMIN_PASSWORD} characters)`);

  // Outside the sandbox Turnstile is required: without it a script rotating IPs can lock up all stock with unpaid orders.
  if (!c.turnstileSecret && !c.sandbox) errors.push('TURNSTILE_SECRET is empty - without "I am not a robot" orders are disabled (also set PUBLIC_TURNSTILE_SITE_KEY in the build)');
  else if (!c.turnstileSecret) warnings.push('TURNSTILE_SECRET is empty - bots rotating IPs can block items with unpaid orders');

  return { passed: errors.length === 0, errors, warnings };
}
