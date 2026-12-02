/** schema.org structured data (JSON-LD) - built in one place, pages only embed it. */
import { brand } from '../i18n/pl.ts';
import { toMinor } from './money.ts';
import { currentPrice, schemaAvailability, productUrl, type Category, type Product, type Settings } from './shop.ts';
import { SITE_URL } from './site.ts';

const RETURN_DAYS = 14;
const money = (pln: number) => (toMinor(pln) / 100).toFixed(2);

export function productJsonLd(product: Product, opts: { category?: Category; settings: Settings; images: string[] }) {
  const p = product.data;
  const url = new URL(productUrl(product), SITE_URL).href;
  return {
    '@type': 'Product',
    '@id': `${url}#product`,
    name: p.name,
    description: p.shortDescription,
    image: opts.images,
    sku: product.id,
    brand: { '@type': 'Brand', name: brand.name },
    ...(opts.category && { category: opts.category.data.name }),
    ...(p.details?.weightGrams && { weight: { '@type': 'QuantitativeValue', value: p.details.weightGrams, unitCode: 'GRM' } }),
    offers: {
      '@type': 'Offer',
      url,
      priceCurrency: 'PLN',
      price: money(currentPrice(p)),
      availability: schemaAvailability(p),
      itemCondition: 'https://schema.org/NewCondition',
      seller: { '@id': `${SITE_URL}/#organization` },
      shippingDetails: {
        '@type': 'OfferShippingDetails',
        shippingRate: { '@type': 'MonetaryAmount', value: money(opts.settings.shippingLocker), currency: 'PLN' },
        shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'PL' },
      },
      hasMerchantReturnPolicy: {
        '@type': 'MerchantReturnPolicy',
        applicableCountry: 'PL',
        returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
        merchantReturnDays: RETURN_DAYS,
        returnMethod: 'https://schema.org/ReturnByMail',
      },
    },
  };
}
