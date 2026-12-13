/**
 * Google Analytics 4 measurement ID (public - it is visible in every page's source anyway).
 * The PUBLIC_GA_ID build variable overrides it; PUBLIC_GA_ID=off turns analytics off
 * (no consent banner, no "cookie settings" link, nothing sent to Google). Off in `astro dev`.
 * Checked against the GA4 format, because it ends up inside an inline script.
 */
const DEFAULT_GA_ID = 'G-8SDECC27YN';
const raw: string = (import.meta.env.PUBLIC_GA_ID ?? DEFAULT_GA_ID).trim();
export const GA_ID: string = !import.meta.env.DEV && /^G-[A-Z0-9]{4,20}$/.test(raw) ? raw : '';
