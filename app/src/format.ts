/** How the board and the methodology page write numbers. */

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
