/**
 * Link reading that every route shares: what a link carries for every route, rather than for
 * one route alone, and what each route's own reading is made of. The shortlist and the
 * assumptions are the shared part: the board pins hitters to the shortlist, and the comparison
 * chooses from it, and both value hitters under the assumptions, so each reads them here.
 * The router keeps a link's parameters as text (src/router.tsx).
 */

import { type Assumption, type AssumptionsSearch, acceptedValue, defaultAssumptions } from './assumptions.ts'
import type { ClubProfile } from './club.ts'
import type { Snapshot } from './snapshot/snapshot.gen.ts'

/** What a link carries for every route: the assumptions, each left out while it's at its default,
 * and the shortlist, left out when it's empty. */
export interface SharedSearch extends AssumptionsSearch {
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

/** A link's parameters as its query, "?position=SS&shortlist=682928,677800", or nothing when there
 * are none. Each is written as text: the router's default would write a search for "7" as
 * "?q=%227%22". */
export function writeSearch(search: object): string {
  const written = Object.entries(search).filter(([, value]) => value !== undefined)
  // A list, such as the shortlist's IDs, is written with commas between, which a query
  // allows as they are: "shortlist=682928,677800" rather than "682928%2C677800". A "%"
  // typed into a search is written as "%25", so only a comma reads as "%2C".
  const text = new URLSearchParams(written.map(([key, value]) => [key, String(value)]))
    .toString()
    .replaceAll('%2C', ',')
  return text ? `?${text}` : ''
}

/** A value a link had, as it wrote it: "position=XX". */
export function asWritten(key: string, value: unknown): string {
  return `${key}=${String(value)}`
}

/**
 * The shared parameters `link`, a link's parameters, describes, given the snapshot whose
 * hitters it can name and the club whose assumptions it sets.
 * - **The shortlist.** An ID that isn't a whole number, or names no hitter in the snapshot, is
 *   dropped, and named once among the values that can't be used. An ID listed twice is pinned
 *   once, and an empty item between commas names no one, neither with a notice. An empty value
 *   means none.
 * - **The assumptions.** A value that isn't a number the assumption accepts is named among the
 *   values that can't be used, and the assumption keeps its default. An empty value means the
 *   default too.
 *
 * Parameters that aren't shared are left alone.
 *
 * A route reads these from its link as it renders, rather than in its validateSearch: what
 * that returns replaces what the link says, so an ID it dropped couldn't be named, and it has
 * no snapshot to check IDs against.
 */
export function readSharedLink(
  link: Record<string, unknown>,
  snapshot: Snapshot,
  club: ClubProfile,
): LinkReading<SharedSearch> {
  const { ids: shortlist, ignored } = readIds('shortlist', link.shortlist, namesHitterIn(snapshot))
  const search: SharedSearch = { shortlist: listOrNone(shortlist) }
  for (const assumption of Object.values<Assumption>(defaultAssumptions(club))) {
    const value = link[assumption.param]
    if (value === undefined || value === '') continue
    const accepted = acceptedValue(assumption, value)
    if (accepted !== undefined) search[assumption.param] = accepted
    else ignored.push(asWritten(assumption.param, value))
  }
  return { search, ignored }
}

/** Whether an ID names a hitter in `snapshot`. */
export function namesHitterIn(snapshot: Snapshot): (id: number) => boolean {
  const onFile = new Set(snapshot.hitters.map((hitter) => hitter.mlbam_id))
  return (id) => onFile.has(id)
}

/** `ids`, or nothing when there are none, as a link leaves out an empty list. */
export function listOrNone(ids: number[]): number[] | undefined {
  return ids.length > 0 ? ids : undefined
}

/**
 * The IDs a link's list of them, `value`, gives for `key`, in the order it lists them: each that's a whole number and
 * that `accepts` takes. Each other is dropped, and named once among the values that can't be used. An ID listed twice
 * is kept once, and an empty item between commas names no one, neither with a notice. An empty value means none.
 */
export function readIds(
  key: string,
  value: unknown,
  accepts: (id: number) => boolean,
): { ids: number[]; ignored: string[] } {
  if (value === undefined || value === '') return { ids: [], ignored: [] }
  const ids = new Set<number>()
  const ignored = new Set<string>()
  // A link writes a list as text with commas between, "682928,677800"; a route's own changes
  // pass it as a list.
  for (const item of Array.isArray(value) ? value : String(value).split(',')) {
    if (item === '') continue
    const id = wholeNumber(item)
    if (id !== undefined && accepts(id)) ids.add(id)
    else ignored.add(asWritten(key, item))
  }
  return { ids: [...ids], ignored: [...ignored] }
}

/** `value` as a whole number of 0 or more, if it is one. A link writes it as text, "25"; a
 * route's own changes pass it as a number. */
export function wholeNumber(value: unknown): number | undefined {
  const number = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value
  return typeof number === 'number' && Number.isSafeInteger(number) && number >= 0 ? number : undefined
}
