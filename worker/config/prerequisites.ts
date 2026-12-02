/**
 * Sprawdzenie konfiguracji (wzorzec Prerequisites): błędy = sklep nie przyjmuje zamówień (503, zamiast
 * przyjmować je bez płatności), ostrzeżenia = działa, ale bez części automatyzacji. Wynik idzie do logów.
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

  for (const issue of c.issues) warnings.push(`Niepoprawna wartość - zignorowana: ${issue}`);
  if (c.payments.kind === 'missing') errors.push(`HotPay: brak ${c.payments.missing.join(', ')}`);
  if (c.payments.kind === 'hotpay' && !c.payments.config.apiKey)
    warnings.push('HOTPAY_API_KEY pusty - bez sprawdzania stanu płatności; zgubione powiadomienie HotPay trzeba wyjaśnić ręcznie w panelu HotPay');
  if (c.payments.kind === 'noop') warnings.push('MOCK_PAYMENTS=1 - płatności symulowane, nikt nie zapłaci naprawdę');

  if (c.shipping.kind === 'noop') warnings.push('MOCK_INPOST=1 - przesyłki symulowane');
  if (c.shipping.kind === 'disabled') warnings.push('ShipX nieskonfigurowany - przesyłki trzeba zakładać ręcznie w Managerze Paczek');

  if (c.email.kind === 'noop') warnings.push('MOCK_EMAIL=1 - e-maile tylko w logach');
  if (c.email.kind === 'disabled') warnings.push('Resend nieskonfigurowany - brak e-maili z potwierdzeniem (wymagane prawem: potwierdzenie umowy na trwałym nośniku)');
  if (!c.shopEmail) warnings.push('SHOP_EMAIL pusty - sklep nie dostanie powiadomień o zamówieniach');
  // Panel admina nie wpływa na zamówienia - jego problemy to ostrzeżenia, nie błędy (sklep sprzedaje dalej).
  if (c.admin.kind === 'disabled') warnings.push(`Panel admina /api/admin/* wyłączony (503): ${c.admin.reason}`);
  if (c.admin.kind === 'password' && !c.sandbox) warnings.push('Panel admina chroniony tylko hasłem - zalecany Cloudflare Access (ADMIN_AUTH_MODE=access)');
  if (c.admin.kind === 'password' && c.sandbox && !isStrongAdminPassword(c.admin.password))
    warnings.push(`ADMIN_PASSWORD słabe - poza sandboxem panel będzie wyłączony (min. ${MIN_ADMIN_PASSWORD} znaków)`);

  // Poza sandboxem Turnstile jest wymagany: bez niego skrypt zmieniający IP blokuje cały stan nieopłaconymi zamówieniami.
  if (!c.turnstileSecret && !c.sandbox) errors.push('TURNSTILE_SECRET pusty - bez „nie jestem robotem” zamówienia są wyłączone (ustaw też PUBLIC_TURNSTILE_SITE_KEY w buildzie)');
  else if (!c.turnstileSecret) warnings.push('TURNSTILE_SECRET pusty - boty zmieniające IP mogą blokować sztuki nieopłaconymi zamówieniami');

  return { passed: errors.length === 0, errors, warnings };
}
