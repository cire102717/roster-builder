import { percentileStep } from '../design/tokens.ts'
import { ordinal } from '../format.ts'
import type { MetricPercentile } from '../percentiles.ts'

/** A percentile bar: a horizontal track filled to `percentile`% in the percentile scale's step for
 * that value. Hidden from assistive technology, which reads the number beside it.
 *
 * - `compact` (~40px long): used inside the board's percentile columns. Hidden when printed so
 *   printed cells show numbers only. On a highlighted row (`bg-primary`), the bar sits inside a
 *   white (`bg-background`) pill track so every step keeps at least 3:1 against what it sits on
 *   for every club.
 * - `large` (~150px long, 96px on a phone so the card's percentile table fits its width): reused
 *   by the player card's larger percentile bars. */
export function PercentileBar({
  percentile,
  size = 'compact',
  highlighted = false,
}: {
  percentile: number
  size?: 'compact' | 'large'
  highlighted?: boolean
}) {
  const stepColor = `var(--${percentileStep(percentile).name})`
  if (size === 'large') {
    return (
      <span
        aria-hidden="true"
        className="inline-block h-2.5 w-24 shrink-0 rounded-full bg-muted align-middle sm:w-37 print:[print-color-adjust:exact]"
      >
        <span className="block h-full rounded-full" style={{ width: `${percentile}%`, backgroundColor: stepColor }} />
      </span>
    )
  }
  return (
    <span
      aria-hidden="true"
      className={
        highlighted
          ? 'inline-block h-2.5 w-10 shrink-0 rounded-full bg-background p-0.5 align-middle print:hidden'
          : 'inline-block h-2 w-10 shrink-0 rounded-full bg-muted align-middle print:hidden'
      }
    >
      <span className="block h-full rounded-full" style={{ width: `${percentile}%`, backgroundColor: stepColor }} />
    </span>
  )
}

/** One cell in the board's percentile column group (and the /design page's specimen): a compact
 * bar followed by the percentile number when ranked, the player card's wording for a DH who
 * doesn't field or an unranked value, or a dash (read as None by assistive technology) when the
 * hitter has no projection. */
export function BoardPercentileCell({
  result,
  highlighted = false,
}: {
  result: MetricPercentile | undefined
  highlighted?: boolean
}) {
  if (result === undefined) {
    return (
      <>
        <span aria-hidden="true">—</span>
        <span className="sr-only">None</span>
      </>
    )
  }
  if (result.kind === 'doesntField') return "Doesn't field"
  if (result.kind === 'unranked') return 'Not ranked'
  return (
    <span className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap print:inline">
      <PercentileBar percentile={result.percentile} highlighted={highlighted} />
      <span className="min-w-[3ch] text-right print:min-w-0">{result.percentile}</span>
    </span>
  )
}

/** One ranked cell in the player card's percentile table (and the /design page's specimen): the
 * board's percentile bar at its large size (~150px track) paired with the tabular percentile
 * number beside it in the text color. Assistive technology reads the percentile as an ordinal,
 * keeping the table's spoken text unchanged. */
export function PlayerCardPercentileBar({ percentile }: { percentile: number }) {
  return (
    <>
      <span className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap">
        <PercentileBar percentile={percentile} size="large" />
        <span aria-hidden="true" className="min-w-[3ch] text-right">
          {percentile}
        </span>
      </span>
      <span className="sr-only">{ordinal(percentile)} percentile</span>
    </>
  )
}
