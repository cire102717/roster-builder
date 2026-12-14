/**
 * Link reading that every route shares: what a link carries for every route, rather than for
 * one route alone, and what each route's own reading is made of. The shortlist is the shared
 * part: the board pins hitters to it, and the comparison chooses from it, so each reads it here.
 * The router keeps a link's parameters as text (src/router.tsx).
 */

import type { Snapshot } from './snapshot/snapshot.gen.ts'

/** What a link carries for every route. Each is left out when it's empty. */
export interface SharedSearch {
  /** The shortlist: the MLBAM IDs of the hitters pinned to it, in the order they were pinned,
   * which a link writes as "shortlist=682928,677800". */
  shortlist?: number[]
}

/** What a route reads from a link: what it describes, and each value that can't be used, for
 * the notice that names them. */
export interface LinkReading<Search> {
  search: Search
  /** Each value that can't be used, as the link wrote it: "position=XX". */
  ignored: string[]
}

/** A value a link had, as it wrote it: "position=XX". */
export function asWritten(key: string, value: unknown): string {
  return `${key}=${String(value)}`
}

/**
 * The shared parameters `link`, a link's parameters, describes, given the snapshot whose
 * hitters it can name. An ID that isn't a whole number, or names no hitter in the snapshot, is
 * dropped, and named once among the values that can't be used. An ID listed twice is pinned
 * once, and an empty item between commas names no one, neither with a notice. An empty value
 * means none. Parameters that aren't shared are left alone.
 *
 * A route reads these from its link as it renders, rather than in its validateSearch: what
 * that returns replaces what the link says, so an ID it dropped couldn't be named, and it has
 * no snapshot to check IDs against.
 */
export function readSharedLink(link: Record<string, unknown>, snapshot: Snapshot): LinkReading<SharedSearch> {
  const { shortlist: value } = link
  if (value === undefined || value === '') return { search: {}, ignored: [] }
  const onFile = new Set(snapshot.hitters.map((hitter) => hitter.mlbam_id))
  const shortlist = new Set<number>()
  const ignored = new Set<string>()
  // A link writes a list as text with commas between, "682928,677800"; a route's own changes
  // pass it as a list.
  for (const item of Array.isArray(value) ? value : String(value).split(',')) {
    if (item === '') continue
    const id = wholeNumber(item)
    if (id !== undefined && onFile.has(id)) shortlist.add(id)
    else ignored.add(asWritten('shortlist', item))
  }
  return { search: shortlist.size > 0 ? { shortlist: [...shortlist] } : {}, ignored: [...ignored] }
}

/** `value` as a whole number of 0 or more, if it is one. A link writes it as text, "25"; a
 * route's own changes pass it as a number. */
export function wholeNumber(value: unknown): number | undefined {
  const number = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value
  return typeof number === 'number' && Number.isSafeInteger(number) && number >= 0 ? number : undefined
}
