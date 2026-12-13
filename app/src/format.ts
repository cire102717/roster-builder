/** How the site's pages write numbers. */

/** A decimal as baseball writes one, to `digits` places without the leading zero: .345. */
export function baseballDecimal(value: number, digits: number): string {
  return value.toFixed(digits).replace(/^0\./, '.')
}

/** A whole number, rounded as Tango's published projections are: a half goes to the even number. */
export function whole(value: number | undefined): number | undefined {
  if (value === undefined) {
    return undefined
  }
  const nearest = Math.round(value)
  return Math.abs(value % 1) === 0.5 && nearest % 2 !== 0 ? nearest - 1 : nearest
}

/** A median of values stored to one decimal, such as Projected WAR (approx.): to one decimal,
 * or two when it falls halfway between two tenths. 1.4, 0.75. */
export function medianOfTenths(value: number): string {
  return value.toFixed(2).replace(/0$/, '')
}

/** Lists items as a sentence does: "C, 1B, and DH". */
export const LIST = new Intl.ListFormat('en', { type: 'conjunction' })

/** Two seasons as baseball writes a span of them: 2023–25. */
export function seasonRange(first: number, last: number): string {
  return `${first}–${String(last % 100).padStart(2, '0')}`
}

const ORDINALS = new Intl.PluralRules('en-US', { type: 'ordinal' })
const SUFFIXES: Partial<Record<Intl.LDMLPluralRule, string>> = { one: 'st', two: 'nd', few: 'rd' }

/** A whole number as an ordinal: 1st, 22nd, 83rd, 100th. */
export function ordinal(value: number): string {
  return `${value}${SUFFIXES[ORDINALS.select(value)] ?? 'th'}`
}

const WHOLE_DOLLARS = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })

/** Dollars as a front office writes them: in millions to one decimal from a million up, $42.5M,
 * and in whole dollars below it, $780,000. */
export function dollars(value: number): string {
  return value >= 1_000_000 ? `$${(value / 1_000_000).toFixed(1)}M` : WHOLE_DOLLARS.format(value)
}

const DAY = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' })

/** A day written as YYYY-MM-DD, as a reader writes it: November 20, 2026. */
export function day(isoDate: string): string {
  return DAY.format(new Date(isoDate))
}
