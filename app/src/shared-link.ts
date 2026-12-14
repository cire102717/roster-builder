/**
 * What a link carries for every route, rather than for one route alone: the shortlist. The
 * board pins hitters to it, and the comparison chooses from it, so each reads it here. The
 * router keeps a link's parameters as text (src/router.tsx).
 */

import type { Snapshot } from './snapshot/snapshot.gen.ts'

/** What a link carries for every route. Each is left out when it's empty. */
export interface SharedSearch {
  /** The shortlist: the MLBAM IDs of the hitters pinned to it, in the order they were pinned,
   * which a link writes as "shortlist=682928,677800". */
  shortlist?: number[]
}

/**
 * The shared parameters `link`, a link's parameters, describes, given the snapshot whose hitters
 * it can name. Also each value that can't be used, as it was written, "shortlist=abc": an ID
 * that isn't a whole number, or names no hitter in the snapshot, is dropped. An ID listed twice
 * is pinned once, without a notice. An empty value means none. Parameters that aren't shared are
 * left alone.
 */
export function readSharedLink(
  link: Record<string, unknown>,
  snapshot: Snapshot,
): { search: SharedSearch; ignored: string[] } {
  const { shortlist: value } = link
  if (value === undefined || value === '') return { search: {}, ignored: [] }
  const hitters = new Set(snapshot.hitters.map((hitter) => hitter.mlbam_id))
  const shortlist = new Set<number>()
  const ignored: string[] = []
  for (const written of listed(value)) {
    const id = mlbamId(written)
    if (id !== undefined && hitters.has(id)) shortlist.add(id)
    else ignored.push(`shortlist=${String(written)}`)
  }
  return { search: shortlist.size > 0 ? { shortlist: [...shortlist] } : {}, ignored }
}

/** Each item of a list `value`: a link writes it as text with commas between, "682928,677800";
 * a route's own changes pass it as a list. */
function listed(value: unknown): unknown[] {
  if (Array.isArray(value)) return value
  return typeof value === 'string' ? value.split(',') : [value]
}

/** `value` as an MLBAM ID, if it's written as one: a whole number, "682928". A route's own
 * changes pass it as a number. */
function mlbamId(value: unknown): number | undefined {
  const id = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value
  return typeof id === 'number' && Number.isSafeInteger(id) ? id : undefined
}
