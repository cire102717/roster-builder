import { useId } from 'react'
import { baseballDecimal } from '../format.ts'
import type { StatcastSeason } from '../snapshot/snapshot.gen.ts'

const rate = (value: number) => `${value.toFixed(1)}%`
const speed = (value: number) => `${value.toFixed(1)} mph`
const average = (value: number) => baseballDecimal(value, 3)

/** The metrics shown: how well the hitter was expected to do and how they hit the ball, then their swing. */
const FACTS = [
  ['xwOBA', 'savant_xwoba', average],
  ["Savant's wOBA", 'savant_woba', average],
  ['Exit velocity', 'exit_velocity', speed],
  ['Hard-hit rate', 'hard_hit_pct', rate],
  ['Barrel rate', 'barrel_pct', rate],
  ['Ground-ball rate', 'gb_pct', rate],
  ['Bat speed', 'bat_speed', speed],
  ['Squared-up rate', 'squared_up_pct', rate],
  ['Whiff rate', 'whiff_pct', rate],
  ['Chase rate', 'chase_pct', rate],
] as const satisfies ReadonlyArray<readonly [string, keyof StatcastSeason, (value: number) => string]>

/** A regular's Statcast season on the player card. A metric Savant left blank says so, never zero. */
export function ContactAndSwing({ statcast }: { statcast: StatcastSeason }) {
  const headingId = useId()
  return (
    <section aria-labelledby={headingId} className="print:break-inside-avoid">
      <h3 id={headingId}>Contact &amp; swing (Statcast)</h3>
      <dl className="my-0 grid grid-cols-2 gap-x-5 gap-y-1 type-small">
        {FACTS.map(([label, metric, format]) => {
          const value = statcast[metric]
          return (
            <div key={metric} className="flex flex-wrap items-baseline justify-between gap-x-2">
              <dt className="font-normal">{label}</dt>
              <dd className="tabular-nums">{value === null ? 'Not measured' : format(value)}</dd>
            </div>
          )
        })}
      </dl>
      <p className="mt-1.5 mb-0 type-label text-muted-foreground">
        What happened in {statcast.season}, from Baseball Savant, not a projection.
      </p>
    </section>
  )
}
