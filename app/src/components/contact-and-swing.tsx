import { useId } from 'react'
import type { StatcastSeason } from '../snapshot/snapshot.gen.ts'
import { statcastFacts } from '../statcast-text.ts'

/** A regular's Statcast season on the player card. A metric Savant left blank says so, never zero. */
export function ContactAndSwing({ statcast }: { statcast: StatcastSeason }) {
  const headingId = useId()
  return (
    <section aria-labelledby={headingId} className="print:break-inside-avoid">
      <h3 id={headingId}>Contact &amp; swing (Statcast)</h3>
      <dl className="my-0 grid grid-cols-2 gap-x-5 gap-y-1 type-small">
        {statcastFacts(statcast).map(({ metric, value }) => (
          <div key={metric} className="flex flex-wrap items-baseline justify-between gap-x-2">
            <dt className="font-normal">{metric}</dt>
            <dd className="tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-1.5 mb-0 type-label text-muted-foreground">
        What happened in {statcast.season}, from Baseball Savant, not a projection.
      </p>
    </section>
  )
}
