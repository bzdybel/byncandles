// @ts-check
import { defineConfig, fontProviders } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import react from '@astrojs/react';
import keystatic from '@keystatic/astro';
import { NOINDEX_PATHS, SITE_URL } from './src/lib/site.ts';

// The Keystatic panel (/keystatic) currently runs only locally (`npm run dev`),
// so production stays 100% static. GitHub mode for production is a separate step.
const isDev = process.argv.includes('dev');

// https://astro.build/config
export default defineConfig({
  site: SITE_URL,
  // Cloudflare serves /page/index.html at /page/ - we keep a single canonical variant.
  trailingSlash: 'always',
  // The "About me" page was removed - old links redirect to the home page.
  redirects: { '/o-mnie/': '/' },
  build: { format: 'directory', inlineStylesheets: 'auto' },
  prefetch: { prefetchAll: true, defaultStrategy: 'hover' },
  image: { responsiveStyles: false },
  // Fonts are downloaded at build time and served from our domain (no requests to Google = GDPR + speed).
  fonts: [
    {
      provider: fontProviders.fontsource(),
      name: 'Cormorant Garamond',
      cssVariable: '--font-display',
      weights: ['400', '500'],
      styles: ['normal', 'italic'],
      subsets: ['latin', 'latin-ext'],
      fallbacks: ['Georgia', 'serif'],
    },
    {
      provider: fontProviders.fontsource(),
      name: 'Jost',
      cssVariable: '--font-body',
      weights: ['300 500'], // variable font: 1 file per character subset instead of 3
      styles: ['normal'],
      subsets: ['latin', 'latin-ext'],
      fallbacks: ['system-ui', 'sans-serif'],
    },
    {
      // "by N. candles" wordmark - high-contrast italic
      provider: fontProviders.fontsource(),
      name: 'Bodoni Moda',
      cssVariable: '--font-logo',
      weights: ['500'],
      styles: ['italic'],
      subsets: ['latin', 'latin-ext'],
      fallbacks: ['Georgia', 'serif'],
    },
    {
      // Handwritten script - highlighted words in headings
      provider: fontProviders.fontsource(),
      name: 'Corinthia',
      cssVariable: '--font-script',
      weights: ['400'],
      styles: ['normal'],
      subsets: ['latin', 'latin-ext'],
      fallbacks: ['cursive'],
    },
  ],
  integrations: [
    sitemap({
      filter: (page) => !NOINDEX_PATHS.includes(new URL(page).pathname) && !new URL(page).pathname.startsWith('/admin/'),
    }),
    ...(isDev ? [react(), keystatic()] : []),
  ],
});
