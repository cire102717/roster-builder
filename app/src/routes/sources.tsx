import { createFileRoute } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { seasonRange } from '../format.ts'

export const Route = createFileRoute('/sources')({
  head: () => ({ meta: [{ title: 'Data & Sources · roster-builder' }] }),
  component: Sources,
})

/** Every source the board is built from, what it's used for, the credit it requires and its terms (ADR-0001, ADR-0005). */
function Sources() {
  const { snapshot, club } = Route.useRouteContext()
  // Savant fills the snapshot's season, which Lahman hasn't published yet.
  const savantSeason = snapshot.season
  const seasons = snapshot.league.map((league) => league.season)
  const lahmanSeasons = snapshot.league.filter((league) => league.source === 'lahman').map((league) => league.season)
  return (
    <main>
      <h1>Data &amp; Sources</h1>
      <p>
        Where the board's numbers come from, what each source is used for, and the terms it comes under. Nothing is
        scraped. Each source is a published database or a file its publisher offers for download, and no stats come
        from FanGraphs or Baseball-Reference.
      </p>

      <Source id="lahman" name="Lahman Baseball Database">
        <Entry label="Credit">
          Adapted from the <a href="https://sabr.org/lahman-database/">Lahman Baseball Database</a>, © 1996–2025 SABR,
          donated by Sean Lahman.
        </Entry>
        <Entry label="Used for">
          Every hitter's batting lines for {spanOf(lahmanSeasons)}, and for the earlier seasons the backtest projects
          from. Their names and birth years, and which players count as pitchers, from their games pitched. Where
          Lahman and Savant cover the same season, Lahman's lines are used.
        </Entry>
        <Entry label="License">
          <a href="https://creativecommons.org/licenses/by-sa/3.0/">CC BY-SA 3.0</a>
        </Entry>
      </Source>

      <Source id="chadwick" name="Chadwick Baseball Bureau Persons Register">
        <Entry label="Credit">
          Contains information from the{' '}
          <a href="https://github.com/chadwickbureau/register">Chadwick Baseball Bureau Persons Register</a>, which is
          made available under the ODC Attribution License.
        </Entry>
        <Entry label="Used for">
          Linking each player across the other sources, by their MLBAM and Baseball-Reference IDs. Also the names and
          birth years of hitters Lahman hasn't published yet.
        </Entry>
        <Entry label="License">
          <a href="https://opendatacommons.org/licenses/by/1-0/">ODC-BY 1.0</a>
        </Entry>
      </Source>

      <Source id="savant" name="Baseball Savant">
        <Entry label="Credit">
          Data from <a href="https://baseballsavant.mlb.com/">Baseball Savant</a>, © MLB Advanced Media, L.P. All
          rights reserved.
        </Entry>
        <Entry label="Used for">
          Each hitter's {savantSeason} batting lines, until Lahman publishes {savantSeason}, and their position, from
          their outs at each position in {savantSeason}. Their Fielding Run Value and baserunning run value for{' '}
          {spanOf(seasons)}, which Projected WAR (approx.) adds. {savantSeason}'s league and run environment. Savant's{' '}
          {spanOf(lahmanSeasons)} batting lines are only compared with Lahman's, to prove the two agree, and give the
          backtest its {savantSeason - 1} league.
        </Entry>
        <Entry label="License">
          None. The data is © MLB Advanced Media, L.P., which permits only individual, non-commercial use, and this
          project is non-commercial.
        </Entry>
        <h3>Downloaded by hand</h3>
        <p>
          MLB's terms of use forbid collecting its data with automated scripts, so nothing here does. A person
          downloads each Savant file with the site's own Download CSV button. A script opens each leaderboard with its
          filters set, then waits while they check the page and click. Automating that click would be the same thing
          done more slowly.
        </p>
        <p>
          Everything after the download is automated, starting with a check that each file is the one asked for. The
          raw files stay on the maintainer's computer. They aren't in the project's repository, and only fields
          derived from them reach this site.
        </p>
      </Source>

      <Source id="licenses" name="Licenses">
        <p>
          The snapshot, the data this site serves, is licensed CC BY-SA 3.0, because it's adapted from the Lahman
          Baseball Database, which is share-alike. Fields derived even in part from MLBAM data are excluded from that
          license, because they're © MLB Advanced Media, L.P.: {savantSeason}'s lines and league, each hitter's
          position, every projection and its Projected WAR (approx.), and the backtest. The snapshot's schema marks
          each of them © MLBAM.
        </p>
        <p>The code is licensed MIT.</p>
      </Source>

      <Source id="own-data" name="A club's own data">
        <p>
          The pipeline reads every source at one boundary, which is where a club's own data, such as a licensed
          Statcast feed or biomechanics, would plug in. None is used here.
        </p>
      </Source>

      <Source id="affiliation" name="Not affiliated">
        <p>Non-commercial; not affiliated with MLB or the {club.name}.</p>
      </Source>
    </main>
  )
}

function Source({ id, name, children }: { id: string; name: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id}>{name}</h2>
      {children}
    </section>
  )
}

function Entry({ label, children }: { label: string; children: ReactNode }) {
  return (
    <p>
      <strong>{label}:</strong> {children}
    </p>
  )
}

/** Seasons as the page names them: one season, or the span from the first to the last. */
function spanOf(seasons: number[]): string {
  const first = Math.min(...seasons)
  const last = Math.max(...seasons)
  return first === last ? String(first) : seasonRange(first, last)
}
