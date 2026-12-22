/** How the site's pages write numbers and dates. */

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

/** A projection's reliability, as the board writes it: to two decimals, 0.86. */
export function reliabilityText(reliability: number): string {
  return reliability.toFixed(2)
}

/** A median of values stored to one decimal, such as Projected WAR (approx.): to one decimal,
 * or two when it falls halfway between two tenths. 1.4, 0.75. */
export function medianOfTenths(value: number): string {
  return value.toFixed(2).replace(/0$/, '')
}

/** A count of years, as a sentence writes it: 1 year, 3 years. */
export function years(value: number): string {
  return `${value} ${value === 1 ? 'year' : 'years'}`
}

/** Lists items as a sentence does: "C, 1B, and DH". */
export const LIST = new Intl.ListFormat('en', { type: 'conjunction' })

/** Two seasons as baseball writes a span of them: 2023–25. */
export function seasonRange(first: number, last: number): string {
  return `${first}–${String(last % 100).padStart(2, '0')}`
}

/** Seasons from `first` to `last` as a page names them: one season as itself, 2027, or more as
 * a span, 2023–25. */
export function seasonSpan(first: number, last: number): string {
  return first === last ? String(first) : seasonRange(first, last)
}

const ORDINALS = new Intl.PluralRules('en-US', { type: 'ordinal' })
const SUFFIXES: Partial<Record<Intl.LDMLPluralRule, string>> = { one: 'st', two: 'nd', few: 'rd' }

/** A whole number as an ordinal: 1st, 22nd, 83rd, 100th. */
export function ordinal(value: number): string {
  return `${value}${SUFFIXES[ORDINALS.select(value)] ?? 'th'}`
}

const WHOLE_DOLLARS = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
const MILLIONS = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 2 })

/** Dollars as a front office writes them: in millions from a million up, to one decimal or two
 * when the second isn't 0, $42.5M or $11.23M, and in whole dollars below it, $780,000. Less than
 * nothing takes a minus sign: −$30.67M. */
export function dollars(value: number): string {
  if (value < 0) return `−${dollars(-value)}`
  const written = roundedAsWritten(value)
  return written >= 1_000_000 ? `$${MILLIONS.format(written / 1_000_000)}M` : WHOLE_DOLLARS.format(written)
}

/** `value`, a dollar amount of zero or more, rounded as `dollars` writes it: to the nearest
 * $10,000 from a million up, and to the dollar below it. A page that adds up figures it shows adds
 * these, so the total it writes is the sum of the figures a reader sees. */
export function roundedAsWritten(value: number): number {
  return value >= 1_000_000 ? Math.round(value / 10_000) * 10_000 : Math.round(value)
}

// In UTC, so the server and the browser write the same day wherever they are.
const DAY = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' })

/** The day of an ISO 8601 date or time, in UTC, as a reader writes it: November 20, 2026. */
export function day(iso: string): string {
  return DAY.format(new Date(iso))
}
