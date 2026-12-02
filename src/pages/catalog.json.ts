/**
 * Static catalog used to reconcile carts (prices, stock, names) - generated at build time, served from the CDN.
 * Contains only products that can be bought right now.
 */
import type { APIRoute } from 'astro';
import { getImage } from 'astro:assets';
import { toMinor } from '../lib/money.ts';
import { currentPrice, isInStock, publicProducts, productUrl } from '../lib/shop.ts';
import type { Catalog } from '../scripts/cart-store.ts';
import { THUMB } from '../lib/media.ts';

export const GET: APIRoute = async () => {
  const catalog: Catalog = {};
  for (const p of await publicProducts()) {
    if (!isInStock(p.data)) continue;
    const thumb = await getImage({ src: p.data.images[0].image, ...THUMB });
    catalog[p.id] = [p.data.name, toMinor(currentPrice(p.data)), p.data.stock, productUrl(p), thumb.src];
  }
  return new Response(JSON.stringify(catalog), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
};
