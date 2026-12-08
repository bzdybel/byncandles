/** Helpers for the texts from `src/i18n/pl.ts`. Pure, dependency-free - they work on the server and in the browser. */

/** Substitutes variables: fill('{n} left', { n: 2 }) → '2 left' */
export function fill(template: string, vars: Record<string, string | number> = {}): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => (key in vars ? String(vars[key]) : match));
}

/** Polish plural forms: plural(n, [one, few, many]) - e.g. 1 → one, 2-4 → few, 5 → many */
export function plural(n: number, [one, few, many]: readonly [string, string, string]): string {
  if (n === 1) return one;
  const d = n % 10;
  const t = n % 100;
  return d >= 2 && d <= 4 && (t < 12 || t > 14) ? few : many;
}

const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (v: string) => v.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);

/** fill() for HTML templates from translations: the values are escaped, the template's own markup is kept. */
export function fillHtml(template: string, vars: Record<string, string | number> = {}): string {
  return fill(template, Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, escapeHtml(String(v))])));
}

/**
 * Shortens text for a meta description: whole sentences that fit in `max` characters,
 * else whole words + "…" - never cut mid-word.
 */
export function clip(text: string, max = 160): string {
  const t = text.trim().replace(/\s+/g, ' ');
  if (t.length <= max) return t;
  const head = t.slice(0, max);
  const sentenceEnd = Math.max(head.lastIndexOf('. '), head.lastIndexOf('! '), head.lastIndexOf('? '));
  if (sentenceEnd >= max / 3) return head.slice(0, sentenceEnd + 1);
  const words = t.slice(0, max - 1);
  const space = words.lastIndexOf(' ');
  return `${(space > 0 ? words.slice(0, space) : words).replace(/[\s,;:–-]+$/, '')}…`;
}
