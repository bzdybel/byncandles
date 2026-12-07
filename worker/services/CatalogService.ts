/**
 * Server-side catalog: prices, names and stock from the panel come from files generated at build time
 * (/catalog.json, /shop-config.json) - the Worker reads them from ASSETS, not from the customer's browser.
 * Zod schemas guard the contract between the build and the Worker: a format change on one side = a readable error
 * instead of wrong prices in an order.
 */
import * as z from 'zod/mini';
import type { ShopConfig } from '../../src/lib/pricing.ts';
import type { Catalog } from '../../src/scripts/cart-store.ts';
import type { Fetcher } from '../storage/d1.ts';

export const CATALOG_PATH = '/catalog.json';
export const CONFIG_PATH = '/shop-config.json';

const grosze = z.int().check(z.gte(0));

/** [name, price in grosze, stock from the panel, url, thumbnail] - see CatalogRow in src/scripts/cart-store.ts */
export const catalogSchema = z.record(z.string(), z.tuple([z.string(), grosze, z.int().check(z.gte(0)), z.string(), z.optional(z.string())]));
const names = z.array(z.string());
export const shopConfigSchema = z.object({
  shipping: grosze,
  freeFrom: z.optional(grosze),
  promo2plus1: z.boolean(),
  options: z.optional(z.object({ colors: names, scents: names, products: names, productColors: z.optional(z.record(z.string(), names)), natural: z.optional(names) })),
});

export class CatalogService {
  private readonly assets: Fetcher;
  private readonly origin: string;
  constructor(assets: Fetcher, origin: string) {
    this.assets = assets;
    this.origin = origin;
  }

  private async load<S extends z.ZodMiniType>(path: string, schema: S): Promise<z.infer<S>> {
    const res = await this.assets.fetch(new Request(new URL(path, this.origin)));
    if (!res.ok) throw new Error(`Static asset ${path}: HTTP ${res.status}`);
    const parsed = z.safeParse(schema, await res.json().catch(() => null));
    if (!parsed.success) throw new Error(`Static asset ${path}: ${z.prettifyError(parsed.error)}`);
    return parsed.data;
  }

  /** Stock "from the panel" - before subtracting sold and reserved items. */
  catalog(): Promise<Catalog> {
    return this.load(CATALOG_PATH, catalogSchema);
  }

  config(): Promise<ShopConfig> {
    return this.load(CONFIG_PATH, shopConfigSchema);
  }
}
