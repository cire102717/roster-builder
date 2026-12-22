import type { ReactNode } from 'react'
import type { ValueColumn } from '../board-list.ts'
import { dollars } from '../format.ts'
import type { Valuation } from '../valuation.ts'

/** What a value column shows for a hitter with `valuation`: their surplus value, or a free agent's
 * break-even salary a year, said plainly when it's below the minimum salary, so it's never read
 * as an offer. The column for the measure they don't have shows a dash, which a screen reader
 * reads as None. */
export function measureText(kind: ValueColumn['kind'], valuation: Valuation): ReactNode {
  if (kind === 'surplus value') return valuation.measure === 'surplus value' ? dollars(valuation.surplusValue) : NONE
  if (valuation.measure !== 'break-even salary') return NONE
  return valuation.breakEven === 'below the minimum salary'
    ? 'Below the minimum salary'
    : `Up to ${dollars(valuation.breakEven.dollars)} a year`
}

const NONE = (
  <>
    <span aria-hidden="true">—</span>
    <span className="sr-only">None</span>
  </>
)
