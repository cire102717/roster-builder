import type { UpsideFlag } from '../snapshot/snapshot.gen.ts'
import { FLAG_NAMES, flagFacts } from '../upside-flags.ts'
import { Badge } from './ui/badge.tsx'

/** Marks a flagged hitter: "Upside" to a sighted reader, and "Upside flag" to a screen reader. */
export function UpsideBadge({ flags }: { flags: UpsideFlag[] }) {
  return (
    <Badge variant="neutral" className="px-1.5">
      {/* One string, so the badge's gap doesn't part the words. */}
      <span>
        Upside<span className="sr-only"> {flags.length === 1 ? 'flag' : 'flags'}</span>
      </span>
    </Badge>
  )
}

/** Each of a hitter's flags, raised on `season`, with the facts that set it off. */
export function UpsideFlagList({ flags, season }: { flags: UpsideFlag[]; season: number }) {
  return (
    <ul className="my-0 list-none space-y-1 p-0 type-small">
      {flags.map((flag) => (
        <li key={flag.rule}>
          <strong>{FLAG_NAMES[flag.rule]}:</strong> {flagFacts(flag, season)}.
        </li>
      ))}
    </ul>
  )
}
