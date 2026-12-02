/**
 * GET /catalog.json - the build-time catalog minus sold and reserved items.
 * Carts reconcile with it every minute and before placing an order (src/scripts/cart-store.ts).
 * A D1 outage does not break the shop: we return the build-time catalog (the reservation does the final check anyway).
 */
import { LogKey } from '../constants/logKeys.ts';
import { etag } from '../utils/http.ts';
import type { Handler } from './types.ts';

export const CatalogHandler: Handler = async ({ request, services }) => {
  const base = await services.catalog.catalog();
  let catalog = base;
  try {
    catalog = await services.stock.available(base);
  } catch (error) {
    services.logger.error({ message: 'Catalog: stock lookup failed, serving build catalog', metadata: { [LogKey.PATH]: '/catalog.json' }, error });
  }
  const body = JSON.stringify(catalog);
  const tag = await etag(body);
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache', ETag: tag };
  if (request.headers.get('If-None-Match') === tag) return new Response(null, { status: 304, headers });
  return new Response(body, { headers });
};
