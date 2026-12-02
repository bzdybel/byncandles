import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fill, fillHtml, plural } from '../src/lib/i18n.ts';
import { legal } from '../src/i18n/pl.ts';
import { privacyPolicy, termsOfSale } from '../src/i18n/legal.pl.ts';

test('fillHtml: values from the content panel are escaped, the translation markup is kept', () => {
  const html = fillHtml('<li>Seller: <strong>{sellerName}</strong>, <a href="mailto:{email}">{email}</a></li>', {
    sellerName: '<img src=x onerror=alert(1)> & "Co"',
    email: 'a@b.pl"><script>',
  });
  assert.equal(
    html,
    '<li>Seller: <strong>&lt;img src=x onerror=alert(1)&gt; &amp; &quot;Co&quot;</strong>, <a href="mailto:a@b.pl&quot;&gt;&lt;script&gt;">a@b.pl&quot;&gt;&lt;script&gt;</a></li>',
  );
});

test('legal documents use only known placeholders and unique anchor ids', () => {
  const known = new Set(['brand', 'host', 'sellerName', 'sellerAddress', 'email', 'days']);
  for (const doc of [termsOfSale, privacyPolicy]) {
    const texts = [...doc.summary, ...doc.sections.flatMap((s) => [s.title, s.heading, s.html])];
    const used = texts.flatMap((t) => [...t.matchAll(/\{(\w+)\}/g)].map((m) => m[1]));
    assert.deepEqual(used.filter((p) => !known.has(p)), [], 'unknown placeholder would be shown to the customer as text');
    const ids = doc.sections.map((s) => s.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const id of ids) assert.match(id, /^[a-z]+(-[a-z]+)*$/, 'anchor ids in English kebab-case');
  }
  const links = termsOfSale.sections.flatMap((s) => [...s.html.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]));
  for (const id of links) assert.ok(termsOfSale.sections.some((s) => s.id === id), `in-page link #${id} has a target`);
});

test('working days: Polish plural forms (1 / 2-4 / 5+, teens use the 5+ form)', () => {
  const [one, few, many] = legal.workingDays;
  const form = (n: number) => fill(plural(n, legal.workingDays), { n });
  const expected: Array<[number, string]> = [[1, one], [2, few], [4, few], [5, many], [12, many], [22, few], [25, many]];
  for (const [n, template] of expected) assert.equal(form(n), fill(template, { n }), String(n));
});
