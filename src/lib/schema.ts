/** schema.org structured data (JSON-LD) - built in one place, pages only embed it. */
import { brand, seoText, wax } from '../i18n/pl.ts';
import { fill } from './i18n.ts';
import { toMinor } from './money.ts';
import { currentPrice, productTitle, schemaAvailability, productUrl, type Category, type Product, type Settings } from './shop.ts';
import { SITE, SITE_URL } from './site.ts';

const RETURN_DAYS = 14;
/** InPost delivery after dispatch - as stated on /dostawa-i-zwroty/ ("zwykle 1-2 dni robocze od nadania"). */
const TRANSIT_DAYS = { min: 1, max: 2 };
export const ORGANIZATION_ID = `${SITE_URL}/#organization`;
const days = (min: number, max: number) => ({ '@type': 'QuantitativeValue', minValue: min, maxValue: max, unitCode: 'DAY' });

/**
 * The shop as an entity - emitted on every page, so `seller`/`publisher` references always resolve.
 * alternateName: the spellings people type into Google ("by n candles", "byncandles").
 */
export function organizationJsonLd(opts: { email?: string; image?: string }) {
  return {
    '@type': ['Organization', 'OnlineStore'],
    '@id': ORGANIZATION_ID,
    name: brand.name,
    alternateName: [...brand.alternateNames],
    url: `${SITE_URL}/`,
    logo: `${SITE_URL}/favicon-192.png`, // square - Google crops logos to a square/circle
    ...(opts.image && { image: opts.image }),
    sameAs: [SITE.instagram],
    founder: { '@type': 'Person', name: brand.author },
    ...(opts.email && {
      email: opts.email,
      contactPoint: { '@type': 'ContactPoint', contactType: 'customer service', email: opts.email, availableLanguage: 'pl' },
    }),
  };
}

/** WebSite name = the site name Google shows above the result. */
export function websiteJsonLd() {
  return {
    '@type': 'WebSite',
    '@id': `${SITE_URL}/#website`,
    name: brand.name,
    alternateName: [...brand.alternateNames],
    url: `${SITE_URL}/`,
    inLanguage: 'pl-PL',
    publisher: { '@id': ORGANIZATION_ID },
  };
}

/** Product list of /sklep/ and category pages - url + name only (full Product markup lives on the product pages). */
export function itemListJsonLd(products: Product[]) {
  return {
    '@type': 'ItemList',
    itemListElement: products.map((product, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      url: new URL(productUrl(product), SITE_URL).href,
      name: productTitle(product.data),
    })),
  };
}
const money = (pln: number) => (toMinor(pln) / 100).toFixed(2);

export function productJsonLd(product: Product, opts: { category?: Category; settings: Settings; images: string[] }) {
  const p = product.data;
  const url = new URL(productUrl(product), SITE_URL).href;
  const freeFrom = opts.settings.freeShippingFrom;
  const shipsFree = freeFrom !== undefined && currentPrice(p) >= freeFrom;
  return {
    '@type': 'Product',
    '@id': `${url}#product`,
    name: productTitle(p), // same as <title> and the Merchant Center feed
    url,
    description: p.description?.trim() || p.shortDescription,
    image: opts.images,
    sku: product.id,
    brand: { '@type': 'Brand', name: brand.name },
    ...(opts.category && { category: opts.category.data.name }),
    ...(p.details?.wax && { material: fill(seoText.material, { wax: wax[p.details.wax] }) }),
    ...(p.details?.weightGrams && { weight: { '@type': 'QuantitativeValue', value: p.details.weightGrams, unitCode: 'GRM' } }),
    offers: {
      '@type': 'Offer',
      url,
      priceCurrency: 'PLN',
      price: money(currentPrice(p)),
      availability: schemaAvailability(p),
      itemCondition: 'https://schema.org/NewCondition',
      seller: { '@id': ORGANIZATION_ID },
      shippingDetails: {
        '@type': 'OfferShippingDetails',
        // Price of shipping this one candle alone: free when it reaches the free-shipping threshold by itself.
        shippingRate: { '@type': 'MonetaryAmount', value: money(shipsFree ? 0 : opts.settings.shippingLocker), currency: 'PLN' },
        shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'PL' },
        deliveryTime: {
          '@type': 'ShippingDeliveryTime',
          handlingTime: days(0, opts.settings.fulfillmentDays),
          transitTime: days(TRANSIT_DAYS.min, TRANSIT_DAYS.max),
        },
      },
      hasMerchantReturnPolicy: {
        '@type': 'MerchantReturnPolicy',
        applicableCountry: 'PL',
        merchantReturnLink: `${SITE_URL}/dostawa-i-zwroty/`,
        returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
        merchantReturnDays: RETURN_DAYS,
        returnMethod: 'https://schema.org/ReturnByMail',
        // The customer pays for sending the candle back; we refund the price and the original delivery (/dostawa-i-zwroty/).
        returnFees: 'https://schema.org/ReturnFeesCustomerResponsibility',
        refundType: 'https://schema.org/FullRefund',
      },
    },
  };
}
