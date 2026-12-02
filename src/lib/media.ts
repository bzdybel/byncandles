/** Shared image settings - a single place for formats and derived sizes. */
import type { ImageOutputFormat } from 'astro';

/** All photos on the site in WebP: fast encoding (also in `astro dev`) and support in every browser. */
export const FORMATS: ImageOutputFormat[] = ['webp'];
/** Format of the <img> in <picture> (fallback) - also WebP, so no JPG is generated or served. */
export const FALLBACK: ImageOutputFormat = 'webp';
/** Cart thumbnail (72×90 px at 2x). */
export const THUMB = { width: 144, format: 'webp', quality: 70 } as const;
/** Image for Open Graph and Google - the only JPEG: link previews (Messenger, WhatsApp, Facebook) do not always read WebP. Never served to visitors. */
export const SHARE = { width: 1200, format: 'jpeg', quality: 80 } as const;
