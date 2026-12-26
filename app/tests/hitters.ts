/** Hitters and snapshots for tests that pick only what they read. */

import type { HitterSeason } from '../src/snapshot/rows.ts'
import type { Hitter, ProjectedSeason, Snapshot } from '../src/snapshot/snapshot.gen.ts'
import { SNAPSHOT_WITHOUT_DATA } from './routes.tsx'

/** A hitter as the pipeline writes one, with only what a test reads picked by hand: their
 * position, 2026 team, reliability and contract, and any of their 2027 projection and their 2026
 * line. A `projected` of null means no 2027 projection, and a `latest` of null no 2026 line. The
 * rest is filler, the same for every hitter. */
export function hitter(
  name: string,
  picked: {
    position?: Hitter['position']
    team?: string | null
    reliability?: number
    projected?: Partial<ProjectedSeason> | null
    latest?: Partial<HitterSeason> | null
    contract?: Hitter['contract']
    trade_report?: Hitter['trade_report']
  } = {},
): Hitter {
  const {
    position = 'SS',
    team = 'BOS',
    reliability = 0.8,
    projected = {},
    latest = {},
    contract = null,
    trade_report = null,
  } = picked
  return {
    mlbam_id: nextId++,
    contract,
    trade_report,
    statcast: null,
    upside_flags: [],
    lahman_id: null,
    name,
    position,
    team,
    seasons:
      latest === null
        ? []
        : [
            { season: 2026, source: 'savant', g: 140, pa: 600, ab: 540, r: 70, h: 140, doubles: 28, triples: 3,
              hr: 20, rbi: 70, sb: 10, cs: 3, bb: 50, so: 120, ibb: 3, hbp: 6, sh: 1, sf: 4, gidp: 10, woba: 0.32,
              ...latest },
          ],
    projection: {
      reliability,
      baserunning_runs_per_full_season: 0,
      fielding_runs_per_full_season: 0,
      seasons:
        projected === null
          ? []
          : [
              { season: 2027, age: 28, pa: 580, ab: 520, r: 70, h: 135, doubles: 27, triples: 3, hr: 19, rbi: 70,
                sb: 9, cs: 3, bb: 48, so: 118, ibb: 3, hbp: 6, sh: 1, sf: 4, gidp: 9, woba: 0.318,
                batting_runs: 0, baserunning_runs: 0, fielding_runs: 0, positional_runs: 0, replacement_runs: 19,
                war: 2, ...projected },
            ],
    },
  }
}

let nextId = 1

/** A snapshot of the 2026 season with `hitters`, and no other data. */
export function snapshotOf(...hitters: Hitter[]): Snapshot {
  return { ...SNAPSHOT_WITHOUT_DATA, hitters }
}
