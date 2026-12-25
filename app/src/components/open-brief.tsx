import { Link, useLocation, useRouteContext } from '@tanstack/react-router'
import type { BoardLink } from '../board-link.ts'
import type { Briefs, Pool } from '../club.ts'
import type { Hitter } from '../snapshot/snapshot.gen.ts'

/** Whether `hitter` has a Brief to open: they're one of the club's targets, the site shows Briefs, and one was
 * generated for them. A Blocked Brief counts, since its page says what happened to it. */
export function hasOpenBrief(hitter: Hitter, pool: Pool, briefs: Briefs | null): boolean {
  return (
    briefs !== null &&
    pool.targets.includes(hitter.mlbam_id) &&
    briefs.briefs.some((brief) => brief.mlbam_id === hitter.mlbam_id)
  )
}

/** The link to `hitter`'s Brief, if they have one to open. It carries the page's own link as it stands, so the Brief's
 * way back finds the board as it was left. */
export function OpenBrief({ hitter, className }: { hitter: Hitter; className?: string }) {
  const { pool, briefs } = useRouteContext({ from: '__root__' })
  const link: BoardLink = useLocation({ select: (location) => location.search })
  if (!hasOpenBrief(hitter, pool, briefs)) return null
  return (
    <p className={`print:hidden ${className ?? ''}`}>
      <Link
        to="/brief/$playerId"
        params={{ playerId: String(hitter.mlbam_id) }}
        search={link}
        aria-label={`Open Brief: ${hitter.name}`}
      >
        Open Brief
      </Link>
    </p>
  )
}
