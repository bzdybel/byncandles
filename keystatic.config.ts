import { collection, config, fields, singleton } from '@keystatic/core';
import { brand, cms } from './src/i18n/pl.ts';
import { PRODUCT_STATUSES, WAX_TYPES } from './src/lib/product-options.ts';

/**
 * Content panel for the shop owner - /keystatic
 * Locally: 'local' storage (writes files). Production (GitHub sign-in) is a separate step.
 * Field keys mirror src/content.config.ts; labels live in src/i18n/pl.ts (`cms`).
 */
const p = cms.products;
const c = cms.categories;
const s = cms.settings;

export default config({
  storage: { kind: 'local' },
  locale: 'pl-PL',
  ui: {
    brand: { name: brand.name },
    navigation: {
      [cms.nav.shop]: ['products', 'categories'],
      [cms.nav.settings]: ['settings'],
    },
  },

  collections: {
    products: collection({
      label: p.label,
      slugField: 'name',
      path: 'src/content/products/*',
      format: { data: 'yaml' },
      columns: ['name', 'category', 'status'],
      schema: {
        name: fields.slug({
          name: { label: p.name, validation: { isRequired: true, length: { max: 80 } } },
          slug: { label: p.slug, description: p.slugHint },
        }),
        status: fields.select({
          label: p.status,
          options: PRODUCT_STATUSES.map((value) => ({ label: p.statuses[value], value })),
          defaultValue: 'hidden',
        }),
        featured: fields.checkbox({ label: p.featured, defaultValue: false }),
        fixedOptions: fields.checkbox({ label: p.fixedOptions, description: p.fixedOptionsHint, defaultValue: false }),
        category: fields.relationship({ label: p.category, collection: 'categories' }),
        extraCategories: fields.multiRelationship({ label: p.extraCategories, description: p.extraCategoriesHint, collection: 'categories' }),
        price: fields.number({ label: p.price, description: p.priceHint, step: 0.01, validation: { min: 0 } }),
        salePrice: fields.number({ label: p.salePrice, description: p.salePriceHint, step: 0.01, validation: { min: 0 } }),
        lowestPrice30Days: fields.number({
          label: p.lowestPrice30Days,
          description: p.lowestPrice30DaysHint,
          step: 0.01,
          validation: { min: 0 },
        }),
        stock: fields.integer({ label: p.stock, description: p.stockHint, defaultValue: 0, validation: { min: 0 } }),
        shortDescription: fields.text({
          label: p.shortDescription,
          description: p.shortDescriptionHint,
          validation: { isRequired: true, length: { max: 160 } },
        }),
        description: fields.text({ label: p.description, description: p.descriptionHint, multiline: true }),
        images: fields.array(
          fields.object({
            image: fields.image({
              label: p.image,
              directory: 'src/assets/products',
              publicPath: '../../assets/products/',
              validation: { isRequired: true },
            }),
            alt: fields.text({ label: p.imageAlt, description: p.imageAltHint, validation: { isRequired: true } }),
          }),
          {
            label: p.images,
            description: p.imagesHint,
            itemLabel: (item) => item.fields.alt.value || p.image,
            validation: { length: { min: 1 } },
          },
        ),
        scent: fields.object(
          {
            name: fields.text({ label: p.scentName, description: p.scentNameHint }),
            topNotes: fields.text({ label: p.topNotes }),
            heartNotes: fields.text({ label: p.heartNotes }),
            baseNotes: fields.text({ label: p.baseNotes }),
          },
          { label: p.scent },
        ),
        details: fields.object(
          {
            wax: fields.select({
              label: p.wax,
              options: WAX_TYPES.map((value) => ({ label: p.waxes[value], value })),
              defaultValue: 'soy',
            }),
            dimensions: fields.text({ label: p.dimensions, description: p.dimensionsHint }),
            wick: fields.text({ label: p.wick, description: p.wickHint }),
            weightGrams: fields.integer({ label: p.weightGrams, validation: { min: 0 } }),
            burnTimeHours: fields.integer({ label: p.burnTimeHours, validation: { min: 0 } }),
            container: fields.text({ label: p.container, description: p.containerHint }),
          },
          { label: p.details },
        ),
        safety: fields.text({ label: p.safety, description: p.safetyHint, multiline: true }),
        seo: fields.object(
          {
            title: fields.text({ label: p.seoTitle, validation: { length: { max: 60 } } }),
            description: fields.text({ label: p.seoDescription, validation: { length: { max: 160 } } }),
          },
          { label: p.seo },
        ),
      },
    }),

    categories: collection({
      label: c.label,
      slugField: 'name',
      path: 'src/content/categories/*',
      format: { data: 'yaml' },
      schema: {
        name: fields.slug({ name: { label: c.name, validation: { isRequired: true } } }),
        description: fields.text({ label: c.description, description: c.descriptionHint, multiline: true }),
        parent: fields.relationship({ label: c.parent, description: c.parentHint, collection: 'categories' }),
        blendsNote: fields.checkbox({ label: c.blendsNote, description: c.blendsNoteHint, defaultValue: false }),
        order: fields.integer({ label: c.order, defaultValue: 0 }),
        seo: fields.object(
          {
            title: fields.text({ label: c.seoTitle, description: c.seoTitleHint, validation: { length: { max: 60 } } }),
            description: fields.text({ label: c.seoDescription, validation: { length: { max: 160 } } }),
          },
          { label: c.seo },
        ),
      },
    }),
  },

  singletons: {
    settings: singleton({
      label: s.label,
      path: 'src/content/settings',
      format: { data: 'yaml' },
      schema: {
        email: fields.text({ label: s.email }),
        defaultPrice: fields.number({ label: s.defaultPrice, description: s.defaultPriceHint, step: 0.01 }),
        shippingLocker: fields.number({ label: s.shippingLocker, step: 0.01, defaultValue: 0 }),
        shippingCourier: fields.number({ label: s.shippingCourier, step: 0.01 }),
        freeShippingFrom: fields.number({ label: s.freeShippingFrom, step: 0.01 }),
        promo2plus1: fields.checkbox({ label: s.promo2plus1, description: s.promo2plus1Hint, defaultValue: false }),
        scents: fields.array(fields.text({ label: s.scent, validation: { isRequired: true, length: { max: 60 } } }), {
          label: s.scents,
          description: s.scentsHint,
          itemLabel: (item) => item.value || s.scent,
        }),
        fulfillmentDays: fields.integer({ label: s.fulfillmentDays, description: s.fulfillmentDaysHint, defaultValue: 3 }),
        bulkFulfillmentFrom: fields.integer({ label: s.bulkFulfillmentFrom, description: s.bulkFulfillmentFromHint, defaultValue: 3 }),
        bulkFulfillmentDays: fields.integer({ label: s.bulkFulfillmentDays, description: s.bulkFulfillmentDaysHint, defaultValue: 7 }),
        seasonal: fields.object(
          {
            enabled: fields.checkbox({ label: s.seasonalEnabled, description: s.seasonalEnabledHint, defaultValue: false }),
            bar: fields.checkbox({ label: s.seasonalBar, description: s.seasonalBarHint, defaultValue: true }),
            until: fields.date({ label: s.seasonalUntil, description: s.seasonalUntilHint }),
            lastOrder: fields.date({ label: s.seasonalLastOrder, description: s.seasonalLastOrderHint }),
          },
          { label: s.seasonal },
        ),
        seller: fields.object(
          {
            name: fields.text({ label: s.sellerName, validation: { isRequired: true } }),
            address: fields.text({ label: s.sellerAddress, validation: { isRequired: true } }),
          },
          { label: s.seller },
        ),
        manufacturer: fields.object(
          {
            name: fields.text({ label: s.manufacturerName }),
            address: fields.text({ label: s.manufacturerAddress, multiline: true }),
            contact: fields.text({ label: s.manufacturerContact }),
          },
          { label: s.manufacturer },
        ),
      },
    }),
  },
});
