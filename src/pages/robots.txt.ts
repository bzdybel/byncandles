import type { APIRoute } from 'astro';

// Pages with noindex are NOT blocked in robots.txt - a crawler has to fetch them to see the noindex.
// Content-Signal (contentsignals.org): search, AI answers and AI training all allowed - the owner's decision (2026-12-08).
export const GET: APIRoute = ({ site }) =>
  new Response(['User-agent: *', 'Content-Signal: search=yes, ai-input=yes, ai-train=yes', 'Allow: /', '', `Sitemap: ${new URL('sitemap-index.xml', site).href}`, ''].join('\n'), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
