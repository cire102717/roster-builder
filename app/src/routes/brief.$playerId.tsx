import { createFileRoute, Link, useLocation } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import type { BoardLink } from '../board-link.ts'
import { BriefBody, briefTitle } from '../components/brief-page.tsx'
import { projectedLine } from '../lines.ts'
import { firstProjectedSeason } from '../marcel.ts'
import { wholeNumber } from '../shared-link.ts'
import { shownTeam } from '../teams.ts'

export const Route = createFileRoute('/brief/$playerId')({
  head: () => ({ meta: [{ title: 'Brief · roster-builder' }] }),
  // The page carries the board's link for the way back, and reads none of it.
  validateSearch: (): BoardLink => ({}),
  component: BriefRoute,
})

/** A target's Brief (ADR-0007), or a notice that says why there isn't one to read. */
function BriefRoute() {
  const { snapshot, club, briefs } = Route.useRouteContext()
  const { playerId } = Route.useParams()
  // Read from the location, as the board reads its own, so the board gets it back as it wrote it.
  const link = useLocation({ select: (location) => location.search })
  const page = (title: string, children: ReactNode) => (
    <main className="print-brief">
      <h1 className="print:my-0 print:text-lg">{title}</h1>
      <p className="print:hidden">
        <Link to="/" search={link}>
          Back to the board
        </Link>
      </p>
      {children}
    </main>
  )

  if (briefs === null) return page(briefTitle(), <p>Briefs are unavailable on this site.</p>)

  const id = wholeNumber(playerId)
  const hitter = snapshot.hitters.find(({ mlbam_id }) => mlbam_id === id)
  if (hitter === undefined) {
    return page(briefTitle(), <p>No hitter in the data has this ID, so there's no Brief to show.</p>)
  }
  const title = briefTitle(hitter.name)
  const brief = briefs.briefs.find(({ mlbam_id }) => mlbam_id === id)
  if (brief === undefined) {
    return page(
      title,
      <p>
        There's no Brief for {hitter.name}. Briefs are written ahead of time, and only for the club's targets.
      </p>,
    )
  }
  if (brief.status === 'blocked') {
    return page(
      title,
      <p>
        This Brief was blocked. It failed the check that matches each number to a cited fact, twice, so its text was
        thrown away. The player card has {hitter.name}'s figures.
      </p>,
    )
  }
  const season = firstProjectedSeason(snapshot.season)
  const projected = projectedLine(hitter, season)
  const who = [
    hitter.position,
    shownTeam(hitter, club.abbreviation),
    ...(projected ? [`age ${projected.age} in ${season}`] : []),
  ].join(' · ')
  return page(
    title,
    <BriefBody brief={brief} run={briefs} club={club} who={who} snapshotBuiltAt={snapshot.built_at} />,
  )
}
