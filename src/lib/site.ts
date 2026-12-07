/**
 * Site configuration (not texts - those live in src/i18n/pl.ts).
 * Production domain. Override with the SITE_URL build variable in Cloudflare (e.g. for a different domain).
 */
import { nav } from '../i18n/pl.ts';

export const SITE_URL: string =
  (typeof process !== 'undefined' && process.env.SITE_URL) || 'https://byncandles.pl';

export const SITE = {
  lang: 'pl',
  locale: 'pl_PL',
  instagram: 'https://www.instagram.com/by_n.candles/',
} as const;

export const NAV = [
  { href: '/sklep/', label: nav.shop },
  { href: '/kontakt/', label: nav.contact },
] as const;

/**
 * Paths excluded from indexing (noindex + left out of the sitemap).
 * Remove a page from the list once it gets its final content.
 */
export const NOINDEX_PATHS: readonly string[] = [
  '/zamowienie/',
  '/zamowienie/dziekuje/',
];

/**
 * Date from which the current version of the terms of sale and privacy policy applies.
 * If you change a document's text, change the date (orders placed earlier are governed by the previous version).
 */
export const LEGAL_EFFECTIVE = '2026-11-24';
