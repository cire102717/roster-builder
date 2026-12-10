import { createRouter, type RouterHistory } from '@tanstack/react-router'
import { type ClubProfile, committedClub } from './club.ts'
import { routeTree } from './routeTree.gen.ts'
import { committedSnapshot } from './snapshot/committed.ts'
import type { Snapshot } from './snapshot/snapshot.gen.ts'

/** The app's router, serving the given snapshot for the given club. Tests pass a sample
 * snapshot, a fake club and a history. */
export function createAppRouter({
  snapshot,
  club,
  history,
}: {
  snapshot: Snapshot
  club: ClubProfile
  history?: RouterHistory
}) {
  return createRouter({
    routeTree,
    context: { snapshot, club },
    history,
  })
}

/** TanStack Start's entry point: the app as served, from the committed snapshot and club profile. */
export function getRouter() {
  return createAppRouter({ snapshot: committedSnapshot, club: committedClub })
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
