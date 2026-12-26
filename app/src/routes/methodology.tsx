import { createFileRoute } from '@tanstack/react-router'
import { type Assumption, type Basis, DEFAULT_VALUATION, defaultAssumptions, shownRange, shownValue } from '../assumptions.ts'
import type { Briefs, ClubProfile, Pool } from '../club.ts'
import { Citation, Citations, sourcesLabel } from '../components/citation.tsx'
import { ScrollTable } from '../components/scroll-table.tsx'
import { baseballDecimal, dollars, LIST, seasonSpan } from '../format.ts'
import { lastSeasonOwed } from '../hitter-valuation.ts'
import { paIn } from '../lines.ts'
import { firstProjectedSeason, LOW_RELIABILITY, MARCEL_WEIGHTS } from '../marcel.ts'
import { isRegular, peerCounts, REGULAR_MIN_PA } from '../percentiles.ts'
import type { LeagueContext } from '../snapshot/rows.ts'
import type { Backtest, FlagGroup, Snapshot, WarInputs } from '../snapshot/snapshot.gen.ts'
import { boardTeam, FREE_AGENT, OURS, UNKNOWN_TEAM } from '../teams.ts'
import { FLAG_NAMES } from '../upside-flags.ts'
import { LAST_SEASON_VALUED, type Salary, valuation } from '../valuation.ts'
import { salaryRule, statusName, WHAT_A_TRADE_COSTS } from '../valuation-text.ts'

export const Route = createFileRoute('/methodology')({
  head: () => ({ meta: [{ title: 'Methodology · roster-builder' }] }),
  component: Methodology,
})

function Methodology() {
  const { snapshot, club, pool, briefs } = Route.useRouteContext()
  // Marcel projects the season after the snapshot's latest one first.
  const projected = firstProjectedSeason(snapshot.season)
  const { backtest, war_inputs: warInputs } = snapshot
  const latestLeague = snapshot.league.find((league) => league.season === snapshot.season)
  return (
    <main>
      <h1>Methodology</h1>
      <p>
        How the board projects each hitter, how well that has worked, how a projection becomes Projected WAR
        (approx.), and what the numbers can't tell you.
      </p>

      <section aria-labelledby="marcel">
        <h2 id="marcel">How Marcel projects a hitter</h2>
        <p>
          Every projection on the board is Marcel, the method Tom Tango published in{' '}
          <a href="https://tangotiger.net/archives/stud0346.shtml">The 2004 Marcels</a>. It's used as he
          published it, with the two departures set out under Limits below. It's deliberately simple, so every
          step can be explained in a sentence and checked by hand:
        </p>
        <ol>
          <li>
            <strong>The last three seasons, the latest counting most.</strong> They're weighted{' '}
            {listed(MARCEL_WEIGHTS)}, most recent first.
          </li>
          <li>
            <strong>Pulled toward the league average.</strong> Marcel adds 1,200 PA of league-average hitting to
            those seasons. A hitter with little history is pulled most of the way to average, and one with three
            full seasons much less.
          </li>
          <li>
            <strong>Restated in the latest season's league.</strong> Each rate is adjusted to the run environment of
            the latest season.
          </li>
          <li>
            <strong>Aged.</strong> Hitters improve until 29 and decline after it. Each rate rises 0.6% for every
            year under 29 and falls 0.3% for every year over.
          </li>
          <li>
            <strong>Playing time.</strong> Projected PA are half of last season's, plus a tenth of the season
            before's, plus 200.
          </li>
        </ol>
        <p>
          <strong>Reliability</strong> is how much of a projection rests on the hitter's own history rather than the
          league average, from 0 to 1. The board badges a reliability below {LOW_RELIABILITY.toFixed(2)}, about one
          full season of PA, as low.
        </p>
        <p>
          Marcel projects one season, {projected}. For {seasonSpan(projected + 1, projected + 5)}, the board
          repeats Marcel's age adjustment each year, with PA held at {projected}'s.
        </p>
      </section>

      <section aria-labelledby="backtest">
        <h2 id="backtest">How well Marcel projects: the backtest</h2>
        {backtest ? (
          <BacktestResults backtest={backtest} />
        ) : (
          <p>The backtest scored no hitters, so Marcel hasn't been tested.</p>
        )}
      </section>

      <section aria-labelledby="war">
        <h2 id="war">How a projection becomes Projected WAR (approx.)</h2>
        <ProjectedWarMethod season={snapshot.season} league={latestLeague} inputs={warInputs} />
      </section>

      <section aria-labelledby="percentiles">
        <h2 id="percentiles">Percentiles among regulars</h2>
        <Percentiles snapshot={snapshot} />
      </section>

      <section aria-labelledby="team">
        <h2 id="team">Each hitter's team</h2>
        <Teams snapshot={snapshot} club={club} />
      </section>

      <section aria-labelledby="pool">
        <h2 id="pool">Positional needs and the pool</h2>
        <NeedsAndPool snapshot={snapshot} club={club} pool={pool} />
      </section>

      {/* The board's competitive window links here, and its payroll room to Default assumptions below. */}
      <section aria-labelledby="competitive-window">
        <h2 id="competitive-window">Competitive window</h2>
        <CompetitiveWindow window={club.competitive_window} />
      </section>

      <section aria-labelledby="upside-flags">
        <h2 id="upside-flags">Upside flags</h2>
        <UpsideFlagsMethod snapshot={snapshot} />
      </section>

      <section aria-labelledby="trade-reports">
        <h2 id="trade-reports">Trade reports</h2>
        <TradeReportsMethod season={snapshot.season} />
      </section>

      <section aria-labelledby="valuation">
        <h2 id="valuation">How the board values a hitter</h2>
        <ValuationMethod club={club} />
      </section>

      <section aria-labelledby="assumptions">
        <h2 id="assumptions">Default assumptions</h2>
        <p>
          The board's assumptions panel changes any of them, within the range it accepts, and the link keeps the
          change. A link with a value outside it falls back to the default, with a notice.
        </p>
        <AssumptionsTable club={club} />
      </section>

      {briefs && (
        <section aria-labelledby="briefs">
          <h2 id="briefs">How Briefs are grounded</h2>
          <BriefsMethod briefs={briefs} />
        </section>
      )}

      <section aria-labelledby="limits">
        <h2 id="limits">Limits</h2>
        <ul>
          <li>
            Marcel sees only the stat line. It knows nothing of quality of contact, injuries, changes of role, parks
            or scouting reports.
          </li>
          <li>
            Every hitter ages on the same curve. A hitter with a short history, such as a rookie, is projected close
            to league average, whatever their minor-league record.
          </li>
          <li>Playing time is a formula, not a depth chart. It can't know who'll start.</li>
          {backtest && <BacktestLimits backtest={backtest} />}
          <li>
            Marcel as published leaves each season's pitchers out of its league average. Lahman hasn't published{' '}
            {snapshot.season} yet, so there's no telling who pitched, and {snapshot.season}'s league is everyone in
            Savant's batting file instead.
            {backtest && (
              <>
                {' '}
                The backtest treats {backtest.season - 1} the same way. With {backtest.season - 1}'s league from
                Lahman, as published, Marcel's error would be <AsPublishedComparison backtest={backtest} />.
              </>
            )}
          </li>
          <li>
            {seasonSpan(projected + 1, projected + 5)} aren't Marcel, which projects one season, so they can't be
            backtested.
          </li>
          <ProjectedWarLimits season={snapshot.season} inputs={warInputs} />
          <ValuationLimits snapshot={snapshot} pool={pool} />
        </ul>
      </section>
    </main>
  )
}

/** Where the board's team for each hitter comes from, with the snapshot's count of hitters it
 * has none for, and how it marks the club's own. */
function Teams({ snapshot, club }: { snapshot: Snapshot; club: ClubProfile }) {
  const { season, hitters } = snapshot
  const unlisted = hitters.filter((hitter) => boardTeam(hitter).kind === 'unknown')
  const mostPa = Math.max(...unlisted.map((hitter) => paIn(hitter, season)))
  return (
    <>
      <p>
        A target's team is the one their contract row gives as of the lockout, from the reports it cites, and a
        free agent shows as {FREE_AGENT}.
      </p>
      <p>
        Anyone else's is their {season} team, the one Savant's {season} baserunning file lists them under. Savant's
        batting file doesn't give one. Savant lists a hitter traded during the season under the last team they
        batted for, so they show the team they were traded to.
      </p>
      <p>
        That's their team at the end of {season}, not now, so a hitter who isn't a target and was traded since
        still shows the team they were traded from.
      </p>
      <p>
        {unlisted.length === 0
          ? 'Every hitter on the board is a target or in the baserunning file.'
          : `${unlisted.length} of the ${hitters.length} ${hitters.length === 1 ? 'hitter' : 'hitters'} on the board ${
              unlisted.length === 1
                ? `isn't a target and isn't in the baserunning file, with ${mostPa} PA`
                : `aren't targets and aren't in the baserunning file, none with more than ${mostPa} PA`
            } in ${season}, so their team shows as ${UNKNOWN_TEAM}.`}{' '}
        Hitters on {club.abbreviation}, the {club.name}, are marked {OURS} on the board.
      </p>
    </>
  )
}

// The worked example's hitter: made up, so no refresh changes it, and under team control through
// 2031, so it has two pre-arbitration seasons and then arbitration years 1–3. Their Projected WAR
// (approx.) rises from 2.6 in 2027 to 3.0, as a young hitter's does.
const EXAMPLE_WAR = [2.6, 2.8, 2.9, 3.0, 3.0, 3.0].map((war, i) => ({ season: 2027 + i, war }))
const EXAMPLE_TEAM_CONTROL = { kind: 'team control', lastSeason: 2031, estimated: false } as const

/** How the valuation turns Projected WAR (approx.) and a contract into surplus value or break-even
 * salary (ADR-0006, ADR-0008), at `club`'s default assumptions, with an example the valuation
 * itself works out, so the page can't drift from it. */
function ValuationMethod({ club }: { club: ClubProfile }) {
  const defaults = defaultAssumptions(club)
  const { minimumSalary, dollarsPerWar, salaryInflation, discountRate, freeAgentContractLength } = defaults
  const shares = LIST.format([defaults.arbitrationYear1, defaults.arbitrationYear2, defaults.arbitrationYear3].map(
    ({ value }) => `${value}%`,
  ))
  const contractLength = shownValue(freeAgentContractLength)
  const example = valuation(EXAMPLE_WAR, EXAMPLE_TEAM_CONTROL, DEFAULT_VALUATION)
  const asFreeAgent = valuation(EXAMPLE_WAR, { kind: 'free agent' }, DEFAULT_VALUATION)
  if (example.measure !== 'surplus value' || asFreeAgent.measure !== 'break-even salary') {
    throw new Error('The worked example is under team control, then a free agent')
  }
  return (
    <>
      <p>
        The board values each target from their contract and their Projected WAR (approx.) for each season. A
        hitter under contract or team control gets surplus value. A free agent, who has no contract during the
        lockout, gets a break-even salary instead.
      </p>
      <dl>
        <dt>Market value</dt>
        <dd>
          What a season is worth: its Projected WAR (approx.) times dollars per Projected WAR (approx.),{' '}
          {shownValue(dollarsPerWar)} by default, grown by salary inflation, {shownValue(salaryInflation)}, for each
          season after 2027. A season below replacement level is worth nothing, never less: the club can always play
          a replacement-level hitter instead. The minimum salary and dollars per Projected WAR (approx.) are both read
          as 2027's: 2027 uses them as they are, and each later season grows them by salary inflation. The minimum
          salary's default, {shownValue(minimumSalary)}, is the expired CBA's figure for 2026, and dollars per
          Projected WAR (approx.) comes from the 2025–26 offseason.
        </dd>
        <dt>Team control and estimated salaries</dt>
        <dd>
          A hitter under team control is paid by rule, so each of their salaries is estimated: the minimum salary for
          a pre-arbitration season, and {shares} of market value for arbitration years 1, 2 and 3, the last three
          seasons of team control, never less than the minimum salary. Team control no report states ends six
          seasons after the hitter's MLB debut year, and is badged as estimated. A guaranteed contract's salaries are
          sourced: each season's is the contract's reported average annual value.
        </dd>
        <dt>The option rule</dt>
        <dd>
          Whether an option is exercised is an assumption too. A club exercises its option when the season's market
          value exceeds the option's price less its buyout, which it owes either way. A player exercises theirs when
          the option's salary exceeds their market value. A mutual option is always declined, since both sides would
          have to want it. A vesting option counts as a club option, and an opt-out as a player option on the next
          season. A declined option or an opt-out taken ends the contract: that season's market value isn't counted,
          but any buyout is.
        </dd>
        <dt>Discounting</dt>
        <dd>
          Each season's surplus, its market value less its salary, is discounted to 2027 at the discount rate,{' '}
          {shownValue(discountRate)} by default, and the seasons are summed into surplus value. At a discount rate
          equal to salary inflation, a projected win is worth the same in every season once discounted.
        </dd>
        <dt>The valuation horizon</dt>
        <dd>
          Surplus value covers the seasons from 2027 through the end of the contract or of team control, at most six.
          A free agent's break-even salary covers the assumed contract length, {contractLength} by default.
        </dd>
        <dt>Break-even salary</dt>
        <dd>
          A free agent has no salary to subtract, so the board gives the highest yearly salary at which their surplus
          value over the assumed contract length would be zero: worth up to that much a year over that many years.
          It isn't a guess at what they'll sign for. When it falls below the minimum salary, the board says so,
          rather than give a number that could be read as an offer.
        </dd>
      </dl>
      <p>
        A worked example, at the default assumptions: a made-up hitter under team control through 2031, projected
        for {EXAMPLE_WAR[0]!.war.toFixed(1)} Projected WAR (approx.) in 2027. The board works it out the same way it
        values every target.
      </p>
      <ScrollTable caption="Worked example: a hitter under team control through 2031">
        <thead>
          <tr>
            <th scope="col">Season</th>
            <th scope="col">Projected WAR (approx.)</th>
            <th scope="col">Status</th>
            <th scope="col">Market value</th>
            {/* Without a width of its own, a phone squeezes Salary to a word a line. */}
            <th scope="col" className="min-w-36 print:min-w-0">
              Salary
            </th>
            <th scope="col">Surplus</th>
            <th scope="col">In 2027's dollars</th>
          </tr>
        </thead>
        <tbody>
          {example.seasons.map((season) => (
            <tr key={season.season}>
              <th scope="row">{season.season}</th>
              <td>{season.war.toFixed(1)}</td>
              <td>{statusName(season.status)}</td>
              <td>{dollars(season.marketValue)}</td>
              <td>{salaryText(season.salary)}</td>
              <td>{dollars(season.surplus)}</td>
              <td>{dollars(season.presentValue)}</td>
            </tr>
          ))}
        </tbody>
      </ScrollTable>
      <p>Summed, their surplus value is {dollars(example.surplusValue)}.</p>
      <p>
        {asFreeAgent.breakEven === 'below the minimum salary'
          ? `As a free agent, their break-even salary over ${contractLength} would be below the minimum salary.`
          : `As a free agent, their break-even salary over ${contractLength} would be ${dollars(
              asFreeAgent.breakEven.dollars,
            )}: worth up to ${dollars(asFreeAgent.breakEven.dollars)} a year over ${contractLength}.`}
      </p>
    </>
  )
}

/** A season's salary, with the rule an estimated one is set by. */
function salaryText(salary: Salary): string {
  return salary.basis === 'estimated' ? `${dollars(salary.dollars)}, ${salaryRule(salary)}` : dollars(salary.dollars)
}

/** Each assumption's default, with where it comes from and why, and the values it accepts. */
function AssumptionsTable({ club }: { club: ClubProfile }) {
  return (
    <ScrollTable caption="Default assumptions">
      <thead>
        <tr>
          <th scope="col">Assumption</th>
          <th scope="col">Default</th>
          {/* Prose columns keep room to read on a phone rather than squeezing to a word a line. */}
          <th scope="col" className="min-w-56 text-left print:min-w-0">
            Source
          </th>
          <th scope="col" className="min-w-80 text-left print:min-w-0">
            Why
          </th>
          <th scope="col">Accepted range</th>
        </tr>
      </thead>
      <tbody>
        {Object.entries<Assumption>(defaultAssumptions(club)).map(([key, assumption]) => (
          <tr key={key}>
            <th scope="row" id={key === 'payrollRoom' ? 'payroll-room' : undefined}>
              {assumption.label}
            </th>
            <td>{shownValue(assumption)}</td>
            <td className="text-left">
              <BasisOf basis={assumption.basis} />
            </td>
            <td className="text-left">{assumption.reason}</td>
            {/* What the board's panel and a link take. */}
            <td className="whitespace-nowrap">{shownRange(assumption)}</td>
          </tr>
        ))}
      </tbody>
    </ScrollTable>
  )
}

/** Where a default comes from: the report it's cited from, or "Judgment", with the reports a
 * judgment rests on. */
function BasisOf({ basis }: { basis: Basis }) {
  if (basis.kind === 'cited') return <Citation source={basis.source} />
  if (basis.sources.length === 0) return 'Judgment'
  return (
    <>
      Judgment, from <Citations sources={basis.sources} />
    </>
  )
}

/** How the club's positional needs and the pool are worked out (ADR-0009), with the snapshot's
 * margin, the club's needs and count of targets from its pool, and the limit they share: the
 * club's 2026 roster. */
function NeedsAndPool({ snapshot, club, pool }: { snapshot: Snapshot; club: ClubProfile; pool: Pool }) {
  const { season, upgrade_margin: margin } = snapshot
  const { positional_needs: needs, targets } = pool
  const projectedSeason = firstProjectedSeason(season)
  const targetCount = targets.length
  return (
    <>
      <p>
        A positional need is a position where the club's best {projectedSeason} Projected WAR (approx.) is below the
        median of the regulars there, the hitters with at least {REGULAR_MIN_PA} PA in {season}. Any of the club's
        hitters can be its best, regulars or not. Where it has none, its best is 0, replacement level.
      </p>
      <p>
        A target is a regular who isn't on the club, at a positional need, and projects at least {margin.toFixed(1)}{' '}
        Projected WAR (approx.) more than the club's best there in {projectedSeason}: an upgrade. A regular who
        isn't on the club and carries an upside flag is a target too, whatever their position or margin. A hitter
        who has signed overseas for {projectedSeason} is no target. The pool is the targets. The margin and the flags'
        thresholds keep it small enough to curate a contract for each target by hand. A hitter is on the
        club when Savant lists them under {club.abbreviation}, the {club.name}, in {season}, or when their contract row
        puts them on it as of the lockout. The board starts from the pool, and All hitters widens it.
      </p>
      <p>
        This snapshot has{' '}
        {needs.length === 0
          ? 'no positional needs'
          : `${needs.length} ${needs.length === 1 ? 'positional need' : 'positional needs'}, ${LIST.format(
              needs.map(({ position }) => position),
            )},`}{' '}
        and {targetCount} {targetCount === 1 ? 'target' : 'targets'}.
      </p>
      <p>
        The needs rest on the club's {season} roster. Its moves since the {season} season aren't in the snapshot, so a
        need it has filled since still shows, and one it has opened since doesn't.
      </p>
    </>
  )
}

/** The club's competitive window, why it's read that way and the reports it rests on. */
function CompetitiveWindow({ window }: { window: ClubProfile['competitive_window'] }) {
  return (
    <>
      <p>
        {seasonSpan(window.first_season, window.last_season)}, our reading of the club's public statements.{' '}
        {window.reason}
      </p>
      <p>
        {sourcesLabel(window.sources)}: <Citations sources={window.sources} />.
      </p>
    </>
  )
}

/** What each upside flag means (ADR-0004), at the snapshot's thresholds, with how many regulars carry one and
 * whether the flags have worked: the flag backtest, whatever it found. */
function UpsideFlagsMethod({ snapshot }: { snapshot: Snapshot }) {
  const { season, upside_flag_thresholds: thresholds, flag_backtest: backtest } = snapshot
  const regulars = snapshot.hitters.filter((hitter) => isRegular(hitter, season))
  const flagged = regulars.filter((hitter) => hitter.upside_flags.length > 0)
  const flaggedOn = backtest.season - 1
  const groups: Array<[string, FlagGroup]> = [
    ['Any flag', backtest.any_flag],
    [FLAG_NAMES.xwoba_ahead_of_woba, backtest.xwoba_ahead_of_woba],
    [FLAG_NAMES.hard_contact_on_the_ground, backtest.hard_contact_on_the_ground],
    ['No flag', backtest.unflagged],
  ]
  return (
    <>
      <p>
        An upside flag marks a hitter whose Statcast metrics ran ahead of their results. It's a rule anyone can
        check, not a projection: it changes no number on the board. Only a hitter with at least {thresholds.min_pa}{' '}
        PA in {season} can carry one. There are two:
      </p>
      <dl>
        <dt>{FLAG_NAMES.xwoba_ahead_of_woba}</dt>
        <dd>
          Their xwOBA, what Savant expects from how hard and at what angle they hit the ball, with their strikeouts
          and walks, was at least {baseballDecimal(thresholds.xwoba_lead, 3)} above their wOBA. Both are Savant's
          own.
        </dd>
        <dt>{FLAG_NAMES.hard_contact_on_the_ground}</dt>
        <dd>
          Their hard-hit rate, the share of their batted balls hit at 95 mph or more, was at least{' '}
          {thresholds.hard_hit_pct}%, and their ground-ball rate at least {thresholds.gb_pct}%. The same contact in
          the air would do more damage.
        </dd>
      </dl>
      <p>
        In this snapshot, {flagged.length} of the {regulars.length} regulars{' '}
        {flagged.length === 1 ? 'carries' : 'carry'} at least one. The thresholds were set from the 2026 regulars'
        metrics alone, before the flag backtest was first run, and its result is no reason to change them. A metric
        Savant leaves blank raises no flag.
      </p>
      <p>
        The flag backtest asks whether the flags have worked. It flags hitters on {flaggedOn}, by the same rules, and
        checks their {backtest.season} wOBA against the one Marcel projected for them. It counts only hitters with at
        least {thresholds.min_pa} PA in both seasons. A hitter with both flags counts in each flag's row, and once in
        Any flag. One season and groups this small can't settle it.
      </p>
      <ScrollTable
        caption={`Flag backtest: flagged on ${flaggedOn}, scored on ${backtest.season}`}
      >
        <thead>
          <tr>
            <th scope="col">Regulars</th>
            <th scope="col">Hitters</th>
            <th scope="col">Beat their projection</th>
            <th scope="col">Mean difference in wOBA</th>
          </tr>
        </thead>
        <tbody>
          {groups.map(([name, group]) => (
            <tr key={name}>
              <th scope="row">{name}</th>
              <td>{group.hitters}</td>
              <td>{group.beat_projection === null ? 'No hitters' : `${(group.beat_projection * 100).toFixed(1)}%`}</td>
              <td>{group.mean_difference === null ? 'No hitters' : signedWoba(group.mean_difference)}</td>
            </tr>
          ))}
        </tbody>
      </ScrollTable>
    </>
  )
}

/** How a Brief is written and checked, and how the club's Briefs came out (ADR-0007). */
function BriefsMethod({ briefs }: { briefs: Briefs }) {
  const { stats } = briefs
  return (
    <>
      <p>
        An Acquisition &amp; Development Brief is a one-page summary of a target, written by a language model ahead of
        time and reviewed before it's published. The site never calls the model. For each target, the model is given
        one sheet of facts from the snapshot, the valuation at the default assumptions, and the club's needs, window
        and payroll room, and every claim has to cite the facts it rests on.
      </p>
      <p>
        The citation check, which uses no model, then compares the Brief with those facts. It fails a Brief with a
        number that matches no fact it cites, a claim with no citation, a citation that isn't on the sheet, a missing
        section, too much text, markup, or another club's name, and a response it can't read as a Brief. A Brief that fails is written once more. If it fails again it's blocked: its text is thrown away, and
        its page says so. The check covers numbers and citations, not judgment, so a claim can be cited correctly and
        still be a weak argument.
      </p>
      <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1 type-small [&_dd]:my-0 [&_dt]:font-semibold">
        <dt>Model</dt>
        <dd>{briefs.model_id}</dd>
        <dt>Prompt version</dt>
        <dd>{briefs.prompt_version}</dd>
        <dt>Schema version</dt>
        <dd>{briefs.schema_version}</dd>
        <dt>Published</dt>
        <dd>{stats.published}</dd>
        <dt>Passed after one retry</dt>
        <dd>{stats.retried}</dd>
        <dt>Blocked</dt>
        <dd>{stats.blocked}</dd>
        <dt>Tokens read</dt>
        <dd>{stats.input_tokens.toLocaleString('en-US')}</dd>
        <dt>Tokens written</dt>
        <dd>{stats.output_tokens.toLocaleString('en-US')}</dd>
      </dl>
    </>
  )
}

/** What trade reports cover and what their absence means (ADR-0011). */
function TradeReportsMethod({ season }: { season: number }) {
  const offseason = seasonSpan(season, firstProjectedSeason(season))
  return (
    <>
      <p>
        A trade report records current-offseason public reporting — published on or after October 1, {season}, for
        the {offseason} offseason — that a target's team is shopping them, actively listening on offers, open to
        trading them, or has held trade talks involving them. Reports are league-wide and cover targets under
        contract only: they summarize the selling team's reported stance rather than linking hitters to a specific
        acquiring club, and speculative trade ideas or proposals don't qualify. Free agents have no trade report
        because they aren't under contract.
      </p>
      <p>
        The needs guide lists only free agents and targets with a trade report, and the board's Free agents &amp;
        in trade talks filter narrows the board to the same group, without changing the underlying pool. Every{' '}
        <strong>In trade talks</strong> badge on the board is backed by a summary and clickable dated citations on
        the player card.
      </p>
      <p>
        Absence of a trade report never means a hitter is untouchable or that a team won't listen — only that no
        curated current-offseason report says their team is open to trading them. Nor does a trade report guarantee
        a hitter will move.
      </p>
    </>
  )
}

/** How the player card's percentiles work, with the snapshot's count of regulars. */
function Percentiles({ snapshot }: { snapshot: Snapshot }) {
  const { season, hitters } = snapshot
  const projected = firstProjectedSeason(season)
  const { regulars, fielders } = peerCounts(snapshot)
  return (
    <>
      <p>
        The player card ranks the value in each hitter's {projected} projection among the regulars' projections,
        as a percentile.
      </p>
      <ul>
        <li>
          <strong>Regulars</strong> are hitters with at least {REGULAR_MIN_PA} PA in {season}: {regulars} of
          the {hitters.length} {hitters.length === 1 ? 'hitter' : 'hitters'} on the board. A hitter with no line for{' '}
          {season} had no PA in it.
        </li>
        <li>
          <strong>A percentile</strong> is the share of the regulars whose value is worse than the hitter's, with an
          equal value counting half, times 100 and rounded to a whole number from 0 to 100. A regular is one of the
          regulars, so their own value counts as an equal one. Values are compared as the card shows them, so two
          that look the same are equal.
        </li>
        <li>
          <strong>Projected WAR (approx.) and its runs</strong> are ranked as the projection's totals, the same
          numbers the board ranks by, so the card never contradicts the board's order. Playing time is part of a
          hitter's value.
        </li>
        <li>
          <strong>Fielding</strong> is ranked among fielders only: the {fielders}{' '}
          {fielders === 1 ? "regular who isn't a DH" : "regulars who aren't DHs"}. A DH gets no fielding runs, and
          ranked at zero would look like an average fielder. A DH's card says "Doesn't field" instead.
        </li>
        <li>
          <strong>Hitting</strong> is ranked by four rates in the projected line: wOBA; K%, SO ÷ PA; BB%, BB ÷ PA,
          with intentional walks among the walks; and ISO, (2B + 2 × 3B + 3 × HR) ÷ AB.
        </li>
        <li>
          <strong>K% is flipped:</strong> a higher strikeout rate is worse, so the lowest K% ranks highest and a
          higher percentile is always better.
        </li>
        <li>
          <strong>A hitter who isn't a regular</strong> is placed among the regulars' projections by the same rule,
          without being counted as one of them, so every card is ranked against the same group. Their card says so.
        </li>
        <li>
          <strong>These are percentiles of projections:</strong> where Marcel expects each hitter to rank in{' '}
          {projected}, not where they ranked in {season}. Savant's percentile rankings, which look alike, rank a
          season's results.
        </li>
        <li>
          <strong>The colors</strong> run from blue for the lowest percentiles, through grey around the 50th, to
          vermillion for the highest, in nine equal bands of 0 to 100. Each bar carries its number too, so color is
          never the only cue.
        </li>
      </ul>
    </>
  )
}

/** What the backtest found: its sample, and Marcel's error beside each baseline's. */
function BacktestResults({ backtest }: { backtest: Backtest }) {
  const { season, left_out: leftOut } = backtest
  const history = seasonSpan(season - 3, season - 1)
  const lastRepeated = `${season - 1} repeated`
  const average = `${history} average`
  // CI's backtest gate fails any snapshot in which Marcel's error isn't the lowest.
  const lowerBy = (baseline: number) => `${Math.round((1 - backtest.marcel / baseline) * 100)}%`
  return (
    <>
      <p>
        To test Marcel, the pipeline projects {season} from {history}, as if {season} hadn't happened, and
        compares each hitter's projected wOBA with what they actually did. Two baselines, deliberately simple
        projections, are scored the same way: each hitter's {season - 1} repeated, and their {history} lines added
        together. Marcel must beat both, or CI rejects the data.
      </p>
      <p>
        The error is the root-mean-square difference between projected and actual wOBA: roughly, how far off a
        typical projection was. Lower is better.
      </p>
      <p>
        It scores the {backtest.hitters_scored} hitters with at least {backtest.min_pa} PA in {season} whom every method
        can project, each weighted by their {season} PA. Left out, though they had at least {backtest.min_pa} PA:{' '}
        {leftOut.no_seasons_before} with no season in {history}, and {leftOut.no_last_season} with none in{' '}
        {season - 1}.
      </p>
      <p>
        Marcel's error is {lowerBy(backtest.last_season_repeated)} lower than {lastRepeated}'s, and{' '}
        {lowerBy(backtest.three_season_average)} lower than the {average}'s.
      </p>
      <table>
        <caption>
          Backtest: {season} projected from {history}
        </caption>
        <thead>
          <tr>
            <th scope="col">Projection</th>
            <th scope="col">Error</th>
          </tr>
        </thead>
        <tbody>
          {(
            [
              ['Marcel', backtest.marcel],
              [lastRepeated, backtest.last_season_repeated],
              [average, backtest.three_season_average],
            ] as const
          ).map(([projection, error]) => (
            <tr key={projection}>
              <th scope="row">{projection}</th>
              <td>{wobaError(error)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}

/** How each projected season's Projected WAR (approx.) is worked out, with `season`'s numbers: the
 * latest season's, which every projected season is weighed against. */
function ProjectedWarMethod({
  season,
  league,
  inputs,
}: {
  season: number
  league: LeagueContext | undefined
  inputs: WarInputs
}) {
  // The average fielding added in, in outs at the latest season's weight.
  const fieldingRegressionOuts = inputs.fielding_regression_outs / MARCEL_WEIGHTS[0]
  const { beforeAbs, sinceAbs } = framingSeasons(season)
  const framingFactor = inputs.pre_abs_framing_factor.toFixed(2)
  return (
    <>
      <p>
        Projected WAR (approx.) is our own approximation of wins above replacement, for each projected season.
        FanGraphs' and Baseball-Reference's versions can't be used, so it's always labeled approximate. It adds
        up five kinds of runs and turns them into wins:
      </p>
      <ol>
        <li>
          <strong>Batting runs.</strong> What the hitter's projected wOBA is worth in runs above the league's: (wOBA
          − league wOBA) ÷ wOBA scale × the PA wOBA counts.
          {league && (
            <>
              {' '}
              Every projected season is weighed against {season}'s league, as its wOBA is: league wOBA{' '}
              {baseballDecimal(league.woba, 3)}, with a wOBA scale of {league.woba_scale.toFixed(3)}.
            </>
          )}
        </li>
        <li>
          <strong>The positional adjustment.</strong> Some positions are harder to fill than others, so a hitter
          who plays one is worth more than the same hitter would be at an easier one. Each position's standard
          adjustment, in the table below, is for a full season. A full season is 1,458 innings, 162 games of nine.
          In {season}, one lineup spot got {inputs.full_season_pa.toFixed(1)} PA in that many. A hitter gets the
          share of the adjustment that their projected PA make of {inputs.full_season_pa.toFixed(1)}.
        </li>
        <li>
          <strong>Fielding runs.</strong> Savant's Fielding Run Value: the runs a hitter saved against an average
          fielder at the same positions, counting catchers' framing, blocking and throwing. Their last three seasons
          are weighted {listed(MARCEL_WEIGHTS)}, as in Marcel, and average fielding is added in:{' '}
          {wholeNumber(fieldingRegressionOuts)} outs, {percent(fieldingRegressionOuts / inputs.full_season_outs)} of a
          full season's {wholeNumber(inputs.full_season_outs)}, at the latest season's weight, so{' '}
          {wholeNumber(inputs.fielding_regression_outs)} weighted outs. One season of fielding says less about the next than one season of hitting does, so it is
          pulled harder toward average than Marcel pulls hitting. A hitter gets the share of a full season of their
          fielding that their projected PA make of {inputs.full_season_pa.toFixed(1)}. A DH gets none, whatever time
          they spent in the field: the DH adjustment already allows for no glove.
          {beforeAbs.length > 0 && (
            <>
              {' '}
              Catchers' framing in {listed(beforeAbs)}, before MLB's ABS challenge system, counts for{' '}
              {framingFactor} of its runs. That's the framing factor: framing has been worth less since, and the
              standard deviation of catchers' framing runs in {listed(sinceAbs)} was {framingFactor} times that in{' '}
              {listed(beforeAbs)}.
            </>
          )}
        </li>
        <li>
          <strong>Baserunning runs.</strong> Savant's baserunning run value: the runs a hitter's running gained or
          cost against an average runner, taking extra bases and attempting steals. Their last three seasons are
          weighted the same way, per PA, and {wholeNumber(inputs.baserunning_regression_pa)} PA of average baserunning are
          added in, as Marcel adds league-average hitting. A hitter gets the share of a full season of their
          baserunning that their projected PA make of {inputs.full_season_pa.toFixed(1)}.
        </li>
        <li>
          <strong>Replacement level.</strong> Wins above replacement count from the kind of player a club can always
          find for the minimum salary. By the usual rule of thumb, a replacement player would be{' '}
          {inputs.replacement_runs_per_600_pa} runs below average for every 600 PA, so the hitter is credited with
          those runs for their projected PA.
        </li>
        <li>
          <strong>Runs into wins.</strong> The five add up to runs above replacement, which become wins by Tom
          Tango's formula: runs per win are 1.5 × the league's runs per nine innings + 3. In {season},{' '}
          {inputs.runs_per_nine_innings.toFixed(3)} runs per nine innings make {inputs.runs_per_win.toFixed(2)} runs
          per win.
        </li>
      </ol>
      <p>
        A season a hitter has no row for in Savant's fielding file counts as no outs, and one with no row in its
        baserunning file as no runs over that season's PA. Savant leaves a few fielders' Fielding Run Value blank,
        each with a handful of outs, and a blank counts as no runs.
      </p>
      <p>
        A hitter's position is where they got the most outs in the field in {season}, in Savant's Fielding Run Value
        file. A hitter whose outs in the field come to under half their games, at 27 outs a game, or who never took
        the field, is a DH. A tie goes to the position the scorer numbers first, from catcher at 2 to right field
        at 9. They keep that position in every projected season.
      </p>
      <table>
        <caption>Positional adjustments, in runs per full season</caption>
        <thead>
          <tr>
            <th scope="col">Position</th>
            <th scope="col">Runs</th>
          </tr>
        </thead>
        <tbody>
          {inputs.positional_adjustments.map(({ position, runs }) => (
            <tr key={position}>
              <th scope="row">{position}</th>
              <td>{signed(runs)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}

/** What Projected WAR (approx.) can't capture. */
function ProjectedWarLimits({ season, inputs }: { season: number; inputs: WarInputs }) {
  const byRuns = [...inputs.positional_adjustments].sort((a, b) => b.runs - a.runs)
  const most = byRuns[0]
  const least = byRuns.at(-1)
  // Marcel's playing time: at least 200 PA.
  const leastReplacementRuns = (inputs.replacement_runs_per_600_pa * 200) / 600
  const { beforeAbs, sinceAbs } = framingSeasons(season)
  return (
    <>
      {most && least && (
        <li>
          A hitter gets one position's adjustment, however they split their time. Between {most.position}, worth
          the most, and {least.position}, worth the least, that's {most.runs - least.runs} runs over a full season,
          about {Math.round((most.runs - least.runs) / inputs.runs_per_win)} wins. Their games include those they
          only pinch-hit in, so a part-time catcher can come out as a DH.
        </li>
      )}
      <li>
        Marcel gives every hitter at least 200 PA, so each is credited with at least{' '}
        {leastReplacementRuns.toFixed(1)} replacement runs a season, for PA they may not get. Between them, the
        board's hitters are projected for more PA, and more Projected WAR (approx.), than a season holds.
      </li>
      <li>
        A hitter's fielding and baserunning aren't aged. Every projected season gets the same share of a full season
        of each, so an aging hitter's are likely overstated.
      </li>
      {beforeAbs.length > 0 && (
        <li>
          The framing factor comes from {listed(sinceAbs)} alone, so part of the fall in framing's spread may be{' '}
          {sinceAbs.length > 1 ? "those seasons'" : "that season's"} luck rather than ABS.
        </li>
      )}
      <li>Every projected season is weighed in {season}'s run environment: the league's offense isn't projected.</li>
    </>
  )
}

/** What the valuation can't capture: what a trade would cost, and what its rules simplify. The
 * club's targets owed past the valuation horizon are worked out from the snapshot and the club's
 * pool, so a refresh keeps them true. */
function ValuationLimits({ snapshot, pool }: { snapshot: Snapshot; pool: Pool }) {
  const targetCount = pool.targets.length
  const pastHorizon = pool.targets.flatMap((id) => {
    const hitter = snapshot.hitters.find((each) => each.mlbam_id === id)
    const through = hitter && lastSeasonOwed(hitter)
    return through !== undefined && through > LAST_SEASON_VALUED ? [{ name: hitter!.name, through }] : []
  })
  // The latest season first, and the targets owed through each in the pool's order.
  const groups = [...new Set(pastHorizon.map(({ through }) => through))]
    .sort((a, b) => b - a)
    .map((season) => {
      const names = pastHorizon.filter(({ through }) => through === season).map(({ name }) => name)
      return `${LIST.format(names)}, through ${season}`
    })
  const count = pastHorizon.length
  return (
    <>
      <li>
        Surplus value leaves out what a trade would cost. {WHAT_A_TRADE_COSTS} A ranking by surplus value puts first
        the hitters a trade costs the most for.
      </li>
      <li>
        Market value is linear in Projected WAR (approx.). A hitter projected for 6 wins is worth exactly two
        projected for 3, though a team has only so many lineup spots.
      </li>
      <li>
        Arbitration salaries are a share of market value. Real arbitration pays for counting stats and precedent, so
        a hitter whose Projected WAR (approx.) comes from fielding is likely estimated too high, and a slugger too
        low.
      </li>
      <li>
        A guaranteed contract counts its average annual value every season, so a back-loaded or front-loaded
        contract is valued as if it were level.
      </li>
      <li>
        The valuation horizon stops after six seasons, in {LAST_SEASON_VALUED}. Later seasons, and their salaries,
        aren't counted.{' '}
        {count === 0
          ? "None of the club's targets has a contract that runs past it."
          : `Of the club's ${targetCount} ${targetCount === 1 ? 'target' : 'targets'}, ${count} ${
              count === 1 ? 'has a contract that runs' : 'have contracts that run'
            } past it, options included: ${inGroups(groups)}.`}
      </li>
    </>
  )
}

/** Groups of items as a sentence lists them when the groups list items of their own: A; B; and C. */
function inGroups(groups: string[]): string {
  return groups.length > 1 ? `${groups.slice(0, -1).join('; ')}; and ${groups.at(-1)}` : groups.join('')
}

/** What the backtest can't show. */
function BacktestLimits({ backtest }: { backtest: Backtest }) {
  const last = backtest.season - 1
  return (
    <>
      <li>
        The backtest covers one season, {backtest.season}. One season's luck can move every method's error.
      </li>
      <li>
        {last} repeated counts every {last} season however few its PA, and short seasons are where repeating one
        does worst.
      </li>
    </>
  )
}

/** The first season of MLB's ABS challenge system, which left catchers less to frame. */
const ABS_CHALLENGE_FIRST_SEASON = 2026

/** The seasons fielding is weighted over for `season`'s projections, oldest first, split at the ABS challenge
 * system: catchers' framing in those before it counts for the framing factor. */
function framingSeasons(season: number): { beforeAbs: number[]; sinceAbs: number[] } {
  const weighted = MARCEL_WEIGHTS.map((_, back) => season - back).reverse()
  return {
    beforeAbs: weighted.filter((each) => each < ABS_CHALLENGE_FIRST_SEASON),
    sinceAbs: weighted.filter((each) => each >= ABS_CHALLENGE_FIRST_SEASON),
  }
}

/** A whole number with thousands separated: 10,935. */
function wholeNumber(value: number): string {
  return value.toLocaleString('en-US', { maximumFractionDigits: 0 })
}

/** A share as a whole percentage: 50%. */
function percent(share: number): string {
  return `${Math.round(share * 100)}%`
}

/** Items as a sentence lists them: 5, 4 and 3. */
function listed(items: readonly (number | string)[]): string {
  return items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : items.join('')
}

/** Runs with their sign, to one decimal: +2.5, -7.5. */
function signed(runs: number): string {
  return `${runs > 0 ? '+' : ''}${runs.toFixed(1)}`
}

/** Marcel as published's error against the board's Marcel's. They're compared as the page
 * shows them, so two that look the same are "the same", and the page never says ".0296 rather
 * than .0296". */
function AsPublishedComparison({ backtest }: { backtest: Backtest }) {
  const asPublishedError = wobaError(backtest.marcel_as_published)
  const boardError = wobaError(backtest.marcel)
  return asPublishedError === boardError ? (
    <>the same, {boardError}</>
  ) : (
    <>
      {asPublishedError} rather than {boardError}
    </>
  )
}

/** A difference in wOBA with its sign, to four decimals: +.0137, −.0038. */
function signedWoba(difference: number): string {
  const sign = difference > 0 ? '+' : difference < 0 ? '−' : ''
  return `${sign}${baseballDecimal(Math.abs(difference), 4)}`
}

/** An error in wOBA, to four decimals and written as wOBA is: .0296. */
function wobaError(error: number): string {
  return baseballDecimal(error, 4)
}
