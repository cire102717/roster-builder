import { createRouter, type RouterHistory } from '@tanstack/react-router'
import { routeTree } from './routeTree.gen.ts'
import { committedSnapshot } from './snapshot/committed.ts'
import type { Snapshot } from './snapshot/snapshot.gen.ts'

/** The app's router, serving the given snapshot. Tests pass a sample snapshot and history. */
export function createAppRouter({ snapshot, history }: { snapshot: Snapshot; history?: RouterHistory }) {
  return createRouter({
    routeTree,
    context: { snapshot },
    history,
  })
}

/** TanStack Start's entry point: the app as served, from the committed snapshot. */
export function getRouter() {
  return createAppRouter({ snapshot: committedSnapshot })
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
