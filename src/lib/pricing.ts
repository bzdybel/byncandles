/**
 * Cart pricing rules - pure functions, shared by the browser and (in the future) the orders API.
 * At payment time the server will be the source of truth: it will recalculate prices and reserve stock atomically,
 * because many customers may be buying the last unit at the same time. Here we compute a preview for the customer.
 */
import type { Minor } from './money.ts';
import { promoCodeDiscount, type PromoRule } from './promo.ts';
import type { VariantOptions } from './variants.ts';

export interface CartLine {
  id: string;
  price: Minor;
  qty: number;
}

export interface ShopConfig {
  shipping: Minor; // InPost parcel locker
  freeFrom?: Minor; // free delivery from (after discounts)
  promo2plus1: boolean;
  /** Colour and scent choice (lists + products); missing = no product has a choice. */
  options?: VariantOptions;
}

export interface Totals {
  count: number;
  subtotal: Minor;
  /** 2+1 promotion. */
  discount: Minor;
  /** Promo code (already subtracted from `total`); 0 = no code. */
  codeDiscount: Minor;
  shipping: Minor;
  total: Minor;
  /** How much is missing for free delivery; undefined when there is no threshold or it has been reached. */
  missingForFree?: Minor;
  /** Progress towards free delivery 0-1; undefined when there is no threshold. */
  freeProgress?: number;
}

/** 2+1: in every three units the cheapest is free - the discount is taken from the cheapest units in the whole cart. */
export function promoDiscount(lines: readonly CartLine[]): Minor {
  const units = lines.flatMap((l) => Array<Minor>(l.qty).fill(l.price)).sort((a, b) => a - b);
  return units.slice(0, Math.floor(units.length / 3)).reduce((sum, p) => sum + p, 0);
}

/** @param promo rule of an applied promo code - free delivery is decided before the code */
export function totals(lines: readonly CartLine[], cfg: ShopConfig, promo?: PromoRule): Totals {
  const count = lines.reduce((s, l) => s + l.qty, 0);
  const subtotal = lines.reduce((s, l) => s + l.price * l.qty, 0);
  const discount = cfg.promo2plus1 ? promoDiscount(lines) : 0;
  const net = subtotal - discount;
  const hasThreshold = cfg.freeFrom !== undefined;
  const isFree = hasThreshold && net >= cfg.freeFrom!;
  const shipping = count === 0 || isFree ? 0 : cfg.shipping;
  const codeDiscount = promo && count > 0 ? promoCodeDiscount(promo, { subtotal, discount, total: net + shipping }) : 0;
  return {
    count,
    subtotal,
    discount,
    codeDiscount,
    shipping,
    total: net + shipping - codeDiscount,
    missingForFree: hasThreshold && !isFree ? cfg.freeFrom! - net : undefined,
    freeProgress: hasThreshold ? Math.min(1, cfg.freeFrom! === 0 ? 1 : net / cfg.freeFrom!) : undefined,
  };
}
