import { createFileRoute } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { CHADWICK, LAHMAN, notAffiliated, SAVANT } from '../credits.ts'
import { seasonSpan } from '../format.ts'
import { firstProjectedSeason, marcelSeasons } from '../marcel.ts'

export const Route = createFileRoute('/sources')({
  head: () => ({ meta: [{ title: 'Data & Sources · roster-builder' }] }),
  component: Sources,
})

/** Each source the board is built from, with its credit, use and terms, and the snapshot's license (ADR-0005). */
function Sources() {
  const { snapshot, club } = Route.useRouteContext()
  // Savant fills the snapshot's season, which Lahman hasn't published yet.
  const savantSeason = snapshot.season
  // Savant's files cover the seasons Marcel projects from, for their run values. Lahman covers each of them but the
  // latest, so those are the ones the overlap check compares.
  const runValueSeasons = marcelSeasons(firstProjectedSeason(savantSeason))
  const overlapSeasons = runValueSeasons.filter((season) => season < savantSeason)
  const lahmanSeasons = snapshot.league.filter((league) => league.source === 'lahman').map((league) => league.season)
  return (
    <main>
      <h1>Data &amp; Sources</h1>
      <p>
        Where the board's numbers come from, what each source is used for, and the terms it comes under. Nothing is
        scraped. Each stats source is a published database or a file its publisher offers for download, and
        contracts and trade reports come from news reports. No stats, contracts or trade reports come from FanGraphs
        or Baseball-Reference.
      </p>

      <Section id="lahman" heading={LAHMAN.name}>
        <Entry label="Credit">
          Adapted from the <a href={LAHMAN.url}>{LAHMAN.name}</a>, {LAHMAN.copyright}, donated by Sean Lahman.
        </Entry>
        <Entry label="Used for">
          Every hitter's batting lines for {spanOf(lahmanSeasons)}, which take in the seasons the backtest projects
          from, and each of those seasons' league context. Their names and birth years, and which players count as pitchers,
          from their games pitched. Where Lahman and Savant cover the same season, Lahman's lines are used.
        </Entry>
        <Entry label="License">
          <a href={LAHMAN.license.url}>{LAHMAN.license.name}</a>
        </Entry>
      </Section>

      <Section id="chadwick" heading={CHADWICK.name}>
        <Entry label="Credit">
          {/* ODC-BY's own wording for the notice it requires. */}
          Contains information from the <a href={CHADWICK.url}>{CHADWICK.name}</a>, which is made available under the
          ODC Attribution License.
        </Entry>
        <Entry label="Used for">
          Linking each player across the other sources, by their MLBAM and Baseball-Reference IDs. Also the names and
          birth years of hitters Lahman hasn't published yet.
        </Entry>
        <Entry label="License">
          <a href={CHADWICK.license.url}>{CHADWICK.license.name}</a>
        </Entry>
      </Section>

      <Section id="savant" heading={SAVANT.name}>
        <Entry label="Credit">
          Data from <a href={SAVANT.url}>{SAVANT.name}</a>, {SAVANT.copyright} All rights reserved.
        </Entry>
        <Entry label="Used for">
          Each hitter's {savantSeason} batting lines, until Lahman publishes {savantSeason}, and their position, from
          their outs at each position in {savantSeason}. Their {savantSeason} team, the one Savant lists them under
          for their baserunning. Their Fielding Run Value and baserunning run value for {spanOf(runValueSeasons)}, which
          Projected WAR (approx.) adds. {savantSeason}'s league context and run environment. Savant's {spanOf(overlapSeasons)}{' '}
          batting lines are only compared with Lahman's, to prove the two agree, and
          give the backtest its {savantSeason - 1} league context. Their Statcast metrics for {savantSeason}, which
          the upside flags are raised from and the player card shows, and for {savantSeason - 1}, which the flag
          backtest flags hitters on.
        </Entry>
        <Entry label="License">
          {/* MLBAM's terms, as its copyright notice words them. */}
          None. The data is {SAVANT.copyright}, whose terms permit only individual, non-commercial, non-bulk use of it.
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
      </Section>

      <Section id="contracts" heading="Contracts">
        <Entry label="Credit">
          News reports and club announcements. Every contract row cites the reports it's taken from.
        </Entry>
        <Entry label="Used for">
          Each target's team as of the lockout, and what they're owed from {firstProjectedSeason(savantSeason)}:
          nothing yet, as a free agent; the last season of their team control; or each guaranteed season of their
          contract, with its options and opt-outs.
        </Entry>
        <Entry label="License">
          None. Each report remains its publisher's: a row records a contract's terms in its own words and links to
          the report rather than copying it.
        </Entry>
        <h3>Curated by hand</h3>
        <p>
          No source of contract data can be used without scraping, so the rows are curated by hand, for the targets
          only. Claude, an AI model, drafts each row from individual news reports and club announcements, never from
          Spotrac, Cot's Baseball Contracts, FanGraphs or Baseball-Reference. MLB Trade Rumors' reporting may be cited
          for a contract's terms and a hitter's status, but never its arbitration projections: the board estimates
          arbitration salaries by its own rule. The maintainer checks every row against its reports before it is
          added.
        </p>
      </Section>

      <Section id="trade-reports" heading="Trade reports">
        <Entry label="Credit">
          Public offseason news reports and club beat reporting. Every trade report cites the reports it's taken from.
        </Entry>
        <Entry label="Used for">
          Noting targets under contract whose teams have been reported during the{' '}
          {seasonSpan(savantSeason, firstProjectedSeason(savantSeason))} offseason as open to trading them, shopping
          them, listening on offers, or holding trade talks. Shown in the needs guide, on the board, and on the player
          card.
        </Entry>
        <Entry label="License">
          None (and not MLBAM data). Each report remains its publisher's: a row summarizes the selling team's reported
          stance in its own words and links to the report rather than copying it.
        </Entry>
        <h3>Curated by hand</h3>
        <p>
          No public dataset records which hitters teams are open to trading without scraping, so trade reports are
          curated by hand from current-offseason reporting, for targets under contract only. Nothing is scraped.
          Entries come from individual news articles, club beat reports, and national or MLB Trade Rumors news
          summaries citing front-office reporting — never from Spotrac, Cot's Baseball Contracts, FanGraphs or
          Baseball-Reference, and never from speculative trade proposals or club-specific links. An AI model may draft
          rows with supporting quotes, and a person checks every row against its cited reports before it is added.
          Absence of a trade report never means a team won't listen.
        </p>
      </Section>

      <Section id="licenses" heading="Licenses">
        <p>
          The snapshot, the data this site serves, is licensed {LAHMAN.license.name}, because it's adapted from the{' '}
          {LAHMAN.name}, which is share-alike. Fields derived even in part from MLBAM data are excluded from that
          license, because they're {SAVANT.copyright}: {savantSeason}'s lines, league context and run environment,
          each hitter's position and {savantSeason} team, every projection and its Projected WAR (approx.), the
          club's positional needs and which hitters are targets, each hitter's Statcast metrics and
          upside flags, and both backtests. The snapshot's schema marks each of them © MLBAM.
        </p>
        <p>The code is licensed MIT.</p>
      </Section>

      <Section id="own-data" heading="A club's own data">
        <p>
          The pipeline reads every source at one boundary, which is where a club's own data, such as a licensed
          Statcast feed or biomechanics, would plug in. None is used here.
        </p>
      </Section>

      <Section id="affiliation" heading="Not affiliated">
        <p>{notAffiliated(club)}</p>
      </Section>
    </main>
  )
}

/** One of the page's sections, named by its heading. */
function Section({ id, heading, children }: { id: string; heading: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id}>{heading}</h2>
      {children}
    </section>
  )
}

/** One fact about a source, such as its credit or its license, with its label. */
function Entry({ label, children }: { label: string; children: ReactNode }) {
  return (
    <p>
      <strong>{label}:</strong> {children}
    </p>
  )
}

/** Seasons as the page names them: one season, or the span from the first to the last. */
function spanOf(seasons: number[]): string {
  return seasonSpan(Math.min(...seasons), Math.max(...seasons))
}
