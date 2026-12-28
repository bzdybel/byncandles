import { defineCollection, reference } from 'astro:content';
import { file, glob } from 'astro/loaders';
import { z } from 'astro/zod';
import { load as parseYaml } from 'js-yaml';
import { PRODUCT_STATUSES, WAX_TYPES } from './lib/product-options.ts';

/** Mirrors keystatic.config.ts - fields left empty in the panel arrive as null. */
const opt = <T extends z.ZodType>(s: T) => s.nullish().transform((v) => v ?? undefined);
const optText = opt(z.string()).transform((v) => (v?.trim() ? v.trim() : undefined));

const products = defineCollection({
  loader: glob({ pattern: '*.yaml', base: './src/content/products' }),
  schema: ({ image }) =>
    z
      .object({
        name: z.string(),
        status: z.enum(PRODUCT_STATUSES).default('hidden'),
        featured: z.boolean().default(false),
        /** No scent choice (e.g. a ready-made blend). Beeswax candles never have one - src/lib/shop.ts. */
        fixedOptions: z.boolean().nullish().transform((v) => v ?? false),
        category: opt(reference('categories')),
        /** Also listed in these categories; breadcrumbs, feed and "see also" use `category` only. */
        extraCategories: z.array(reference('categories')).nullish().transform((v) => v ?? []),
        /** Empty = shop default price (src/content/settings.yaml → defaultPrice). */
        price: opt(z.number().nonnegative()),
        salePrice: opt(z.number().nonnegative()),
        lowestPrice30Days: opt(z.number().nonnegative()),
        stock: z.number().int().nonnegative().nullish().transform((v) => v ?? 0),
        shortDescription: z.string().max(160),
        description: optText,
        images: z.array(z.object({ image: image(), alt: z.string().min(1) })).min(1),
        scent: opt(z.object({ name: optText, topNotes: optText, heartNotes: optText, baseNotes: optText })),
        details: opt(
          z.object({
            wax: opt(z.enum(WAX_TYPES)),
            dimensions: optText,
            wick: optText,
            weightGrams: opt(z.number().int()),
            burnTimeHours: opt(z.number().int()),
            container: optText,
          }),
        ),
        safety: optText,
        seo: opt(z.object({ title: optText, description: optText })),
      })
      // Sale price vs price (including the default one) is checked in src/lib/shop.ts - the price may come from settings.
      .refine((p) => p.salePrice === undefined || p.lowestPrice30Days !== undefined, {
        message: 'salePrice requires lowestPrice30Days (Omnibus directive).',
        path: ['lowestPrice30Days'],
      }),
});

const categories = defineCollection({
  loader: glob({ pattern: '*.yaml', base: './src/content/categories' }),
  schema: z.object({
    name: z.string(),
    description: optText,
    /** Parent category (one level only) - its page also lists this category's products. */
    parent: opt(reference('categories')),
    /** Paragraph after the description pointing to the ready-made scent blends (src/lib/shop.ts → BLENDS_CATEGORY). */
    blendsNote: z.boolean().nullish().transform((v) => v ?? false),
    order: z.number().int().nullish().transform((v) => v ?? 0),
    /** Google title and description - empty = the page heading and the first paragraph of the description. */
    seo: opt(z.object({ title: optText, description: optText })),
  }),
});

/** YYYY-MM-DD from the panel (a YAML parser may hand over a Date). */
const isoDay = z
  .union([z.date().transform((d) => d.toISOString().slice(0, 10)), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)])
  .nullish();

const settings = defineCollection({
  // Keystatic singleton - a single entry with id "shop".
  loader: file('./src/content/settings.yaml', {
    parser: (text) => ({ shop: (parseYaml(text) as Record<string, unknown>) ?? {} }),
  }),
  schema: z.object({
    email: optText,
    /** Price of every product without its own price - changing it reprices the whole catalog. */
    defaultPrice: opt(z.number().nonnegative()),
    shippingLocker: z.number().nonnegative().nullish().transform((v) => v ?? 0),
    shippingCourier: opt(z.number().nonnegative()),
    freeShippingFrom: opt(z.number().nonnegative()),
    promo2plus1: z.boolean().nullish().transform((v) => v ?? false),
    /** Scents the customer can choose from - the first one is preselected. Empty list = no choice. */
    scents: z.array(z.string().trim().min(1)).nullish().transform((v) => [...new Set(v ?? [])]),
    /** Working days from payment to dispatch (terms of sale, delivery page). */
    fulfillmentDays: z.number().int().positive().nullish().transform((v) => v ?? 3),
    /** Orders with more candles than this take longer (handmade) - up to bulkFulfillmentDays working days. */
    bulkFulfillmentFrom: z.number().int().positive().nullish().transform((v) => v ?? 3),
    bulkFulfillmentDays: z.number().int().positive().nullish().transform((v) => v ?? 7),
    /** Christmas decoration; dates as YYYY-MM-DD (Keystatic date field). */
    seasonal: z
      .object({ enabled: z.boolean().nullish(), bar: z.boolean().nullish(), until: isoDay, lastOrder: isoDay })
      .nullish()
      .transform((v) => ({ enabled: v?.enabled ?? false, bar: v?.bar ?? true, until: v?.until || undefined, lastOrder: v?.lastOrder || undefined })),
    /**
     * Seller (unregistered business): party to the contract in the terms of sale and data controller in the privacy
     * policy. Registering a company means changing both documents.
     */
    seller: z.object({ name: z.string().min(1), address: z.string().min(1) }),
    manufacturer: opt(z.object({ name: optText, address: optText, contact: optText })),
  }),
});

export const collections = { products, categories, settings };
