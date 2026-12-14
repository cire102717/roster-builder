/**
 * The comparison's own part of a link: which of the shortlist's hitters it sets side by side. The shortlist itself is
 * read with every route's (src/shared-link.ts).
 */

import { type LinkReading, listOrNone, namesHitterIn, readIds, type SharedSearch } from './shared-link.ts'
import type { Snapshot } from './snapshot/snapshot.gen.ts'

/** The fewest hitters a comparison sets side by side. */
export const FEWEST_COMPARED = 2

/** The most hitters a comparison takes. */
export const MOST_COMPARED = 4

/** The comparison's own part of a link. It's left out when no one is chosen. */
export interface ComparisonSearch {
  /** The hitters chosen from the shortlist, by MLBAM ID, in the order they were chosen, which a link writes as
   * "compare=682928,677800". */
  compare?: number[]
}

/** Everything the comparison's link carries: its own choice, and the shortlist every route shares. */
export type ComparisonLink = ComparisonSearch & SharedSearch

/** What the comparison reads from a link, and the hitters it chose that the comparison leaves out. */
export interface ComparisonReading extends LinkReading<ComparisonSearch> {
  /** The hitters it chose who aren't on the shortlist, by MLBAM ID. */
  notPinned: number[]
  /** The hitters on the shortlist it chose after the first four, by MLBAM ID. */
  leftOut: number[]
}

/**
 * The hitters `link`, a link's parameters, chooses to compare from `shortlist`: the first four it lists that are on
 * it. An ID that isn't a whole number, or names no hitter in `snapshot`, is dropped, and named once among the values
 * that can't be used.
 */
export function readComparisonLink(
  link: Record<string, unknown>,
  snapshot: Snapshot,
  shortlist: number[],
): ComparisonReading {
  const { ids, ignored } = readIds('compare', link.compare, namesHitterIn(snapshot))
  const pinned = ids.filter((id) => shortlist.includes(id))
  return {
    search: { compare: listOrNone(pinned.slice(0, MOST_COMPARED)) },
    ignored,
    notPinned: ids.filter((id) => !shortlist.includes(id)),
    leftOut: pinned.slice(MOST_COMPARED),
  }
}
