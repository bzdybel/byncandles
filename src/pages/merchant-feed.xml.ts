/**
 * Product feed for Google Merchant Center (free listings) - RSS 2.0 with the g: namespace, generated at build time.
 * Merchant Center fetches it on a schedule (Products → Add from file → link), so prices and stock follow each deploy.
 * Shipping and returns are set in Merchant Center itself (9.99 PLN, free from the threshold in settings).
 */
import type { APIRoute } from 'astro';
import { getImage } from 'astro:assets';
import { brand, seoText, wax } from '../i18n/pl.ts';
import { fill } from '../lib/i18n.ts';
import { toMinor } from '../lib/money.ts';
import { allCategories, isInStock, isOnSale, productTitle, productUrl, publicProducts } from '../lib/shop.ts';
import { SHARE } from '../lib/media.ts';
import { SITE_URL } from '../lib/site.ts';

const XML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
const esc = (v: string) => v.replace(/[&<>"']/g, (c) => XML_ESCAPES[c]);
const tag = (name: string, value: string | undefined) => (value ? `<g:${name}>${esc(value)}</g:${name}>` : '');
const pln = (amount: number) => `${(toMinor(amount) / 100).toFixed(2)} PLN`;
const MAX_IMAGES = 10; // 1 image_link + up to 10 additional_image_link
/** Google product taxonomy: "Dom i ogród > Ozdoby do domu i ogrodu > Zapachy do domu > Świece". */
const GOOGLE_CATEGORY_CANDLES = '588';

export const GET: APIRoute = async () => {
  const [products, categories] = await Promise.all([publicProducts(), allCategories()]);
  const items: string[] = [];
  for (const product of products) {
    const p = product.data;
    const images = await Promise.all(p.images.slice(0, MAX_IMAGES + 1).map((img) => getImage({ src: img.image, ...SHARE })));
    const [main, ...extra] = images.map((img) => new URL(img.src, SITE_URL).href);
    const category = categories.find((c) => c.id === p.category?.id);
    const parent = categories.find((c) => c.id === category?.data.parent?.id);
    // "preorder" would need an availability_date - coming-soon candles are listed as out of stock.
    const availability = isInStock(p) ? 'in_stock' : 'out_of_stock';
    items.push(
      [
        '<item>',
        tag('id', product.id),
        tag('title', productTitle(p)),
        tag('description', (p.description?.trim() || p.shortDescription).slice(0, 5000)),
        tag('link', new URL(productUrl(product), SITE_URL).href),
        tag('image_link', main),
        ...extra.map((url) => tag('additional_image_link', url)),
        tag('availability', availability),
        tag('price', pln(p.price)),
        isOnSale(p) ? tag('sale_price', pln(p.salePrice!)) : '',
        tag('condition', 'new'),
        tag('brand', brand.name),
        tag('identifier_exists', 'no'), // handmade - no GTIN/MPN
        tag('google_product_category', GOOGLE_CATEGORY_CANDLES),
        tag('product_type', [parent?.data.name, category?.data.name].filter(Boolean).join(' > ')),
        p.details?.wax ? tag('material', fill(seoText.material, { wax: wax[p.details.wax] })) : '',
        '</item>',
      ]
        .filter(Boolean)
        .join(''),
    );
  }
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0"><channel><title>${esc(brand.name)}</title><link>${SITE_URL}/</link><description>${esc(brand.description)}</description>
${items.join('\n')}
</channel></rss>
`;
  return new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
};
