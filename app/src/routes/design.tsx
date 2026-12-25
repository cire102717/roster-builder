import { createFileRoute, Link } from '@tanstack/react-router'
import { useState } from 'react'
import { BriefBody, briefTitle } from '../components/brief-page.tsx'
import { ButtonChoices } from '../components/button-choices.tsx'
import { GUIDE_POSITION_LINK, type NeedsGuideDisplayRow, NeedsGuideTable } from '../components/needs-guide.tsx'
import { BoardPercentileCell, PlayerCardPercentileBar } from '../components/percentile-bar.tsx'
import { Badge } from '../components/ui/badge.tsx'
import { PinButton } from '../components/pin-button.tsx'
import { PlayerCardLead, type PlayerCardLeadDisplay } from '../components/player-card-lead.tsx'
import { ContactAndSwing } from '../components/contact-and-swing.tsx'
import { Button } from '../components/ui/button.tsx'
import { UpsideBadge, UpsideFlagList } from '../components/upside-flags.tsx'
import {
  AA_MINIMUM,
  type ColorToken,
  colorPairs,
  colorTokens,
  DATA_PALETTE,
  PERCENTILE_SCALE,
} from '../design/tokens.ts'
import { LONGEST_BRIEF } from '../design/longest-brief.ts'
import { TYPE_SCALE, TYPEFACE } from '../design/type-scale.ts'
import { BOARD_PERCENTILE_METRICS } from '../percentiles.ts'
import type { StatcastSeason, UpsideFlag } from '../snapshot/snapshot.gen.ts'

export const Route = createFileRoute('/design')({
  head: () => ({ meta: [{ title: 'Design system · roster-builder' }] }),
  component: Design,
})

/** The board's two looks for a set of choices, each working, and the status line under them. */
function ChoiceSpecimens() {
  const [list, setList] = useState('targets')
  const [position, setPosition] = useState('3B')
  return (
    <div className="flex flex-col gap-3">
      <div className="border-x border-t px-2.5">
        <ButtonChoices
          legend="A list, as the board’s tabs set it"
          legendShown={false}
          name="design-list"
          look="tabs"
          choices={[
            { key: 'targets', label: 'Targets', count: 3 },
            { key: 'all', label: 'All hitters', count: 5 },
            { key: 'shortlist', label: 'Shortlist', count: 1 },
          ]}
          chosen={list}
          onChoose={setList}
        />
      </div>
      <ButtonChoices
        legend="A choice, as a joined group sets it"
        name="design-position"
        look="joined"
        choices={[
          { key: 'all', label: 'All', count: 3 },
          { key: '3B', label: '3B', count: 2 },
          { key: 'CF', label: 'CF', count: 1 },
        ]}
        chosen={position}
        onChoose={setPosition}
      />
      <p className="m-0 type-small text-muted-foreground">
        Showing 2 of 3 targets, filtered to: 3B, sorted by 2027 Projected WAR (approx.), highest first.
      </p>
    </div>
  )
}

/** The style guide: the tokens, type and components every page is built from, so new
 * views stay consistent. Everything on it is drawn from the same tokens the pages use. */
function Design() {
  const { club } = Route.useRouteContext()
  return (
    <main>
      <h1>Design system</h1>
      <p>
        The colors, type and components every page is built from. The colors of the {club.name}, from the club
        profile, frame each page; a separate palette, the same for every club, is used for data.
      </p>

      <section aria-labelledby="colors">
        <h2 id="colors">Colors</h2>
        <p>
          Every color is a token: a CSS variable with a role. Pages paint only with tokens, through Tailwind utilities
          such as <code>bg-club</code> and <code>text-muted-foreground</code>.
        </p>
        <TokenTable caption="Color tokens" tokens={colorTokens(club)} />
        <p>
          Every color in use meets WCAG AA against what it sits on, for any club: 4.5:1 for text, and 3:1 for what
          isn't text but has to be seen, such as a focus ring or a chart mark. A test checks each pair, for this club
          and a fake one.
        </p>
        <table>
          <caption>Contrast</caption>
          <thead>
            <tr>
              <th scope="col">Pair</th>
              <th scope="col">Sample</th>
              <th scope="col">Contrast</th>
              <th scope="col">AA needs</th>
            </tr>
          </thead>
          <tbody>
            {colorPairs(club).map(({ color, on, kind, ratio }) => (
              <tr key={`${color.name} on ${on.name}`}>
                <th scope="row">
                  {color.name} on {on.name}
                </th>
                <td className="text-left">
                  {kind === 'text' ? (
                    <span className="rounded-sm px-2 py-1" style={paint(color, on)}>
                      Aa
                    </span>
                  ) : (
                    <span className="inline-block rounded-sm p-1 align-middle" style={paint(color, on)}>
                      <Swatch token={color} />
                    </span>
                  )}
                </td>
                <td>{roundedDown(ratio)}:1</td>
                <td>{AA_MINIMUM[kind]}:1</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section aria-labelledby="type">
        <h2 id="type">Type scale</h2>
        <p>
          One self-hosted typeface, {TYPEFACE.name} ({TYPEFACE.license}, shipped beside its files in{' '}
          <code>public/fonts/</code>), at weights 400, 600 and 800 across seven sizes and an eighth for the board
          printed. The reader's system font stays as the fallback while the font loads, so text is never hidden. Each
          role has a utility, and the page's elements take theirs from it. Numbers in columns and large figures use
          tabular numerals, on screen and printed.
        </p>
        <ul aria-labelledby="type" className="list-none pl-0">
          {TYPE_SCALE.map(({ role, utility }) => (
            <li key={utility}>
              <span className={utility}>{role}</span> · <code>{utility}</code>
            </li>
          ))}
        </ul>
        <h3>Weights</h3>
        <table>
          <caption>Weights</caption>
          <thead>
            <tr>
              <th scope="col">Weight</th>
              <th scope="col">Name</th>
              <th scope="col">Sample</th>
            </tr>
          </thead>
          <tbody>
            {TYPEFACE.weights.map(({ weight, name, utility }) => (
              <tr key={weight}>
                <th scope="row">{weight}</th>
                <td className="text-left">{name}</td>
                <td className={`text-left ${utility}`}>Aa 0123456789</td>
              </tr>
            ))}
          </tbody>
        </table>
        <h3>Tabular figures</h3>
        <p>
          Narrow and wide digits take the same width in every table — the board, the player card's tables and the
          comparison — so columns line up vertically.
        </p>
        <table>
          <caption>Tabular figures</caption>
          <thead>
            <tr>
              <th scope="col">Column</th>
              <th scope="col">PA</th>
              <th scope="col">wOBA</th>
              <th scope="col">Surplus value</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Narrow digits</th>
              <td>111</td>
              <td>.311</td>
              <td>$11.1M</td>
            </tr>
            <tr>
              <th scope="row">Wide digits</th>
              <td>888</td>
              <td>.388</td>
              <td>$88.8M</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section aria-labelledby="components">
        <h2 id="components">Components</h2>
        <p>
          Built on <a href="https://ui.shadcn.com/">shadcn/ui</a>, whose components live in the repo as source and
          paint only with the tokens above.
        </p>
        <h3>Buttons</h3>
        <div className="flex flex-wrap gap-3">
          <Button type="button">Primary</Button>
          <Button type="button" variant="outline">
            Outline
          </Button>
          <Button type="button" variant="ghost">
            Ghost
          </Button>
          <Button type="button" variant="link">
            Link
          </Button>
        </div>
        <h3>Choices</h3>
        <p>
          A set of choices, one of them chosen, is a group of radio buttons drawn as buttons: one Tab stop, and the
          arrow keys move through it. Each choice can say how many it would list. The board&rsquo;s list is a row of
          tabs on its title bar, the chosen one underlined in the club&rsquo;s primary color. Its other choices, such as
          a position, are a joined group, the chosen one filled. The status line under the filters says what the
          board shows.
        </p>
        <ChoiceSpecimens />
        <h3>Pins</h3>
        <p>
          A pin is a toggle that pins a hitter to the shortlist, named for them. It shows a pushpin, filled when
          they're pinned. The player card's says "Pin" beside it, and is filled with the text color when pressed. The
          board's is the pushpin alone, no bigger than a line of its text.
        </p>
        <div className="flex flex-wrap gap-3">
          <PinButton hitterName="A hitter" pinned={false} onClick={() => {}} />
          <PinButton hitterName="A pinned hitter" pinned onClick={() => {}} />
        </div>
        <h3>Badges</h3>
        <p>
          A caution badge marks what the reader should weigh with care, such as a projection's low reliability:{' '}
          <Badge>Low</Badge>
        </p>
        <p>
          A neutral badge marks a plain fact about a figure, such as a salary a report gives:{' '}
          <Badge variant="neutral">Sourced</Badge>, or a target with a cited current-offseason trade report stacked
          under their team on the board, keeping WCAG AA contrast on both normal and highlighted rows.
        </p>
        <table>
          <caption>In trade talks badge on board rows</caption>
          <thead>
            <tr>
              <th scope="col">Row</th>
              <th scope="col">Team</th>
            </tr>
          </thead>
          <tbody>
            <tr className="bg-background">
              <th scope="row">Normal row</th>
              <td>
                EXA{' '}
                <span className="mt-0.5 block">
                  <Badge variant="neutral">In trade talks</Badge>
                </span>
              </td>
            </tr>
            <tr className="bg-primary text-primary-foreground">
              <th scope="row">Highlighted row</th>
              <td>
                EXA{' '}
                <span className="mt-0.5 block">
                  <Badge variant="neutral">In trade talks</Badge>
                </span>
              </td>
            </tr>
          </tbody>
        </table>
        <p>
          The Upside badge is a neutral badge beside a flagged hitter's name on the board, and beside their flags on the
          comparison. A screen reader hears "Upside flag":
        </p>
        <table>
          <caption>Upside badge on board rows</caption>
          <thead>
            <tr>
              <th scope="col">Hitter</th>
              <th scope="col">Row</th>
            </tr>
          </thead>
          <tbody>
            {[
              { row: 'Normal', className: 'bg-background' },
              { row: 'Highlighted', className: 'bg-primary text-primary-foreground' },
            ].map(({ row, className }) => (
              <tr key={row} className={className}>
                <th scope="row">
                  A flagged hitter{' '}
                  <UpsideBadge flags={[DESIGN_FLAGS[0]!]} />
                </th>
                <td>{row}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <h3>Tables</h3>
        <table>
          <caption>A table, as the board sets one</caption>
          <thead>
            <tr>
              <th scope="col">Hitter</th>
              <th scope="col" className="px-0.5">
                <span className="sr-only">Shortlist</span>
              </th>
              <th scope="col">PA</th>
              <th scope="col">wOBA</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">A hitter</th>
              <td className="px-0.5">
                <PinButton hitterName="A hitter" pinned={false} onClick={() => {}} compact />
              </td>
              <td>600</td>
              <td>.340</td>
            </tr>
            <tr>
              <th scope="row">A pinned hitter</th>
              <td className="px-0.5">
                <PinButton hitterName="A pinned hitter" pinned onClick={() => {}} compact />
              </td>
              <td>550</td>
              <td>.355</td>
            </tr>
          </tbody>
        </table>
        <h3>Links</h3>
        <p>
          <Link to="/methodology">A link to the methodology page</Link>
        </p>
        <h3>Figures</h3>
        <p>
          Prominent numbers pair a figure label (<code>type-label</code>), a large figure (<code>type-figure</code>)
          linking to its full entry, and a source line (<code>type-small</code> in secondary text).
        </p>
        <dl>
          <div>
            <dt id="design-figure-label" className="type-label text-muted-foreground">
              Payroll room for 2027
            </dt>
            <dd className="mt-1">
              <a
                href="#components"
                aria-describedby="design-figure-label"
                className="type-figure underline-offset-4 print:text-foreground print:no-underline"
              >
                $42.5M
              </a>{' '}
              <p className="mt-1 mb-0 type-small text-muted-foreground">
                Sources: Example Gazette, November 20, 2026; Example Sports, November 28, 2026.
              </p>
            </dd>
          </div>
        </dl>
        <h3>Needs guide</h3>
        <p>
          Opens the board with one row per positional need, widest gap first: the position as a link, the club's best,
          the regulars' median, how far short, how many targets fit payroll room, and the free agents and up to three
          targets with cited current-offseason trade reports (with their contract facts, source cues, and an overflow
          count when more than three have trade reports), or "None reported" when a need has neither. A 2px ink rule
          separates the header row; on narrow screens the table scrolls sideways within its box with the position column
          held in place.
        </p>
        <NeedsGuideTable
          caption="Needs guide rows, as the board sets them"
          rows={DESIGN_GUIDE_ROWS}
          payrollRoomText="$42.5M"
          positionLink={(position) => (
            <a href="#components" className={GUIDE_POSITION_LINK}>
              {position}
            </a>
          )}
        />
        <h3>Percentile cells</h3>
        <p>
          Each cell in the board's percentile group pairs a compact 40px track (hidden from assistive technology and
          hidden in print) with the percentile number. On the highlighted row for the hitter on the player card, the
          bar sits inside a white track so every step keeps at least 3:1 against what it sits on.
        </p>
        <table>
          <caption>Percentile cells, as the board sets them</caption>
          <thead>
            <tr>
              <th scope="col">Step</th>
              <th scope="col">Cell</th>
            </tr>
          </thead>
          <tbody>
            {DESIGN_PERCENTILE_CELLS.map(({ label, percentile, highlighted }) => (
              <tr key={label} className={highlighted ? 'bg-primary text-primary-foreground' : undefined}>
                <th scope="row">{label}</th>
                <td>
                  <BoardPercentileCell
                    result={{ metric: BOARD_PERCENTILE_METRICS[0]!.metric, kind: 'ranked', value: 0, percentile }}
                    highlighted={highlighted}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <h3>Player card lead</h3>
        <p>
          Opens the player card under the hitter's name, team, age and Pin with their contract line, a ledger of market
          value minus salary in 2027 dollars (or a free agent's break-even salary, or "No contract on file"), and a
          2027 block with salary, payroll fit, Projected WAR (approx.) with percentile among regulars, and reliability.
          Holds no links so citations stay with the contract.
        </p>
        <div className="grid max-w-4xl grid-cols-1 gap-4 sm:grid-cols-2">
          {DESIGN_CARD_LEADS.map(({ label, lead }) => (
            <div key={label} className="rounded-lg border p-4">
              <p className="mt-0 mb-2 type-label text-muted-foreground">{label}</p>
              <PlayerCardLead lead={lead} />
            </div>
          ))}
        </div>
        <h3>Upside flags and Statcast facts</h3>
        <p>
          On the player card, each upside flag is listed under the lead with the facts that set it off and their
          thresholds. A regular's Statcast season is a compact list after their percentiles, where a metric Savant
          left blank reads "Not measured".
        </p>
        <div className="max-w-sm rounded-lg border p-4">
          <UpsideFlagList flags={DESIGN_FLAGS} season={2026} />
          <ContactAndSwing statcast={DESIGN_STATCAST} />
        </div>
        <h3>Large percentile bars</h3>
        <p>
          The player card reuses the board's percentile bar at its large size (a 148px track, keeping its colors when
          printed) beside the tabular percentile number in the text color, while assistive technology reads the
          percentile as an ordinal.
        </p>
        <table>
          <caption>Large percentile bars, as the player card sets them</caption>
          <thead>
            <tr>
              <th scope="col">Step</th>
              <th scope="col">Bar</th>
            </tr>
          </thead>
          <tbody>
            {DESIGN_LARGE_PERCENTILE_BARS.map(({ label, percentile }) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                <td>
                  <PlayerCardPercentileBar percentile={percentile} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section aria-labelledby="brief">
        <h2 id="brief">Brief</h2>
        <p>
          A target's Acquisition &amp; Development Brief, with made-up claims and facts. Each number after a claim is a
          citation chip: it opens the fact the claim rests on, by pointer or keyboard. Printed, chips become
          superscripts that lead to a Facts &amp; sources list, and the page fits on one sheet. This one is as long as a
          Brief can be, so the smoke tests print it to check that.
        </p>
        <article aria-label="Longest Brief" className="rounded-lg border p-4 print:border-0 print:p-0">
          <h3 className="mt-0 print:my-0 print:text-lg">{briefTitle('Sample Hitter')}</h3>
          <BriefBody
            brief={LONGEST_BRIEF}
            run={{ generated_at: '2026-12-20T12:00:00Z', snapshot_built_at: '2026-12-10T12:00:00Z' }}
            club={club}
            who="3B · Free agent · age 28 in 2027"
            snapshotBuiltAt="2026-12-19T12:00:00Z"
            Heading="h4"
          />
        </article>
      </section>

      <section aria-labelledby="data">
        <h2 id="data">Data palette</h2>
        <p>
          Charts use their own colors, never the club's, so a series can't be mistaken for part of the frame. They're
          four of the eight colors in{' '}
          <a href="https://jfly.uni-koeln.de/color/">Okabe and Ito's palette for color-blind readers</a>: the four that
          stand out at least 3:1 on a white page, leaving out black, which text uses. That's one for each hitter in a
          comparison. A test checks that every pair still looks distinct with protanopia, deuteranopia and tritanopia.
          Color is never the only cue: each series is also labeled.
        </p>
        <TokenTable caption="Data palette" tokens={DATA_PALETTE} />
      </section>

      <section aria-labelledby="percentile-scale">
        <h2 id="percentile-scale">Percentile scale</h2>
        <p>
          Both the board's compact percentile bars and the player card's large percentile bars are drawn in nine steps,
          each an equal band of 0 to 100: from data-1's blue for the lowest, through a grey in the middle, to data-2's
          vermillion for the highest. The steps between are evenly spaced in CIELAB, on each side of the grey. Like the
          data palette, the scale is the same for every club. Each step stands out at least 3:1 on the page, and a test
          checks that the bottom, middle and top still look distinct with protanopia, deuteranopia and tritanopia.
          Color is never the only cue: every bar is paired with its percentile printed beside it in the text color.
        </p>
        <TokenTable caption="Percentile scale" tokens={PERCENTILE_SCALE} />
      </section>
    </main>
  )
}

/** Sample rows for the /design page's needs guide specimen: one covering a free agent, all three
 * contract facts with trade-report source cues, and an overflow count; and one with no free agents
 * or trade reports ("None reported"), without naming any real player or committed club. */
const DESIGN_GUIDE_ROWS: NeedsGuideDisplayRow[] = [
  {
    position: '3B',
    clubBest: 0,
    regularsMedian: 1.9,
    shortBy: '1.9',
    targetCount: 30,
    fitCount: 28,
    freeAgents: [
      {
        id: 'sample-fa',
        name: 'A free agent',
        breakEven: { dollars: 25_530_000 },
        fitsPayrollRoom: true,
      },
    ],
    tradeTalks: [
      {
        id: 'sample-1',
        name: 'A hitter',
        surplusValue: 144_790_000,
        contractFact: { kind: 'guaranteed contract', lastGuaranteedSeason: 2033 },
        sourceCue: 'Example Gazette, 2026',
      },
      {
        id: 'sample-2',
        name: 'A second hitter',
        surplusValue: 118_930_000,
        contractFact: { kind: 'team control', lastSeason: 2030, estimated: false },
        sourceCue: 'Example Sports, 2026',
      },
      {
        id: 'sample-3',
        name: 'A third hitter',
        surplusValue: 97_710_000,
        contractFact: { kind: 'team control', lastSeason: 2031, estimated: true },
        sourceCue: 'Example Tribune, 2026',
      },
    ],
    moreInTradeTalks: 1,
  },
  {
    position: 'CF',
    clubBest: 1.1,
    regularsMedian: 1.5,
    shortBy: '0.4',
    targetCount: 12,
    fitCount: 10,
    freeAgents: [],
    tradeTalks: [],
    moreInTradeTalks: 0,
  },
]

/** Sample percentile cells across the scale for /design, plus the highlighted row's white track. */
const DESIGN_PERCENTILE_CELLS = [
  { label: 'Step 1 (low)', percentile: 5, highlighted: false },
  { label: 'Step 3', percentile: 33, highlighted: false },
  { label: 'Step 5 (middle)', percentile: 50, highlighted: false },
  { label: 'Step 7', percentile: 75, highlighted: false },
  { label: 'Step 9 (high)', percentile: 95, highlighted: false },
  { label: 'Highlighted row', percentile: 5, highlighted: true },
]

/** A made-up hitter's upside flags and Statcast season, with the swing metrics left blank. */
const DESIGN_FLAGS: UpsideFlag[] = [
  { rule: 'xwoba_ahead_of_woba', triggers: [{ metric: 'xwoba_lead', value: 0.034, threshold: 0.03 }] },
  {
    rule: 'hard_contact_on_the_ground',
    triggers: [
      { metric: 'hard_hit_pct', value: 47.2, threshold: 45 },
      { metric: 'gb_pct', value: 50.1, threshold: 48 },
    ],
  },
]

const DESIGN_STATCAST: StatcastSeason = {
  season: 2026, savant_woba: 0.31, savant_xwoba: 0.344, expected_avg: 0.262, expected_slg: 0.451, exit_velocity: 90.8,
  launch_angle: 7.4, sweet_spot_pct: 31.5, barrel_pct: 9.8, hard_hit_pct: 47.2, gb_pct: 50.1, fb_pct: 21.4,
  pull_pct: 38.6, k_pct: 21.3, bb_pct: 8.7, whiff_pct: 24.9, chase_pct: 28.1, bat_speed: null, squared_up_pct: null,
}

/** Sample player card leads covering every contract kind and state for /design, without naming
 * any real player or club. */
const DESIGN_CARD_LEADS: Array<{ label: string; lead: PlayerCardLeadDisplay }> = [
  {
    label: 'Surplus value, estimated salary',
    lead: {
      contractFact: { kind: 'team control', lastSeason: 2028, estimated: false },
      ledger: {
        kind: 'surplus value',
        horizon: '2027–28',
        marketValue: 113_420_000,
        salary: 79_510_000,
        salaryBasis: 'estimated',
        estimatedRule: 'arbitration years 2 and 3 at 60% and 80% of market value',
        surplusValue: 33_910_000,
        rounded: false,
        salary2027: { cost: { dollars: 33_690_000, basis: 'estimated' } },
        fitsPayrollRoom: false,
      },
      payrollRoomText: '$42.5M',
      projectedWar: { war: 5.0, percentile: 99 },
      reliability: 0.81,
    },
  },
  {
    label: 'Surplus value, sourced salary',
    lead: {
      contractFact: { kind: 'guaranteed contract', lastGuaranteedSeason: 2028 },
      inTradeTalks: true,
      ledger: {
        kind: 'surplus value',
        horizon: '2027–28',
        marketValue: 57_450_000,
        salary: 39_050_000,
        salaryBasis: 'sourced',
        surplusValue: 18_400_000,
        rounded: false,
        salary2027: { cost: { dollars: 20_000_000, basis: 'sourced' } },
        fitsPayrollRoom: true,
      },
      payrollRoomText: '$42.5M',
      projectedWar: { war: 3.1, percentile: 88 },
      reliability: 0.86,
    },
  },
  {
    label: 'Surplus value, with rounding note',
    lead: {
      contractFact: { kind: 'guaranteed contract', lastGuaranteedSeason: 2030 },
      ledger: {
        kind: 'surplus value',
        horizon: '2027–30',
        marketValue: 211_120_000,
        salary: 181_840_000,
        salaryBasis: 'sourced',
        surplusValue: 29_290_000,
        rounded: true,
        salary2027: { cost: { dollars: 40_000_000, basis: 'sourced' } },
        fitsPayrollRoom: true,
      },
      payrollRoomText: '$42.5M',
      projectedWar: { war: 4.7, percentile: 98 },
      reliability: 0.91,
    },
  },
  {
    label: 'Free agent',
    lead: {
      ledger: {
        kind: 'break-even salary',
        contractLength: 3,
        horizon: '2027–29',
        marketValue: 73_000_000,
        breakEven: { dollars: 25_530_000 },
        salary2027: { cost: { dollars: 25_530_000, basis: 'break-even' } },
        fitsPayrollRoom: true,
      },
      payrollRoomText: '$42.5M',
      projectedWar: { war: 2.3, percentile: 72 },
      reliability: 0.78,
    },
  },
  {
    label: 'Free agent, below minimum salary',
    lead: {
      ledger: {
        kind: 'break-even salary',
        contractLength: 3,
        horizon: '2027–29',
        marketValue: 900_000,
        breakEven: 'below the minimum salary',
        salary2027: { cost: { dollars: 780_000, basis: 'break-even' } },
        fitsPayrollRoom: true,
      },
      payrollRoomText: '$42.5M',
      projectedWar: { war: 0.0, percentile: 12 },
      reliability: 0.45,
    },
  },
  {
    label: 'No contract on file',
    lead: {
      ledger: { kind: 'no contract' },
      payrollRoomText: '$42.5M',
      projectedWar: { war: 1.4, percentile: 50 },
      reliability: 0.27,
    },
  },
  {
    label: "Doesn't play 2027",
    lead: {
      contractFact: { kind: 'guaranteed contract', lastGuaranteedSeason: undefined },
      ledger: {
        kind: 'surplus value',
        horizon: '2027',
        marketValue: 0,
        salary: 3_000_000,
        salaryBasis: 'sourced',
        surplusValue: -3_000_000,
        rounded: false,
        salary2027: { leaves: { kind: 'club', price: 20_000_000, buyout: 3_000_000, exercised: false } },
        fitsPayrollRoom: undefined,
      },
      payrollRoomText: '$42.5M',
      projectedWar: { war: 1.0, percentile: 38 },
      reliability: 0.74,
    },
  },
]

/** Sample large percentile bars across the scale for /design, as the player card sets them. */
const DESIGN_LARGE_PERCENTILE_BARS = [
  { label: 'Step 1 (low)', percentile: 5 },
  { label: 'Step 3', percentile: 33 },
  { label: 'Step 5 (middle)', percentile: 50 },
  { label: 'Step 7', percentile: 75 },
  { label: 'Step 9 (high)', percentile: 95 },
]

/** Each token's name, with a swatch of its color, its value and its use. */
function TokenTable({ caption, tokens }: { caption: string; tokens: readonly ColorToken[] }) {
  return (
    <table>
      <caption>{caption}</caption>
      <thead>
        <tr>
          <th scope="col">Token</th>
          <th scope="col">Value</th>
          <th scope="col">Use</th>
        </tr>
      </thead>
      <tbody>
        {tokens.map((token) => (
          <tr key={token.name}>
            <th scope="row">
              <Swatch token={token} />
              <code>--{token.name}</code>
            </th>
            <td className="text-left">
              <code>{token.value}</code>
            </td>
            <td className="text-left">{token.use}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** Text in one token's color on another's. */
function paint(color: ColorToken, on: ColorToken) {
  return { color: `var(--${color.name})`, backgroundColor: `var(--${on.name})` }
}

/** A contrast ratio to two decimals, rounded down, so it's never shown as passing when it
 * doesn't. */
function roundedDown(ratio: number): string {
  return (Math.floor(ratio * 100) / 100).toFixed(2)
}

/** A square of the token's color, as the page has it. It's decorative: the token's name
 * and value say what it is. */
function Swatch({ token }: { token: ColorToken }) {
  return (
    <span
      aria-hidden="true"
      className="mr-2 inline-block size-4 rounded-sm border border-input align-middle"
      style={{ backgroundColor: `var(--${token.name})` }}
    />
  )
}
