/** Seam 4, the board: its name search, filters and sort, tested through the module the route
 * lists hitters with rather than rendered whole. A snapshot, the club's pool and the board's
 * view as a link carries it go in; the hitters to list come out, in order, with each position's
 * count. */

import { expect, test } from 'vitest'
import { DEFAULT_VALUATION } from '../src/assumptions.ts'
import type { BoardSearch } from '../src/board-link.ts'
import { listHitters, SORTS } from '../src/board-list.ts'
import { valuationOf } from '../src/hitter-valuation.ts'
import { committedSnapshot } from '../src/snapshot/committed.ts'
import type { HitterSeason } from '../src/snapshot/rows.ts'
import type { Hitter, ProjectedSeason, Snapshot } from '../src/snapshot/snapshot.gen.ts'
import { estimatedTeamControl, freeAgent, guaranteed, teamControl } from './contracts.ts'
import { everyoneTargeted } from './fake-pool.ts'
import { projectedThrough2032 } from './projections.ts'
import { SNAPSHOT_WITHOUT_DATA } from './routes.tsx'

/** A hitter as the pipeline writes one, with only what a test reads picked by hand: their
 * position, 2026 team, reliability and contract, and any of their 2027 projection and their 2026
 * line. A `projected` of null means no 2027 projection, and a `latest` of null no 2026 line. The
 * rest is filler, the same for every hitter. */
function hitter(
  name: string,
  picked: {
    position?: Hitter['position']
    team?: string | null
    reliability?: number
    projected?: Partial<ProjectedSeason> | null
    latest?: Partial<HitterSeason> | null
    contract?: Hitter['contract']
  } = {},
): Hitter {
  const { position = 'SS', team = 'BOS', reliability = 0.8, projected = {}, latest = {}, contract = null } = picked
  return {
    mlbam_id: nextId++,
    contract,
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

/** A snapshot of the 2026 season with `hitters`, and nothing else the board's list reads. */
function snapshotOf(...hitters: Hitter[]): Snapshot {
  return { ...SNAPSHOT_WITHOUT_DATA, hitters }
}

/** The names of `hitters`, in order. */
function names(hitters: Hitter[]) {
  return hitters.map(({ name }) => name)
}

test('with nothing searched for or filtered, every hitter is listed by 2027 Projected WAR (approx.), highest first', () => {
  const snapshot = snapshotOf(
    hitter('Ann Low', { projected: { war: -0.4 } }),
    hitter('Ben High', { projected: { war: 4.1 } }),
    hitter('Cal Middle', { projected: { war: 1.5 } }),
  )

  expect(names(listHitters(snapshot, everyoneTargeted(snapshot), {}).hitters)).toEqual(['Ben High', 'Cal Middle', 'Ann Low'])
})

test('the name search lists only the hitters it matches, whatever their accents and case', () => {
  const snapshot = snapshotOf(hitter('Rodolfo Durán'), hitter('Wilyer Abreu'), hitter('Jarren Duran'))

  expect(names(listHitters(snapshot, everyoneTargeted(snapshot), { q: 'DURAN' }).hitters)).toEqual(['Rodolfo Durán', 'Jarren Duran'])
})

test('choosing a position lists only the hitters who play it', () => {
  const snapshot = snapshotOf(
    hitter('Ann Catcher', { position: 'C' }),
    hitter('Ben Shortstop', { position: 'SS' }),
    hitter('Cal Catcher', { position: 'C' }),
  )

  expect(names(listHitters(snapshot, everyoneTargeted(snapshot), { position: 'C' }).hitters)).toEqual(['Ann Catcher', 'Cal Catcher'])
})

test('the age filter lists the hitters whose 2027 age is in its range, and none without a 2027 projection', () => {
  const snapshot = snapshotOf(
    hitter('Ann Young', { projected: { age: 26 } }),
    hitter('Ben Prime', { projected: { age: 28 } }),
    hitter('Cal Veteran', { projected: { age: 30 } }),
    hitter('Dee Unprojected', { projected: null }),
  )
  const listed = (search: BoardSearch) => names(listHitters(snapshot, everyoneTargeted(snapshot), search).hitters)

  expect(listed({ minAge: 28 })).toEqual(['Ben Prime', 'Cal Veteran'])
  expect(listed({ maxAge: 28 })).toEqual(['Ann Young', 'Ben Prime'])
  expect(listed({ minAge: 27, maxAge: 29 })).toEqual(['Ben Prime'])
  // Without a range, a hitter's age doesn't matter, even when there isn't one.
  expect(listed({})).toEqual(['Ann Young', 'Ben Prime', 'Cal Veteran', 'Dee Unprojected'])
})

test('the PA filter lists the hitters with at least that many PA in 2026, counting no 2026 line as 0', () => {
  const snapshot = snapshotOf(
    hitter('Ann Regular', { latest: { pa: 612 } }),
    hitter('Ben Bench', { latest: { pa: 249 } }),
    hitter('Cal Threshold', { latest: { pa: 250 } }),
    hitter('Dee Injured', { latest: null }),
  )
  const listed = (search: BoardSearch) => names(listHitters(snapshot, everyoneTargeted(snapshot), search).hitters)

  expect(listed({ minPa: 250 })).toEqual(['Ann Regular', 'Cal Threshold'])
  expect(listed({ minPa: 1 })).toEqual(['Ann Regular', 'Ben Bench', 'Cal Threshold'])
  expect(listed({ minPa: 0 })).toEqual(['Ann Regular', 'Ben Bench', 'Cal Threshold', 'Dee Injured'])
})

test("each position's count is of the hitters the other filters leave there, whichever position is chosen", () => {
  const snapshot = snapshotOf(
    hitter('Ann Catcher', { position: 'C', projected: { age: 26 } }),
    hitter('Ben Catcher', { position: 'C', projected: { age: 31 } }),
    hitter('Cal Shortstop', { position: 'SS', projected: { age: 31 } }),
    hitter('Dee Fielder', { position: 'RF', projected: { age: 26 } }),
  )
  const none = { C: 0, '1B': 0, '2B': 0, '3B': 0, SS: 0, LF: 0, CF: 0, RF: 0, DH: 0 }
  const counts = (search: BoardSearch) => listHitters(snapshot, everyoneTargeted(snapshot), search).counts

  expect(counts({})).toEqual({ ...none, C: 2, SS: 1, RF: 1 })
  expect(counts({ q: 'catcher' })).toEqual({ ...none, C: 2 })
  expect(counts({ maxAge: 30 })).toEqual({ ...none, C: 1, RF: 1 })
  // Each count is what choosing its position would list.
  expect(counts({ maxAge: 30, position: 'SS' })).toEqual({ ...none, C: 1, RF: 1 })
})

// Five hitters for sorting. The four with full lines each rank differently by every column
// either season's view shows, and by each stat in the projection and in 2026, so a column that
// reads the wrong number or the wrong season lists them in the wrong order. Unseen has no 2027
// projection, no 2026 line and no 2026 team, so has none of the numbers a column sorts by but
// reliability, which is the lowest. No two hitters share a value in any column, so the other
// way is always the exact reverse. The snapshot lists them in an order no column does.
const PIKE = 'Drew Pike'
const QUARRY = 'Abe Quarry'
const RIDGE = 'Cole Ridge'
const STONE = 'Ben Stone'
const UNSEEN = 'Eli Unseen'
const SORTABLE = snapshotOf(
  hitter(UNSEEN, { position: 'SS', team: null, reliability: 0.2, projected: null, latest: null }),
  hitter(PIKE, {
    position: 'LF', team: 'ATL', reliability: 0.88,
    projected: { war: 3.6, age: 33, woba: 0.365, pa: 640, ab: 530, r: 80, h: 126, doubles: 18, triples: 3, hr: 12,
      rbi: 91, sb: 22, cs: 4, bb: 32, so: 118 },
    latest: { woba: 0.289, g: 141, pa: 602, ab: 455, r: 51, h: 129, doubles: 39, triples: 8, hr: 41, rbi: 112,
      sb: 24, cs: 7, bb: 51, so: 95 },
  }),
  hitter(QUARRY, {
    position: 'DH', team: 'SEA', reliability: 0.55,
    projected: { war: 2.4, age: 27, woba: 0.318, pa: 410, ab: 575, r: 95, h: 165, doubles: 36, triples: 7, hr: 38,
      rbi: 73, sb: 3, cs: 6, bb: 67, so: 92 },
    latest: { woba: 0.311, g: 122, pa: 402, ab: 540, r: 84, h: 104, doubles: 26, triples: 0, hr: 22, rbi: 58,
      sb: 38, cs: 10, bb: 92, so: 180 },
  }),
  hitter(RIDGE, {
    position: 'C', team: 'CHC', reliability: 0.79,
    projected: { war: -0.3, age: 30, woba: 0.297, pa: 520, ab: 470, r: 48, h: 148, doubles: 31, triples: 1, hr: 21,
      rbi: 108, sb: 34, cs: 9, bb: 88, so: 171 },
    latest: { woba: 0.372, g: 97, pa: 511, ab: 361, r: 66, h: 150, doubles: 32, triples: 5, hr: 13, rbi: 76,
      sb: 12, cs: 2, bb: 70, so: 149 },
  }),
  hitter(STONE, {
    position: '2B', team: 'NYY', reliability: 0.71,
    projected: { war: 1.1, age: 24, woba: 0.341, pa: 590, ab: 370, r: 64, h: 101, doubles: 25, triples: 5, hr: 29,
      rbi: 55, sb: 11, cs: 1, bb: 49, so: 143 },
    latest: { woba: 0.338, g: 158, pa: 688, ab: 612, r: 102, h: 171, doubles: 19, triples: 2, hr: 30, rbi: 93,
      sb: 4, cs: 4, bb: 34, so: 121 },
  }),
)

// Each column the board can be sorted by, as a link names it, and how it lists SORTABLE sorted
// descending: highest first, Z to A, or DH to C. A hitter without the number sorts as the lowest,
// and one without a team after Z.
const DESCENDING: Array<[string, string[]]> = [
  ['name', [UNSEEN, PIKE, RIDGE, STONE, QUARRY]],
  // DH, LF, SS, 2B, C.
  ['position', [QUARRY, PIKE, UNSEEN, STONE, RIDGE]],
  // None, SEA, NYY, CHC, ATL.
  ['team', [UNSEEN, QUARRY, STONE, RIDGE, PIKE]],
  ['war', [PIKE, QUARRY, STONE, RIDGE, UNSEEN]],
  ['projection-age', [PIKE, RIDGE, QUARRY, STONE, UNSEEN]],
  ['projection-reliability', [PIKE, RIDGE, STONE, QUARRY, UNSEEN]],
  ['projection-woba', [PIKE, STONE, QUARRY, RIDGE, UNSEEN]],
  ['projection-pa', [PIKE, STONE, RIDGE, QUARRY, UNSEEN]],
  ['projection-ab', [QUARRY, PIKE, RIDGE, STONE, UNSEEN]],
  ['projection-r', [QUARRY, PIKE, STONE, RIDGE, UNSEEN]],
  ['projection-h', [QUARRY, RIDGE, PIKE, STONE, UNSEEN]],
  ['projection-2b', [QUARRY, RIDGE, STONE, PIKE, UNSEEN]],
  ['projection-3b', [QUARRY, STONE, PIKE, RIDGE, UNSEEN]],
  ['projection-hr', [QUARRY, STONE, RIDGE, PIKE, UNSEEN]],
  ['projection-rbi', [RIDGE, PIKE, QUARRY, STONE, UNSEEN]],
  ['projection-sb', [RIDGE, PIKE, STONE, QUARRY, UNSEEN]],
  ['projection-cs', [RIDGE, QUARRY, PIKE, STONE, UNSEEN]],
  ['projection-bb', [RIDGE, QUARRY, STONE, PIKE, UNSEEN]],
  ['projection-so', [RIDGE, STONE, PIKE, QUARRY, UNSEEN]],
  ['season-woba', [RIDGE, STONE, QUARRY, PIKE, UNSEEN]],
  ['season-g', [STONE, PIKE, QUARRY, RIDGE, UNSEEN]],
  ['season-pa', [STONE, PIKE, RIDGE, QUARRY, UNSEEN]],
  ['season-ab', [STONE, QUARRY, PIKE, RIDGE, UNSEEN]],
  ['season-r', [STONE, QUARRY, RIDGE, PIKE, UNSEEN]],
  ['season-h', [STONE, RIDGE, PIKE, QUARRY, UNSEEN]],
  ['season-2b', [PIKE, RIDGE, QUARRY, STONE, UNSEEN]],
  ['season-3b', [PIKE, RIDGE, STONE, QUARRY, UNSEEN]],
  ['season-hr', [PIKE, STONE, QUARRY, RIDGE, UNSEEN]],
  ['season-rbi', [PIKE, STONE, RIDGE, QUARRY, UNSEEN]],
  ['season-sb', [QUARRY, PIKE, RIDGE, STONE, UNSEEN]],
  ['season-cs', [QUARRY, PIKE, STONE, RIDGE, UNSEEN]],
  ['season-bb', [QUARRY, RIDGE, PIKE, STONE, UNSEEN]],
  ['season-so', [QUARRY, RIDGE, STONE, PIKE, UNSEEN]],
]

// Six hitters for sorting by value, each projected through the valuation horizon and valued at
// the default assumptions. Two are under contract, three are free agents, one worth less than the
// minimum salary, and one, projected for the most, has no contract. In the snapshot's order, no
// column's.
const CONTROLLED = 'Ty Controlled'
const SIGNED = 'Sal Signed'
const RICH = 'Fay Free'
const MODEST = 'Fin Free'
const BELOW = 'Lo Free'
const NONE = 'Nan None'
const VALUED = snapshotOf(
  projectedThrough2032(hitter(MODEST, { projected: { war: 1 }, contract: freeAgent() })),
  projectedThrough2032(hitter(NONE, { projected: { war: 5 } })),
  // Surplus value about −$30.67M: $40M for 2027, then the buyout of a declined club option.
  projectedThrough2032(hitter(SIGNED, { projected: { war: 1 }, contract: guaranteed('NYY', [2027], 40_000_000) })),
  projectedThrough2032(hitter(BELOW, { projected: { war: 0 }, contract: freeAgent() })),
  // Surplus value about $40.43M: three arbitration years at 3.0.
  projectedThrough2032(hitter(CONTROLLED, { projected: { war: 3 }, contract: teamControl('SEA', 2029) })),
  projectedThrough2032(hitter(RICH, { projected: { war: 4 }, contract: freeAgent() })),
)

// How each value column lists VALUED, one way and then the other. Those without its measure come
// after the rest either way, by 2027 Projected WAR (approx.), as any tie is.
const BY_VALUE: Array<[string, string[], string[]]> = [
  ['surplus-value', [CONTROLLED, SIGNED, NONE, RICH, MODEST, BELOW], [SIGNED, CONTROLLED, NONE, RICH, MODEST, BELOW]],
  // Below the minimum salary is the lowest break-even salary.
  ['break-even-salary', [RICH, MODEST, BELOW, NONE, CONTROLLED, SIGNED], [BELOW, MODEST, RICH, NONE, CONTROLLED, SIGNED]],
]

test.each(BY_VALUE)('sorting by %s lists the hitters without it after the rest, either way', (sort, descending, ascending) => {
  const listed = (search: BoardSearch) => names(listHitters(VALUED, everyoneTargeted(VALUED), search).hitters)

  expect(listed({ sort, order: 'desc' })).toEqual(descending)
  expect(listed({ sort, order: 'asc' })).toEqual(ascending)
})

test('every hitter with a contract in the committed snapshot is valued at the default assumptions', () => {
  // The valuation stops at a contract it can't value rather than value it as zero, which would
  // take the board down, so CI finds it first.
  const contracted = committedSnapshot.hitters.filter((hitter) => hitter.contract !== null)
  const unvalued = contracted.flatMap((hitter) => {
    try {
      valuationOf(hitter, DEFAULT_VALUATION)
      return []
    } catch (error) {
      return [`${hitter.name}: ${(error as Error).message}`]
    }
  })

  expect(contracted.length).toBeGreaterThan(0)
  expect(unvalued).toEqual([])
})

test('every column the board can be sorted by has its order checked here', () => {
  expect(new Set([...DESCENDING, ...BY_VALUE].map(([id]) => id))).toEqual(SORTS)
})

test.each(DESCENDING)('sorting by %s lists the hitters one way, then the other', (sort, descending) => {
  expect(names(listHitters(SORTABLE, everyoneTargeted(SORTABLE), { sort, order: 'desc' }).hitters)).toEqual(descending)
  expect(names(listHitters(SORTABLE, everyoneTargeted(SORTABLE), { sort, order: 'asc' }).hitters)).toEqual([...descending].reverse())
})

test('hitters tied in the sorted column are listed by 2027 Projected WAR (approx.), highest first, either way', () => {
  // Listed in the snapshot with the lesser of each pair first.
  const snapshot = snapshotOf(
    hitter('Ann Backup', { position: 'C', projected: { war: 0.6 } }),
    hitter('Ben Starter', { position: 'C', projected: { war: 2.8 } }),
    hitter('Cal Backup', { position: 'SS', projected: { war: 1.2 } }),
    hitter('Dee Starter', { position: 'SS', projected: { war: 4.0 } }),
  )
  const listed = (search: BoardSearch) => names(listHitters(snapshot, everyoneTargeted(snapshot), search).hitters)

  expect(listed({ sort: 'position', order: 'asc' })).toEqual(['Ben Starter', 'Ann Backup', 'Dee Starter', 'Cal Backup'])
  expect(listed({ sort: 'position', order: 'desc' })).toEqual(['Dee Starter', 'Cal Backup', 'Ben Starter', 'Ann Backup'])
})

test("a sort without an order runs the column's first way: names A to Z, numbers highest first", () => {
  const byName = listHitters(SORTABLE, everyoneTargeted(SORTABLE), { sort: 'name' })
  const byGames = listHitters(SORTABLE, everyoneTargeted(SORTABLE), { sort: 'season-g' })
  const unsorted = listHitters(SORTABLE, everyoneTargeted(SORTABLE), {})

  expect(names(byName.hitters)).toEqual([QUARRY, STONE, RIDGE, PIKE, UNSEEN])
  expect([byName.sort.id, byName.direction]).toEqual(['name', 'ascending'])
  expect(names(byGames.hitters)).toEqual([STONE, PIKE, QUARRY, RIDGE, UNSEEN])
  expect([byGames.sort.id, byGames.direction]).toEqual(['season-g', 'descending'])
  expect([unsorted.sort.id, unsorted.direction]).toEqual(['war', 'descending'])
})

test("the positional-need filter lists only the hitters at one of the club's positional needs, and counts only them", () => {
  const snapshot = snapshotOf(
    hitter('Ann Catcher', { position: 'C' }),
    hitter('Ben Shortstop', { position: 'SS' }),
    hitter('Cal First', { position: '1B' }),
  )
  const pool = {
    ...everyoneTargeted(snapshot),
    positional_needs: [
      { position: 'C' as const, club_best: 1.3, regulars_median: 2.2 },
      { position: '1B' as const, club_best: 0.6, regulars_median: 1.4 },
    ],
  }
  const { hitters, counts } = listHitters(snapshot, pool, { need: true })

  expect(names(hitters)).toEqual(['Ann Catcher', 'Cal First'])
  expect(counts).toEqual({ C: 1, '1B': 1, '2B': 0, '3B': 0, SS: 0, LF: 0, CF: 0, RF: 0, DH: 0 })
})

test("the board lists only the club's targets, and counts only them, until it lists all hitters", () => {
  const ann = hitter('Ann Target', { position: 'C', projected: { war: 3 } })
  const ben = hitter('Ben Incumbent', { position: 'C', projected: { war: 2 } })
  const cal = hitter('Cal Target', { position: 'DH', projected: { war: 1 } })
  const snapshot = snapshotOf(ann, ben, cal)
  const pool = { positional_needs: [], targets: [ann.mlbam_id, cal.mlbam_id] }

  const targets = listHitters(snapshot, pool, {})
  const everyone = listHitters(snapshot, pool, { all: true })

  expect(names(targets.hitters)).toEqual(['Ann Target', 'Cal Target'])
  expect(targets.counts).toEqual({ C: 1, '1B': 0, '2B': 0, '3B': 0, SS: 0, LF: 0, CF: 0, RF: 0, DH: 1 })
  expect(names(everyone.hitters)).toEqual(['Ann Target', 'Ben Incumbent', 'Cal Target'])
  expect(everyone.counts).toEqual({ C: 2, '1B': 0, '2B': 0, '3B': 0, SS: 0, LF: 0, CF: 0, RF: 0, DH: 1 })
})

test('the contract filter lists only the free agents, or only the hitters under contract, estimated team control among them', () => {
  const snapshot = snapshotOf(
    hitter('Ann Free', { projected: { war: 5 }, contract: freeAgent() }),
    hitter('Ben Controlled', { projected: { war: 4 }, contract: teamControl('SEA', 2029) }),
    hitter('Cal Estimated', { projected: { war: 3 }, contract: estimatedTeamControl('TEX', 2024) }),
    hitter('Dee Signed', { projected: { war: 2 }, contract: guaranteed('NYY', [2027, 2028]) }),
    // No club's target, so no contract.
    hitter('Eve Untargeted', { projected: { war: 1 } }),
  )
  const listed = (search: BoardSearch) => names(listHitters(snapshot, everyoneTargeted(snapshot), search).hitters)

  expect(listed({ all: true, contract: 'free-agent' })).toEqual(['Ann Free'])
  expect(listed({ all: true, contract: 'under-contract' })).toEqual(['Ben Controlled', 'Cal Estimated', 'Dee Signed'])
})

test("shortlist only lists only the pinned hitters, in the board's order, and counts only them", () => {
  const ann = hitter('Ann Pinned', { position: 'C', projected: { war: 3 } })
  const ben = hitter('Ben Unpinned', { position: 'C', projected: { war: 4 } })
  const cal = hitter('Cal Pinned', { position: 'DH', projected: { war: 2 } })
  const dee = hitter('Dee Pinned', { position: 'DH', projected: { war: 1 } })
  const snapshot = snapshotOf(ann, ben, cal, dee)
  // Pinned in another order than the board's.
  const shortlist = [cal.mlbam_id, dee.mlbam_id, ann.mlbam_id]

  const pinned = listHitters(snapshot, everyoneTargeted(snapshot), { shortlistOnly: true, shortlist })

  expect(names(pinned.hitters)).toEqual(['Ann Pinned', 'Cal Pinned', 'Dee Pinned'])
  expect(pinned.counts).toEqual({ C: 1, '1B': 0, '2B': 0, '3B': 0, SS: 0, LF: 0, CF: 0, RF: 0, DH: 2 })
  // With the other filters: Cal Pinned is the club's one target.
  const calTargeted = { positional_needs: [], targets: [cal.mlbam_id] }
  expect(names(listHitters(snapshot, calTargeted, { shortlistOnly: true, shortlist }).hitters)).toEqual([
    'Cal Pinned',
  ])
  // With no one pinned, no one.
  expect(names(listHitters(snapshot, everyoneTargeted(snapshot), { shortlistOnly: true }).hitters)).toEqual([])
  // Off, a shortlist doesn't narrow the board.
  expect(names(listHitters(snapshot, everyoneTargeted(snapshot), { shortlist }).hitters)).toEqual(['Ben Unpinned', 'Ann Pinned', 'Cal Pinned', 'Dee Pinned'])
})
