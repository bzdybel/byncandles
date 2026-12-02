import type { APIRoute } from 'astro';

// Pages with noindex are NOT blocked in robots.txt - a crawler has to fetch them to see the noindex.
export const GET: APIRoute = ({ site }) =>
  new Response(['User-agent: *', 'Allow: /', '', `Sitemap: ${new URL('sitemap-index.xml', site).href}`, ''].join('\n'), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
