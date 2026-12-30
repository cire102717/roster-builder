import { createRouter, type RouterHistory } from '@tanstack/react-router'
import {
  type Briefs,
  type ClubPlans,
  type ClubProfile,
  deploymentBriefs,
  deploymentClub,
  deploymentConnector,
  deploymentPlans,
  deploymentPool,
  type Pool,
} from './club.ts'
import { routeTree } from './routeTree.gen.ts'
import { writeSearch } from './shared-link.ts'
import { committedSnapshot } from './snapshot/committed.ts'
import type { Snapshot } from './snapshot/snapshot.gen.ts'

/** The app's router, serving the given snapshot for the given club, with the club's pool, its
 * Briefs and Acquisition Plans (null when the site shows none), and whether it serves the
 * connector. Tests pass a sample snapshot, a fake club, a fake pool, sample Briefs and a history. */
export function createAppRouter({
  snapshot,
  club,
  pool,
  briefs,
  connector,
  plans = null,
  history,
}: {
  snapshot: Snapshot
  club: ClubProfile
  pool: Pool
  briefs: Briefs | null
  connector: boolean
  plans?: ClubPlans | null
  history?: RouterHistory
}) {
  return createRouter({
    routeTree,
    context: { snapshot, club, pool, briefs, connector, plans },
    history,
    // A link's parameters stay text, as written, and each route reads its own. The router's
    // default guesses at types, so "?q=true" would arrive as a boolean.
    parseSearch: (search) => Object.fromEntries(new URLSearchParams(search)),
    stringifySearch: writeSearch,
  })
}

/** TanStack Start's entry point: the app as served, from the committed snapshot, the club
 * profile and pool CLUB chose, its Briefs if SHOW_BRIEFS asked for them, its Acquisition Plans if
 * SHOW_PLANS asked for them, and the connector's page if SHOW_CONNECTOR asked for that. */
export function getRouter() {
  return createAppRouter({
    snapshot: committedSnapshot,
    club: deploymentClub,
    pool: deploymentPool,
    briefs: deploymentBriefs,
    connector: deploymentConnector,
    plans: deploymentPlans,
  })
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
