/**
 * The comparison's own part of a link: which of the shortlist's hitters it sets side by side. The shortlist itself is
 * read with every route's (src/shared-link.ts).
 */

import { type LinkReading, readIds, type SharedSearch } from './shared-link.ts'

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

/** What the comparison reads from a link, and the hitters on the shortlist it chose beyond the first four. */
export interface ComparisonReading extends LinkReading<ComparisonSearch> {
  leftOut: number[]
}

/**
 * The hitters `link`, a link's parameters, chooses to compare from `shortlist`: the first four it lists. An ID that
 * isn't a whole number, or isn't on the shortlist, is dropped, and named once among the values that can't be used.
 */
export function readComparisonLink(link: Record<string, unknown>, shortlist: number[]): ComparisonReading {
  const { ids, ignored } = readIds('compare', link.compare, (id) => shortlist.includes(id))
  const compare = ids.slice(0, MOST_COMPARED)
  return { search: compare.length > 0 ? { compare } : {}, ignored, leftOut: ids.slice(MOST_COMPARED) }
}
