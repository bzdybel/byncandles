/**
 * Cart rules (shipping, free delivery, 2+1) in minor units - generated at build time from the shop settings.
 * The order API reads them (worker/services/CatalogService.ts) to compute totals with the same rules as the cart.
 * The data is public anyway (embedded on every page in #shop-config).
 */
import type { APIRoute } from 'astro';
import { shopConfig } from '../lib/shop.ts';

export const GET: APIRoute = async () =>
  new Response(JSON.stringify(await shopConfig()), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
