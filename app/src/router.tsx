import { createRouter, type RouterHistory } from '@tanstack/react-router'
import { type ClubProfile, deploymentClub } from './club.ts'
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
    // A link's parameters stay text, as written, and each route reads its own. The router's
    // default guesses at types, so "?q=true" would arrive as a boolean, and a search for "7"
    // would be written as "?q=%227%22".
    parseSearch: (search) => Object.fromEntries(new URLSearchParams(search)),
    stringifySearch: (search) => {
      const written = Object.entries(search).filter(([, value]) => value !== undefined)
      // A list, such as the shortlist's IDs, is written with commas between, which a query
      // allows as they are: "shortlist=682928,677800" rather than "682928%2C677800". A "%"
      // typed into a search is written as "%25", so only a comma reads as "%2C".
      const text = new URLSearchParams(written.map(([key, value]) => [key, String(value)]))
        .toString()
        .replaceAll('%2C', ',')
      return text ? `?${text}` : ''
    },
  })
}

/** TanStack Start's entry point: the app as served, from the committed snapshot and club profile. */
export function getRouter() {
  return createAppRouter({ snapshot: committedSnapshot, club: deploymentClub })
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
