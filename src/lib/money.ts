/**
 * Amounts: the content panel takes złoty, all logic and payments work in minor units (grosze, integers).
 * The złoty → minor units conversion happens only here.
 */
export type Minor = number;

export const toMinor = (pln: number): Minor => Math.round(pln * 100);

const plnFormat = new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN' });

export const formatMinor = (m: Minor): string => plnFormat.format(m / 100);

/** Shorthand for values from the content panel (złoty). */
export const formatPln = (pln: number): string => formatMinor(toMinor(pln));
