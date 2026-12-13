/** Catalog access (Keystatic → content collections) and product visibility rules. */
import { getCollection, getEntry, type CollectionEntry } from 'astro:content';
import { legal, seoText, shopErrors } from '../i18n/pl.ts';
import { fill, plural } from './i18n.ts';
import { toMinor } from './money.ts';
import type { ShopConfig } from './pricing.ts';
import type { VariantOptions } from './variants.ts';

type ProductEntry = CollectionEntry<'products'>;
/** Product with a resolved price: its own, or the default one from the shop settings. */
export type ProductData = Omit<ProductEntry['data'], 'price'> & { price: number };
export type Product = Omit<ProductEntry, 'data'> & { data: ProductData };
export type Category = CollectionEntry<'categories'>;
export type Settings = CollectionEntry<'settings'>['data'];

export const currentPrice = (p: ProductData): number => p.salePrice ?? p.price;
export const isOnSale = (p: ProductData): boolean => p.salePrice !== undefined;
export const isInStock = (p: ProductData): boolean => p.status === 'available' && p.stock > 0;

/** Scent choice: every candle except beeswax ones (natural honey scent) and those marked in the panel. */
export const hasVariants = (p: Product): boolean => !p.data.fixedOptions && !isBeeswax(p);

/** Beeswax candle: natural honey colour and scent, always the same (no choice, no "every candle differs" note). */
export function isBeeswax(p: Product): boolean {
  return p.data.details?.wax === 'beeswax' || p.data.category?.id === 'wosk-pszczeli';
}

/** Longest product title (before " | by N. candles") that still gets the wax added - longer names stay as they are. */
const TITLE_WAX_MAX = 40;

/**
 * Product title for search (<title>, feed, structured data): seo.title from the panel, else the name - prefixed with
 * "Świeca" when it does not say it is a candle, and followed by the wax ("z wosku sojowego") when that keeps it short.
 */
export function productTitle(p: ProductData): string {
  if (p.seo?.title) return p.seo.title;
  const name = p.name.toLocaleLowerCase('pl');
  if (seoText.candleWords.some((w) => name.includes(w))) return p.name;
  const title = fill(seoText.productTitle, { name: p.name });
  const wax = p.details?.wax && !name.includes('wosk') ? seoText.titleWax[p.details.wax] : undefined;
  return wax && title.length + wax.length + 1 <= TITLE_WAX_MAX ? `${title} ${wax}` : title;
}

export const productUrl = (p: Product) => `/sklep/${p.id}/`;
export const categoryUrl = (c: Category) => `/sklep/kategoria/${c.id}/`;

/** Ready-made scent blends - linked from the note at the top of the soy candle categories. */
export const BLENDS_CATEGORY = 'gotowe-kompozycje';
/** Decorative candles (and its subcategories) - their product pages get the "sculptures melt" note. */
export const DECORATIVE_CATEGORY = 'swiece-dekoracyjne';
/** Category selected on /sklep/ - the shop opens on it instead of every product at once. */
export const DEFAULT_CATEGORY = 'wosk-sojowy';

const ORDER = { available: 0, comingSoon: 1, soldOut: 2, hidden: 3 } as const;
const byName = (a: string, b: string) => a.localeCompare(b, 'pl');

/** Fills in the default price and checks that a sale price is below the price - an error stops the build. */
function withPrice(entry: ProductEntry, defaultPrice: number | undefined): Product {
  const price = entry.data.price ?? defaultPrice;
  const file = `src/content/products/${entry.id}.yaml`;
  if (price === undefined) throw new Error(fill(shopErrors.missingPrice, { file }));
  if (entry.data.salePrice !== undefined && entry.data.salePrice >= price) {
    throw new Error(fill(shopErrors.saleNotLower, { file, salePrice: entry.data.salePrice, price }));
  }
  return { ...entry, data: { ...entry.data, price } };
}

/** Publicly visible products: beeswax ones last, then available → coming soon → sold out, then by name. The only way into the catalog. */
export async function publicProducts(): Promise<Product[]> {
  const [entries, s] = await Promise.all([getCollection('products', ({ data }) => data.status !== 'hidden'), settings()]);
  const all = entries.map((e) => withPrice(e, s.defaultPrice));
  const beeswaxLast = (p: Product) => (isBeeswax(p) ? 1 : 0);
  return all.sort(
    (a, b) => beeswaxLast(a) - beeswaxLast(b) || ORDER[a.data.status] - ORDER[b.data.status] || byName(a.data.name, b.data.name),
  );
}

/** All categories, empty ones included - for the shop pages use shopCategories(). */
export async function allCategories(): Promise<Category[]> {
  const all = await getCollection('categories');
  return all.sort((a, b) => a.data.order - b.data.order || byName(a.data.name, b.data.name));
}

/**
 * Where a category's link in the category menu leads: its first subcategory (by order), so choosing a parent
 * also selects that subcategory; a category without subcategories leads to itself. The parent's own page stays
 * (breadcrumbs, sitemap, Google).
 */
export const menuTarget = (category: Category, categories: Category[]): Category =>
  categories.find((c) => c.data.parent?.id === category.id) ?? category;

/** Products of a category, its subcategories included. */
export const inCategory = (products: Product[], category: Category, categories: Category[]): Product[] => {
  const ids = new Set([category.id, ...categories.filter((c) => c.data.parent?.id === category.id).map((c) => c.id)]);
  return products.filter((p) => [p.data.category, ...p.data.extraCategories].some((c) => c && ids.has(c.id)));
};

/**
 * Categories with at least one public product (its subcategories included). Only these get a page, a link and a sitemap entry -
 * an empty one appears by itself once a product is added to it.
 */
export async function shopCategories(products: Product[]): Promise<Category[]> {
  const all = await allCategories();
  return all.filter((c) => inCategory(products, c, all).length > 0);
}

/** "3 dni roboczych" - fulfilment times in the terms of sale, on the delivery page, in the cart and the order form. */
const workingDays = (n: number) => fill(plural(n, legal.workingDays), { n });

/** Fulfilment times as text: standard, and for an order with more than `from` candles (handmade, takes longer). */
export const fulfillmentTimes = (s: Settings) => ({
  days: workingDays(s.fulfillmentDays),
  bulkDays: workingDays(s.bulkFulfillmentDays),
  from: s.bulkFulfillmentFrom,
});

export async function settings(): Promise<Settings> {
  const e = await getEntry('settings', 'shop');
  if (!e) throw new Error(shopErrors.missingSettings);
  return e.data;
}

/** Scent list and the products that offer it (an empty list = no choice anywhere). */
export async function variantOptions(): Promise<VariantOptions> {
  const [s, products] = await Promise.all([settings(), publicProducts()]);
  const withChoice = s.scents.length > 0 ? products.filter(hasVariants) : [];
  return {
    scents: s.scents,
    products: withChoice.map((p) => p.id),
    natural: products.filter(isBeeswax).map((p) => p.id),
  };
}

/** Cart configuration in minor units (grosze) - the only conversion point for shop settings. */
export async function shopConfig(): Promise<ShopConfig> {
  const s = await settings();
  return {
    shipping: toMinor(s.shippingLocker),
    freeFrom: s.freeShippingFrom !== undefined ? toMinor(s.freeShippingFrom) : undefined,
    promo2plus1: s.promo2plus1,
    options: await variantOptions(),
  };
}

/** schema.org availability for the product status. */
export function schemaAvailability(p: ProductData) {
  if (p.status === 'comingSoon') return 'https://schema.org/PreOrder';
  return isInStock(p) ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock';
}
