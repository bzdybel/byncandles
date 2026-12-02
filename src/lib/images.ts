/** Photos from the @by_n.candles feed (copyright: by N. candles). Alt texts: `images` in src/i18n/pl.ts. */
import type { ImageMetadata } from 'astro';
import { images as alt } from '../i18n/pl.ts';
import roses from '../assets/site/soy-candles-powder-roses.webp';
import shells from '../assets/site/soy-candles-shells.webp';
import heatherRose from '../assets/site/candle-heather-rose.webp';
import highlandCows from '../assets/site/candles-highland-cows.webp';
import beeswax from '../assets/site/beeswax-candles-buddha-bulldog.webp';
import teddyBears from '../assets/site/candles-teddy-bears-pink-white.webp';
import hen from '../assets/site/candle-pink-hen.webp';
import bulldog from '../assets/site/candle-french-bulldog.webp';
import inGlass from '../assets/site/candle-in-glass-orange-cinnamon.webp';
import processWick from '../assets/site/process-candle-wick.webp';
import processScent from '../assets/site/process-fragrance-oil.webp';
import processPouring from '../assets/site/process-pouring-wax.webp';
import giftGreenGlass from '../assets/site/candle-green-glass-orange-cinnamon.webp';
import giftAlpaca from '../assets/site/gift-wrapped-alpaca.webp';
import moai from '../assets/site/candle-moai.webp';
import skull from '../assets/site/candle-pink-skull.webp';
import cowInMoss from '../assets/site/candle-cow-in-moss.webp';
import david from '../assets/site/candle-david-bust.webp';
import alpacas from '../assets/site/candles-alpacas-fence.webp';
import lavender from '../assets/site/candles-lavender-book.webp';
import buddha from '../assets/site/candles-buddha-elephant.webp';
import lemon from '../assets/site/candle-lemon.webp';

export interface SiteImage { src: ImageMetadata; alt: string }

const sources = {
  roses, shells, heatherRose, highlandCows, beeswax, teddyBears, hen, bulldog, inGlass,
  processWick, processScent, processPouring, giftGreenGlass, giftAlpaca, moai, skull,
  cowInMoss, david, alpacas, lavender, buddha, lemon,
} satisfies Record<keyof typeof alt, ImageMetadata>;

export const IMG = Object.fromEntries(
  Object.entries(sources).map(([key, src]) => [key, { src, alt: alt[key as keyof typeof alt] }]),
) as Record<keyof typeof sources, SiteImage>;
