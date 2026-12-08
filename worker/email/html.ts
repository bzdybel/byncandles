/**
 * HTML version of the order confirmation - the shop's colours and wordmark, readable in Gmail, Apple Mail and Outlook.
 * Email HTML rules: tables for layout, inline styles only, no web fonts (the logo is a PNG: public/email/logo.png),
 * light colour scheme forced. Every value from the order is escaped - the customer's name and notes are user input.
 * Pure function; texts: src/i18n/pl.ts → `emailHtml`, `emails`, `variants`.
 */
import { cart, emailHtml as h, emails as t, variants } from '../../src/i18n/pl.ts';
import { fill } from '../../src/lib/i18n.ts';
import { formatMinor } from '../../src/lib/money.ts';
import { SITE } from '../../src/lib/site.ts';
import type { Order, OrderItem } from '../domain/order.ts';

/** Palette from src/styles/global.css. */
const C = {
  bg: '#f5eee5',
  surface: '#fbf8f3',
  latte: '#eadfd0',
  ink: '#3d322b',
  onInk: '#f8f1e8',
  onInkMuted: '#d6c8b8',
  border: '#dfd2c2',
  text: '#2f2620',
  muted: '#665849',
  accent: '#8a4f35',
} as const;
const SERIF = "'Cormorant Garamond', Georgia, 'Times New Roman', serif";
const SANS = "'Jost', 'Helvetica Neue', Helvetica, Arial, sans-serif";
/** Wordmark rendered at 3× from the site font (906 × 138 px). */
const LOGO = { path: '/email/logo.png', width: 220, height: 34 };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
/** Escapes and keeps line breaks (notes). */
const escLines = (s: string) => esc(s).replace(/\r?\n/g, '<br>');

const row = (label: string, value: string, opts: { strong?: boolean; color?: string } = {}) => `
  <tr>
    <td style="padding:6px 0;font:${opts.strong ? '500 17px' : '400 14px'}/1.5 ${SANS};color:${opts.strong ? C.text : C.muted};">${label}</td>
    <td align="right" style="padding:6px 0;font:${opts.strong ? '500 17px' : '400 14px'}/1.5 ${SANS};color:${opts.color ?? C.text};white-space:nowrap;">${value}</td>
  </tr>`;

function itemRows(items: OrderItem[]): string {
  return items
    .map((i) => {
      const variantLines = (i.variants ?? [])
        .map((v) => {
          const label = esc(fill(h.variant, { color: v.color, scent: v.scent }));
          const qty = i.variants!.length > 1 ? `${esc(fill(h.qty, { qty: v.qty }))} · ` : '';
          return `<div style="margin-top:4px;font:400 13px/1.5 ${SANS};color:${C.muted};">${qty}${label}</div>`;
        })
        .join('');
      return `
  <tr>
    <td style="padding:16px 0;border-bottom:1px solid ${C.border};vertical-align:top;">
      <div style="font:500 20px/1.3 ${SERIF};color:${C.text};">${esc(i.name)} <span style="font:400 14px ${SANS};color:${C.muted};">× ${i.quantity}</span></div>
      ${variantLines}
    </td>
    <td align="right" style="padding:16px 0 16px 16px;border-bottom:1px solid ${C.border};vertical-align:top;font:400 15px/1.5 ${SANS};color:${C.text};white-space:nowrap;">${formatMinor(i.unitPrice * i.quantity)}</td>
  </tr>`;
    })
    .join('');
}

export function customerConfirmationHtml(order: Order, items: OrderItem[], origin: string, { uniqueNote = true }: { uniqueNote?: boolean } = {}): string {
  const firstName = order.customerName.split(/\s+/)[0];
  const link = (href: string, label: string, color: string = C.accent) =>
    `<a href="${esc(href)}" style="color:${color};text-decoration:underline;">${esc(label)}</a>`;
  const [signName, signBrand] = t.customerSignature.split('\n');

  return `<!DOCTYPE html>
<html lang="pl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${esc(fill(t.customerSubject, { number: order.number }))}</title>
</head>
<body style="margin:0;padding:0;background:${C.bg};-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(fill(h.preheader, { number: order.number }))}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.bg};">
<tr><td align="center" style="padding:32px 12px 40px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;">

  <tr><td align="center" style="padding:4px 0 28px;">
    <a href="${esc(origin)}" style="text-decoration:none;"><img src="${esc(origin + LOGO.path)}" width="${LOGO.width}" height="${LOGO.height}" alt="by N. candles" style="display:block;border:0;width:${LOGO.width}px;height:auto;font:italic 28px ${SERIF};color:${C.text};"></a>
  </td></tr>

  <tr><td style="background:${C.surface};border:1px solid ${C.border};border-radius:14px;padding:40px 36px 36px;">
    <p style="margin:0 0 10px;font:500 12px/1.4 ${SANS};letter-spacing:2px;text-transform:uppercase;color:${C.accent};">${esc(h.eyebrow)}</p>
    <h1 style="margin:0 0 16px;font:500 34px/1.15 ${SERIF};color:${C.text};">${esc(fill(t.customerGreeting, { name: firstName }))}</h1>
    <p style="margin:0 0 28px;font:400 16px/1.65 ${SANS};color:${C.text};">${esc(t.customerIntro)}</p>

    <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
      <td style="background:${C.latte};border-radius:999px;padding:7px 16px;font:500 13px/1 ${SANS};letter-spacing:1px;color:${C.text};">${esc(fill(h.order, { number: order.number }))}</td>
    </tr></table>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:12px;">
      ${itemRows(items)}
    </table>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:14px;">
      ${row(h.subtotal, formatMinor(order.itemsTotal))}
      ${order.discount ? row(order.promoCode ? esc(fill(h.discountCode, { code: order.promoCode })) : h.discount, `−${formatMinor(order.discount)}`, { color: '#4f6b4a' }) : ''}
      ${row(esc(fill(h.shipping, { locker: order.deliveryPointId })), order.deliveryCost ? formatMinor(order.deliveryCost) : esc(cart.free))}
      <tr><td colspan="2" style="padding-top:8px;border-bottom:1px solid ${C.border};font-size:0;line-height:0;">&nbsp;</td></tr>
      ${row(h.total, formatMinor(order.total), { strong: true })}
    </table>

    ${order.gift || order.notes ? `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:18px;">
      ${order.gift ? row(h.gift, h.giftYes) : ''}
      ${order.notes ? `<tr><td colspan="2" style="padding:6px 0;font:400 14px/1.6 ${SANS};color:${C.muted};">${esc(h.notes)}: <span style="color:${C.text};">${escLines(order.notes)}</span></td></tr>` : ''}
    </table>` : ''}

    ${uniqueNote ? `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:28px;">
      <tr><td style="background:${C.latte};border-radius:10px;padding:18px 20px;font:italic 400 17px/1.5 ${SERIF};color:${C.text};">${esc(variants.unique)}</td></tr>
    </table>` : ''}

    <h2 style="margin:32px 0 10px;font:500 24px/1.2 ${SERIF};color:${C.text};">${esc(h.nextTitle)}</h2>
    <p style="margin:0 0 8px;font:400 15px/1.65 ${SANS};color:${C.text};">${esc(t.customerShipping)}</p>
    <p style="margin:0 0 28px;font:400 15px/1.65 ${SANS};color:${C.text};">${esc(t.customerQuestions)}</p>

    <p style="margin:0;font:italic 500 28px/1.1 ${SERIF};color:${C.accent};">${esc(signName)}</p>
    <p style="margin:4px 0 0;font:400 13px/1.4 ${SANS};letter-spacing:1px;color:${C.muted};">${esc(signBrand ?? '')}</p>
  </td></tr>

  <tr><td style="padding-top:16px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
      <tr><td style="background:${C.ink};border-radius:14px;padding:28px 36px;">
        <p style="margin:0 0 6px;font:500 20px/1.3 ${SERIF};color:${C.onInk};">${esc(h.returnsTitle)}</p>
        <p style="margin:0 0 14px;font:400 14px/1.6 ${SANS};color:${C.onInkMuted};">${esc(h.returns)}</p>
        <p style="margin:0;font:400 13px/1.8 ${SANS};color:${C.onInkMuted};">
          ${link(`${origin}/dostawa-i-zwroty/#zwroty`, h.returnsLink, C.onInk)} &nbsp;·&nbsp;
          ${link(`${origin}/regulamin/`, h.terms, C.onInk)} &nbsp;·&nbsp;
          ${link(`${origin}/sklep/`, h.shop, C.onInk)} &nbsp;·&nbsp;
          ${link(SITE.instagram, h.instagram, C.onInk)}
        </p>
      </td></tr>
    </table>
  </td></tr>

</table>
</td></tr>
</table>
</body>
</html>`;
}
