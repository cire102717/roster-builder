# App

The TanStack Start app that serves the board from the committed snapshot (ADR-0005).

## Running it locally

You need the Node version in `.node-version` and pnpm. If you don't have pnpm, install it with `npm install -g pnpm`; it switches itself to the version pinned in `package.json`. Then, from this directory:

```
pnpm install
CLUB=WSH pnpm dev
```

`CLUB` chooses the club the board is prepared for, by its abbreviation (see [The club](#the-club)). The board is at http://localhost:3000.

## Dependencies

Dependencies are pinned to exact versions, and `pnpm add` pins new ones the same way. `pnpm-workspace.yaml` holds the supply-chain settings:

- **`minimumReleaseAge`:** pnpm won't install a release less than three days old, including a transitive one. If an install fails with `ERR_PNPM_NO_MATURE_MATCHING_VERSION`, that's why. Wait, or choose an older version. Add a version to `minimumReleaseAgeExclude` only if it's already been vetted, and remove it once it's three days old.
- **`strictDepBuilds`:** the install fails if a dependency wants to run a build script. To allow one, run `pnpm approve-builds` and commit the result.

## Generated types

`src/snapshot/snapshot.gen.ts` holds the snapshot's TypeScript types, `src/club.gen.ts` the club profile's, `src/pool.gen.ts` the pool's, `src/briefs.gen.ts` the Briefs', and `src/plans.gen.ts` the Acquisition Plans'. They're generated from `data/snapshot.schema.json`, `data/club.schema.json`, `data/pool.schema.json`, `data/briefs.schema.json` and `data/plans.schema.json`, which the pipeline generates from its Pydantic models, so the two halves can't drift. Don't edit the types by hand. When the pipeline changes a schema, regenerate them:

```
pnpm gen:types
```

## The club

One deployment serves one club (ADR-0010). Each club has a folder in `data/clubs/`, named by its abbreviation, holding its club profile, `club.json`, and its pool, `pool.json`. The profile is the only place the club is defined, and the pipeline's `ClubProfile` model defines its shape, one schema for every club. It holds the club's name, its abbreviation, three colors and its situation. The pool holds the club's positional needs, each with its best there and the regulars' median, and its targets' MLBAM IDs. The pipeline works it out from the snapshot ([`pipeline/README.md`](../pipeline/README.md#rules)), and the board's positional-need filter and the pool it starts from, the needs guide beside the club's situation, and the methodology page's needs and count of targets read it.

`CLUB` chooses the club, by its abbreviation, for `pnpm build` and `pnpm dev` alike. There's no default: without `CLUB`, with a club that has no folder, or with a profile whose abbreviation isn't its folder's name, both stop and name the clubs there are. `scripts/club-choice.ts` makes the choice, and `vite.config.ts` calls it. The app reads the club from one module, `virtual:club`, which a Vite plugin in the same file makes from the chosen folder's profile and pool and no other club's (`src/virtual-club.d.ts` declares their types). `src/club.ts` exports them as `deploymentClub` and `deploymentPool`, and the router takes them with the snapshot. In tests, `virtual:club` is the fake club and an empty pool (`tests/virtual-club.ts`, set in `vitest.config.ts`), so a test can only render a real club by passing it in. Route tests pass a fake pool along with the fake club. The smoke tests find the club a deployment is for through the same choice.

`SHOW_BRIEFS=1` builds the site with the club's Briefs, `briefs.json` in its folder (ADR-0007). It's off by default: `virtual:club` then gives `briefs` as null, so the build holds none, no link to one appears, and `/brief/$playerId` says Briefs are unavailable. With it on, the build stops if the club has no `briefs.json`, or has another club's, and any value but `1`, `0` or nothing stops it too. Switch it on for a club's Vercel project, for Production and Preview, once the club's first reviewed Briefs are merged: from then on the smoke tests fail without it. To see the page before then, copy `data/fixtures/sample-briefs.json` to `data/clubs/WSH/briefs.json`, run `SHOW_BRIEFS=1 CLUB=WSH pnpm dev`, open `/brief/606466`, and delete the copy afterwards.

`SHOW_CONNECTOR=1` builds the site with [the connector](#the-connector). It's off by default, and any value but `1`, `0` or nothing stops the build.

`SHOW_PLANS=1` builds the site with the club's Acquisition Plans, `plans.json` in its folder (ADR-0014). It's off by default: `virtual:club` then gives `plans` as null (`deploymentPlans`), so the build holds none. With it on, the build stops if the club has no `plans.json`, or has another club's, and any value but `1`, `0` or nothing stops it too.

- `abbreviation`: the club's abbreviation as Baseball Savant writes it, such as `LAD`. A hitter whose team on the board is the club's is marked "(ours)": a target's team as of the lockout, from their contract row, or anyone else's 2026 team. The pipeline reads it too, to tell the club's own hitters when it works out the club's positional needs and the pool.

The situation, which the board shows beside the needs guide:

- `payroll_room`: what the club can add to a season's payroll (`season`, `dollars`), with the public reports it's read from (`sources`, at least one) and how it's read from them (`reason`). It's what comes off the club's 2026 payroll, less the major-league contracts it agreed to before the lockout with players who weren't on its 2026 Opening Day payroll, at their guarantees, and adjusted for each raise or cut to a returning player's salary that one report gives both seasons of. The reason spells out the sum. It's the default for the payroll-room assumption. The methodology page gives the reason and lists every source, and the board links to it.
- `competitive_window`: the seasons the club expects to contend, as we read its public statements, with the reason and the reports it rests on (`sources`). It's a judgment, so the board labels it "our reading" rather than the club's own, and links to the reason and its sources on the methodology page. It can't be changed on the board.

The colors:

- `primary`: the frame's background, behind the header and footer, and the board's row for the hitter on the player card.
- `on_primary`: text and focus rings on the frame and on that row.
- `accent`: the stripe under the header and the one beside the changed assumptions, and focus rings on the page.

Each color is `#RRGGBB`. The club is named in text only, never with a logo. `pnpm test` checks that every color in use meets WCAG AA with each committed club's colors.

The assumptions, the adjustable inputs that surplus value and break-even salary are worked out from (ADR-0006, ADR-0008), are defined with their defaults in `src/assumptions.ts` and nowhere else. The valuation (`src/valuation.ts`) reads them as numbers, in dollars, percents and years, and `src/hitter-valuation.ts` gives it a snapshot hitter's contract and projection, and works out the last season a hitter's contract owes them. Each assumption also has its link parameter (`perWar`, `payroll`), its unit, and the range it accepts, which is wide enough for any scenario and narrow enough to catch a slip such as an extra zero. The AGM changes them on the board's assumptions panel (`src/components/assumptions-panel.tsx`), and every route reads them from its link with the shortlist (`readSharedLink` in `src/shared-link.ts`), so the board, the player card and the comparison value hitters at the same assumptions. A value outside an assumption's range falls back to the default, with the page's notice. `assumptionsInUse` gives the values in use, with those that differ from the default, which both pages list with a reset (`src/components/changed-assumptions.tsx`). A link leaves out any at its default. The methodology page's worked example stays at the defaults, `DEFAULT_VALUATION`. Payroll room's default comes from the club profile. Each default is the expired CBA's figure, a cited public estimate, or labeled a judgment, and the methodology page lists them all with their sources and reasons. Payroll room's is a judgment from the reports the profile cites, because the profile reads the figure in a way they don't state.

The router takes the club alongside the snapshot (`createAppRouter` in `src/router.tsx`). Route tests run against a fake club (`tests/fake-club.ts`) unless they name another, so a page that names the real club or wears its colors without reading the profile fails. The tests that switch between clubs, or compare them, render every committed club too.

## Design system

- **Tokens.** Every color is a token in `src/design/tokens.ts`: the neutrals, the club's colors and the roles they play, the data palette and the percentile scale. The root route writes them into the page's head as CSS variables. `src/styles.css` maps each one to Tailwind utilities, such as `bg-club` and `text-muted-foreground`, and removes Tailwind's own palette. A new token goes in both places; a test fails if `styles.css` is missing one. No color is written anywhere else; `tests/club.test.tsx` fails if one is.
- **Contrast.** `colorPairs` lists each color in use with the surface it sits on. Text needs 4.5:1 and what isn't text, such as a focus ring or a chart mark, 3:1. A new color, or a new place a color is used, needs a pair. A test fails if the source paints text or a surface with a token that has no pair, though it can't tell which surface the text sits on: axe checks that on the pages in `ACCESSIBLE_PAGES`. The same goes for a chart's marks and labels, painted with SVG's fill and stroke, whether by a utility such as `fill-muted-foreground` or by a style such as `stroke: 'var(--data-1)'`. The page, which fills an open point, and the border, whose rules are decorative, are exempt. On the board's highlighted row (`primary`), the neutral `In trade talks` badge sits on a `muted` pill (`muted` on `primary` ≥ 3:1) with `foreground` text (`foreground` on `muted` ≥ 4.5:1), and prints outlined in `foreground` on `background`.
- **The data palette** is four of Okabe and Ito's colors for color-blind readers, the same for every club. A chart draws its data in it and no other color, and labels every series, so color is never the only cue. What frames the data takes the neutral tokens: rules in `border`, axis labels in `muted-foreground`, and an open point filled with the page.
- **The percentile scale** is nine steps from `data-1`'s blue through a grey to `data-2`'s vermillion, each an equal band of 0 to 100, also the same for every club. `percentileStep` picks a percentile's step, and both the board's percentile cells and the player card's bars paint with its CSS variable. A step chosen as the page runs can't be read from the source, so the test that reads where the source paints can't see the bars. Instead, `colorPairs` pairs every step against `background` (the page and the highlighted row's white bar track) and `muted` (a normal board row's bar track), and pairs `background` against `primary` for the highlighted row's track; the percentile tests fail if a bar is painted in anything but a step. On the board, `PercentileBar` (`src/components/percentile-bar.tsx`) draws a 40px track filled to the percentile beside the number (hidden from assistive technology and hidden when printed, so printouts show numbers only). On the player card, `PlayerCardPercentileBar` reuses `PercentileBar` at its large size (`w-37`, a 148px track, or 96px on a phone, below the `sm` breakpoint, so the card's percentile table fits its width; keeping its colors when printed) beside the tabular percentile number in the text color, so color is never the only cue and the number is never colored text; assistive technology reads the percentile as an ordinal.
- **The Brief** (`src/components/brief-page.tsx`) is on `/design` as the longest one the schema allows (`src/design/longest-brief.ts`). Each citation is a `CitationChip`, a button that opens its fact in the browser's own popover. Printed, chips become superscripts that lead to a **Facts & sources** list, and the page is upright and fits one sheet. `smoke/brief.spec.ts` prints the longest Brief on Letter and A4 to check that.
- **Player card lead.** Opens the player card (`PlayerCard` in `src/components/player-card.tsx` and `PlayerCardLead` in `src/components/player-card-lead.tsx`) with the hitter's name beside Pin, their position, team (as the board shows it, including `Free agent` and `(ours)`) and age in 2027, a flagged hitter's Upside flags, their contract line (using the needs guide's `ContractFactText` plus `In trade talks` when cited), and a ledger showing market value minus salary in 2027 dollars equal to surplus value (`type-figure`) under a heavy `foreground` rule — with the estimated-salary rule line (`estimatedSalaryRule`) and a rounding note when the rounded figures don't add up exactly — or a free agent's break-even salary over the assumed contract length, or "No contract on file". Directly under the ledger sits a `2027` block with 2027 salary and payroll fit against the active payroll room, 2027 Projected WAR (approx.) with percentile among regulars, and reliability. It holds no links so citations stay with the contract. Below the lead come **Profile** (the large percentile bars without the duplicated Projected WAR row), **Value by season** (`ValueBySeason` in `src/components/value-by-season.tsx`, merging the surplus breakdown and Projected WAR by season into one `ScrollTable`, with "Sourced" said once on the Salary heading, a second line only where a season has a rule, an option or its own dollars to give, and "Not valued" for seasons outside the horizon), **Contract**, and **History** (the wOBA trend chart, without reliability in its caption here or on the comparison, followed by the seasons table).
- **Upside flags and Statcast facts.** `UpsideBadge` (`src/components/upside-flags.tsx`) is a neutral `Badge` that reads "Upside", and "Upside flag" to a screen reader. On the board it sits beside the hitter's name, compact so the column that stays on screen is little wider and the row no taller, and it prints outlined like every badge. `UpsideFlagList` gives each flag's name, the facts that set it off and their thresholds: under the name at the top of the player card, and beside the badge in the comparison's Upside flags row, which reads "None" for a hitter without one. `ContactAndSwing` (`src/components/contact-and-swing.tsx`) is a regular's Statcast season on the player card, where a metric Savant left blank reads "Not measured", never zero. The words for the flags are in `src/upside-flags.ts`, and every threshold comes from the snapshot.
- **Type.** Public Sans (SIL Open Font License 1.1), USWDS's fork of Libre Franklin that adds OpenType tabular figures (`tnum`), at weights 400, 600 and 800 for every role in the scale. Its WOFF2 files come from [`uswds/public-sans` v2.001](https://github.com/uswds/public-sans/releases/tag/v2.001) and live in `public/fonts/` beside `OFL.txt`, so every page loads them from its own origin with `font-display: swap` and the system font as fallback. Eight roles, each a utility in `styles.css` (`type-figure`, `type-title` to `type-label`, and `type-print-table` for the board and a Brief's facts printed), listed in `src/design/type-scale.ts` with `TYPEFACE`. Prominent figures, such as payroll room and the competitive window, pair a figure label (`type-label` in `muted-foreground`), a large ExtraBold tabular number (`type-figure`), and a Sources link (`type-small`) to its reasons and reports on the methodology page. Every table — the board, the player card's tables and the comparison, on screen and printed — sets `font-variant-numeric: tabular-nums` so numbers line up in columns, and the trend chart's wOBA axis does the same.
- **Needs guide.** Opens the board beside payroll room and the competitive window (stacked above them on narrow screens) as a table with a caption, a 2px ink rule under its header row, and each positional need's position as a row header linking to the board at that position sorted by surplus value. Ordered widest gap first with ties in scorebook position order, each row shows the club's best, the regulars' median, how far short, how many targets in the club's pool fit payroll room (or "None of the N fit $X" when none fit), and a `Free agents & in trade talks` column listing every free agent at the need highest break-even salary first (noting when one exceeds payroll room) and up to three targets with cited current-offseason trade reports ranked by surplus value with their contract facts (badging estimated team control), concise source cues (`In trade talks · <publisher>, <year>`), and an overflow count (`+N more in trade talks`) when more than three have trade reports — or "None reported" when a need has neither. On a phone, its `Free agents & in trade talks` column keeps 15rem (`min-w-60`) rather than being squeezed to a word a line, and the table renders through `ScrollTable`. It prints above the board with the figures beside it.
- **Scrolling tables.** `ScrollTable` (`src/components/scroll-table.tsx`) renders a table that scrolls sideways within its own box (`@container overflow-x-auto print:overflow-visible`) on narrow screens, holding its first column in place, keeping its caption to the box's width (`max-w-[100cqw]`), and printing in full. When a table overflows its box and holds nothing focusable of its own, a hook gives the box `tabIndex={0}` and `role="region"` named by the table's caption so arrow keys can scroll it; when it fits (as on desktop) or holds links of its own, it adds no Tab stop and no region. The needs guide, the player card's Value by season table, and the methodology page's two wide tables — Worked example (Salary at least 9rem) and Default assumptions (Source at least 14rem and Why at least 20rem, both left-aligned at every width) — all share it. The board keeps its own box because it scrolls both ways and manages focus.
- **Components** come from [shadcn/ui](https://ui.shadcn.com) and live in `src/components/ui/`. Add one with the CLI, pinned to the version `components.json` was made with:

  ```
  pnpm dlx shadcn@4.24.1 add <component>
  ```

  Then make it fit the app, as `button.tsx` and `badge.tsx` were:
  - Rewrite its `@/` imports as relative ones with extensions. `tsconfig.json` has the `@/` alias only because the CLI won't run without one; Vite doesn't resolve it.
  - Keep only the variants and sizes the app uses, and remove any class that paints with a color that isn't a token, such as `destructive`, and its `dark:` classes: there's no dark mode.
  - Remove its `outline-none` and `focus-visible:ring` classes, so it shows the site's focus outline, which meets 3:1 on every surface.
  - Give any new place it paints a color a pair in `colorPairs`.
  - The CLI may also add packages, such as an icon set or fonts, and imports to `styles.css`. Keep only what the component uses.
- **`/design`** shows all of it: the tokens, every pair's contrast, the type scale, the components (figures, needs guide rows, `In trade talks` and Upside badge rows, upside flags and Statcast facts, percentile cells, player card leads, large percentile bars and the longest Brief included), the data palette and the percentile scale. It's the maintainer's page, so nothing links to it; go to `/design`. Check a new view against it.

## Routes

TanStack Router generates `src/routeTree.gen.ts` from the files in `src/routes/` whenever `pnpm dev` or `pnpm build` runs. Commit it along with any route change, because the typecheck reads it.

## The board's URL

The board keeps its view in its URL, so a link to it reproduces what its sender saw. Only what differs from the default view is written, so the unfiltered board is just `/`. `src/board-link.ts` reads each parameter. The router keeps every value as text, as written, rather than guessing at types, so a search for `true` stays a search.

Each control on the board writes these parameters:

- The tabs on the board's title bar choose its list. Targets writes neither `all` nor `shortlistOnly`, All hitters writes `all`, and Shortlist writes `shortlistOnly`.
- The filters each write their own parameters. Name writes `q`. Position writes `position`, or `need` for its At a need choice, which it offers with Targets and All hitters. Flagged writes `flagged`. Status writes `contract` and `market`, as the table below shows. Fits payroll room writes `fits`, the two age boxes write `minAge` and `maxAge`, and the PA box writes `minPa`. Clear filters takes all of these out, but leaves the list and the pins.
- The rest of the board writes the other parameters. The column headers write `sort` and `order`, the season switch on the title bar writes `view`, and the pins write `shortlist`.

| Status | Writes |
| --- | --- |
| Any | Neither |
| Free agents & in trade talks | `market=true` |
| Free agents | `contract=free-agent` |
| In trade talks | `contract=under-contract&market=true` |
| Under contract | `contract=under-contract` |

| Parameter | What it does | Example |
| --- | --- | --- |
| `q` | Searches by name. Each word has to start a word of the name, ignoring case and accents, so `duran` finds Durán. | `q=juan+soto` |
| `position` | Shows one position. | `position=SS` |
| `minAge`, `maxAge` | Limit the hitters' age in the first projected season. | `minAge=25` |
| `minPa` | Sets the fewest PA in the latest season. A hitter without a line for it has 0. | `minPa=250` |
| `need` | `true` shows only hitters at one of the club's positional needs. | `need=true` |
| `flagged` | `1` shows only hitters who carry an upside flag. `true` reads the same. | `flagged=1` |
| `fits` | `true` shows only the hitters who fit within payroll room: their 2027 salary, or a free agent's break-even salary, is at most payroll room in use. A break-even salary below the minimum salary counts as the minimum. A hitter with no contract, or who doesn't play 2027 under theirs, never fits. | `fits=true` |
| `all` | `true` shows every hitter. Without it, the board shows the club's pool: its targets. | `all=true` |
| `contract` | `free-agent` or `under-contract` shows only the hitters with that status, by their contract rows. A hitter with no row, who isn't any club's target, has neither. | `contract=free-agent` |
| `market` | `true` shows only free agents and targets with a cited current-offseason trade report. Composes with `contract`, so `contract=under-contract&market=true` shows only targets in trade talks, Status's In trade talks. | `market=true` |
| `shortlistOnly` | `true` shows every hitter pinned to the shortlist, target or not, and `all` is ignored while it's set. Clear filters leaves it, and the pins. | `shortlistOnly=true` |
| `shortlist` | The hitters pinned to the shortlist, by MLBAM ID, in the order they were pinned. Every route shares it, so `src/shared-link.ts` reads it rather than `src/board-link.ts`, and checks each ID against the snapshot. | `shortlist=682928,677800` |
| `sort` | Sorts by a column: `name`, `position`, `team` (a target's team as of the lockout, or anyone else's in the latest season), `war` (the first projected season's Projected WAR (approx.), the default), `surplus-value` or `break-even-salary` (hitters without it come last, either way), `percentile-war`, `percentile-batting`, `percentile-baserunning` or `percentile-fielding` (each 2027 projection percentile among regulars; hitters without a value come last, either way), `projection-` and a projected stat, or `season-` and a stat from the latest season. | `sort=projection-hr` |
| `order` | `asc` or `desc`, when it isn't the way the column sorts first: most first, or A to Z. | `order=asc` |
| `view` | `season` shows the latest season's lines instead of the projection. | `view=season` |
| `compare` | The comparison's choice from the shortlist, which the board doesn't use but keeps for the way back to the comparison. Unpinning a hitter takes them out of it. | `compare=677800,682928` |
| `minSalary` | The minimum salary, in dollars, from 100,000 to 5,000,000. Every route shares the assumptions, so `src/shared-link.ts` reads them, and each is written only when it isn't its default. | `minSalary=850000` |
| `perWar` | Dollars per Projected WAR (approx.), in millions, from 1 to 50. | `perWar=12.5` |
| `inflation`, `discount` | Salary inflation and the discount rate, in percent a year, from 0 to 20. | `inflation=4` |
| `arb1`, `arb2`, `arb3` | Each arbitration year's salary, in percent of market value, from 0 to 100. | `arb1=35` |
| `contractYears` | The free-agent contract length, in whole years from 1 to 6. | `contractYears=4` |
| `payroll` | Payroll room, in millions of dollars, from 0 to 500. | `payroll=50` |

A list's items are written with commas between, as they are rather than as `%2C`. A value the board can't use, such as `position=XX`, falls back to its default, and a notice above the board names it. The next change writes the link without it. Each change replaces the current history entry rather than adding one, so Back leaves the board.

An assumption outside its range, or that isn't a number, falls back to its default and is named in the same notice. Whenever any assumption differs from its default, the board lists each against its default, with a reset that leaves the rest of the view alone.

A shortlist ID that isn't a whole number, or names no hitter in the snapshot, is dropped and named in the same notice. An ID listed twice is pinned once, and an empty item between commas is skipped, neither with a notice. The route's `validateSearch` leaves the shortlist alone: what it returns replaces what the link says, so an ID it dropped couldn't be named.

## The comparison's URL

The comparison, at `/compare`, sets two to four hitters from the shortlist side by side: their projections, their surplus value or break-even salary, and the 2027 salary payroll fit counts for each in one table, with a sentence under it adding those salaries up against payroll room, their contracts, and their trends drawn on one set of scales. The board's Compare the shortlist link opens it with the board's shortlist. The board has it twice, the same link each time: before the column headers, and after the board, two Tabs from the hitter on the player card. The comparison's link carries the shortlist and the assumptions, as the board's does, the hitters chosen from it, and the board's sort and the season it showed. `src/comparison-link.ts` reads the choice and what it keeps for the board. Every link between the two pages carries all four, so going back and forth keeps the same hitters and the same scenario, and Back to the shortlist lists the shortlist as the board was sorted and shown.

| Parameter | What it does | Example |
| --- | --- | --- |
| `shortlist` | The hitters to choose from, as on the board. | `shortlist=682928,677800,665742` |
| `compare` | The hitters chosen, by MLBAM ID, in the order they were chosen, which the comparison's columns follow. | `compare=677800,682928` |
| `minSalary`, `perWar`, `inflation`, `arb1`–`arb3`, `discount`, `contractYears`, `payroll` | The assumptions, as on the board. The comparison values its hitters at them and lists any that differ from the default, with a reset. | `perWar=12.5` |
| `sort`, `order`, `view`, `market` | The board's sort, which way it's sorted, the season it showed, and whether the `Free agents & in trade talks` filter is on, as on the board. The comparison doesn't use them but keeps them, as written, in every link it writes, for the way back to the board. It doesn't check them: the board names any it can't use. | `sort=surplus-value&market=true` |

An ID in `compare` that isn't a whole number, or names no hitter in the snapshot, is dropped and named in a notice, as on the board (`src/components/link-notice.tsx` writes both). A hitter who isn't on the shortlist is left out, and so is every hitter after the first four, and the notice names them. With fewer than two chosen, the page says how many more to choose. With one hitter pinned, it leads to the board to pin another, and with none, to the board. Each choice replaces the current history entry rather than adding one, so Back leaves the comparison; the board's link to it adds one, so Back returns to the board.

## Tests

```
pnpm typecheck
pnpm test
```

- `tests/board.test.tsx` renders the board route from a sample snapshot and pool, at `/` or from a link, including where the club stands: its needs guide, payroll room and competitive window, the surplus value and break-even salary columns at the default assumptions, the player card's ledger-first reading order as a screen reader hears it (name, team/age subtitle, Pin, contract line, surplus-value ledger or free-agent break-even block or "No contract on file", 2027 block with payroll fit and Projected WAR percentile and reliability, Profile without duplicated Projected WAR, Value by season, Contract, and History with wOBA trend chart then seasons) for guaranteed contracts, team control, free agents and hitters with no contract, the lead's edge cases (one-season horizon, negative surplus, rounding note, club's own hitter, free agent below minimum salary, declined option and opt-out leaving before 2027), Tab order through the card and the unchanged two-Tab path to Compare the shortlist, and the contract on the player card, with a made-up guaranteed contract whose salary changes, which gets a row for each run of seasons at one salary. It checks the merged Value by season table for team control with estimated salaries, guaranteed contracts with each option rule decision on a second line, contracts longer than the valuation horizon, unvalued seasons marked as "Not valued" for assistive technology, free agents' three-column tables, and competitive window groups. Each figure is worked out by hand in a comment beside it. It also checks that every contract in the committed snapshot can be valued at the defaults and that market value minus salary equals surplus value for every hitter valued by surplus value. `tests/contracts.ts` writes the contracts its tests and the comparison's give hitters. `renderRoute` takes the fake club, and a pool whose targets are every hitter in the snapshot, `everyoneTargeted` in `tests/fake-pool.ts`, unless a test gives its own, and returns the page's URL as it stands, the link a reader would copy, and a Back button.
- `tests/needs-guide.test.tsx` renders the board from a sample snapshot and fake pool whose figures are worked out by hand to test the focused needs guide: row order and ties, how far short, fit counts across the whole pool and the no-fit row, free agents (single and multiple, highest break-even first, over payroll room, below minimum salary, and omitted where none exists), up to three targets with a cited trade report ranked by surplus value with all three kinds of contract fact (including a guaranteed contract with a later option season), deduplicated source cues and the overflow note when more than three have trade reports, excluding targets without a trade report (and non-pool hitters with one) while still counting pool targets in payroll fit, "None reported" when neither exists, re-ranking and recounting when assumptions change in the link, position links keeping shortlist, view and assumptions, avoiding banned wording, caption, row headers and Tab order, and rendering every committed club's pool.
- `tests/board-list.test.ts` tests the board's name search, filters and sort directly, through `listHitters` in `src/board-list.ts`: the hitters it lists for a link, in order, and the count of each Position and Status choice, with the positional-need filter and the pool, which go by the club's pool, and the contract and market filters and the shortlist among the filters. A table sorts a sample by every column the board can be sorted by, both ways, and checks it covers every column in `SORTS`. The surplus value, break-even salary and four percentile columns have tables of their own, because hitters without the measure come last both ways.
- `tests/upside-flags.test.tsx` renders each route that shows the upside flags or Statcast facts from a sample snapshot: the board's badge, Flagged filter and At a need, the player card's two sections, the comparison's row, and the methodology page's thresholds and flag backtest.
- `tests/shortlist.test.tsx` renders the board from a sample snapshot to pin and unpin hitters, from the board and the player card, by mouse and by keyboard. It checks the link a pin writes and that a copied one reproduces the shortlist, the Shortlist tab with the other filters, the notice for IDs it drops, and where focus goes when unpinning takes a hitter's row away.
- `tests/scroll.test.tsx` renders the board and the comparison from a sample snapshot, with `window.scrollTo` a spy (`tests/setup.ts`). A pin on the board or the player card, a sort, a filter and an assumption change the board's link without scrolling, and so do a choice and Reset assumptions on the comparison. Each is checked once the page has drawn the change, since the router would scroll after drawing it. Following Compare the shortlist still scrolls to the top. jsdom lays nothing out, so `smoke/pages.spec.ts` checks the same in a browser.
- `tests/valuation.test.ts` tests the valuation directly, through `valuation` in `src/valuation.ts`. One table of cases gives a hitter's Projected WAR (approx.), contract or free-agent status and assumptions, and the whole valuation — including market value and salary totals in 2027 dollars, checking that market value minus salary equals surplus value on every case — worked out by hand in comments beside it; another gives the inputs it can't value and the error each raises. It also follows the module's imports, with `dependencies` from `tests/source.ts`, to check that nothing from React, the router or the snapshot reaches it.
- `tests/percentiles.test.tsx` renders the board from a sample whose percentiles are worked out by hand, and checks both the player card's percentile table and the board's four-column percentile group as a screen reader hears them and as they're seen, with `spokenRows` and `shownRows` from `tests/routes.tsx`. It verifies each board cell's number, bar length and scale step (including the highlighted row's white track, a DH's fielding cell, an unranked value and a hitter with no projection), that every board cell matches the player card for the same hitter, sorting and link reproduction for all four percentile sorts, and Tab order through the new sort buttons.
- `tests/assumptions.test.tsx` renders the board and the comparison from a sample of five hitters, one of each kind the board values, worked out by hand at the defaults and in each scenario. It changes an assumption on the panel and reads the value columns, the sort and the player card's breakdown follow without a reload. It also checks that a copied link reproduces a scenario on either page, and that values a link can't use fall back to the defaults with a notice. It checks each changed assumption listed against its default, the reset on both pages and where focus goes after it, and the payroll room in use on the board. It checks the payroll-fit filter with the other filters, as payroll room and the valuation change, and for hitters who leave before 2027, and the assumptions and the comparison's choice carried between the two pages. It checks each box's unit and default, what a box does while it holds a value the board can't use, and the panel's keyboard order, open and closed.
- `tests/filters.test.tsx` renders the board from a sample of five hitters, with each count worked out by hand, to test its filters and list tabs: the link each tab, Position choice and Status choice writes and reads, which choices each offers, links written before the filters were one row, the status line's wording, Clear filters and where focus goes after it, Tab order through the filters and the title bar, and the second Compare the shortlist, shown only while it has focus.
- `tests/print.test.tsx` renders the board from links that set each filter, and every filter at once, and reads the line a printout gives in place of the filters it leaves out: the pool, all hitters or the shortlist, then each filter set, or that none is. `smoke/print.spec.ts` checks the rest of a printout in a browser (see [Smoke tests](#smoke-tests)).
- `tests/methodology.test.tsx` renders the methodology page from a sample snapshot and pool, and follows the site navigation between it and the board. It checks every default assumption's value, its source or judgment label, that it has a reason, and the range it accepts; payroll room's comes from the fake club's profile. It checks that the Source and Why prose cells are left-aligned, and that the worked example's scroll box takes `tabIndex={0}` and `role="region"` only while it overflows, while Default assumptions (which holds citation links) never does. It checks the valuation section's worked example, which the valuation computes, against figures worked out by hand at the defaults, and that Limits name each of the valuation's limits, with the club's targets whose contracts run past the valuation horizon worked out from the sample snapshot and pool.
- `tests/sources.test.tsx` renders the Data & Sources page: each source's credit, use and license, including the contract sources and how contract rows are drafted and checked, the snapshot's license and its MLBAM exception, and the notice that the site isn't affiliated with MLB or the club. It follows the header's and the footer's links to it.
- All three check that every mention of WAR on their page says it's approximate (ADR-0003), with `unqualifiedWar` from `tests/routes.tsx`.
- `tests/club.test.tsx` renders the frame every page shares, for every committed club and a fake one. It also checks that no page shows any committed club when serving the fake one, and that the source names no committed club, by its name or its abbreviation, or writes a color, anywhere but the club profiles and the design tokens. It checks that `virtual:club` gives the app a club profile and a pool, the fake club and an empty pool in tests; `pnpm typecheck` checks their types. `tests/committed-clubs.ts` reads every committed club's profile.
- `tests/club-choice.test.ts` tests the club choice against club folders made for each case: a missing `CLUB` and an unknown club fail, naming the clubs there are, and so does a profile whose abbreviation isn't its folder's name. A file beside the folders isn't a club. A known club resolves to its folder.
- `tests/comparison.test.tsx` renders the comparison from a sample snapshot: choosing hitters from the shortlist, the link a choice writes and that a copied one reproduces it, each hitter's surplus value or break-even salary, read as the board reads them, and their 2027 salary as payroll fit counts it, with its basis, or why they have none, the total under its table against payroll room, split by basis, over, under and exactly at it, leaving out and naming those without a 2027 salary, and following a payroll room and a valuation changed in the link, and that it says once, after the total, that a hitter's team would want about as much back in a trade, when a hitter it compares has surplus value, each hitter's contract, that every trend chart in it is drawn on the same scales, the four-hitter cap, the notices for links it can't fully use, its keyboard use, that its links back to the board keep the board's sort and the season it showed, leaving a sort the board can't use for the board's notice, and the five-minute flow from the board: sort, filter, pin to the shortlist, compare four, and go back to the shortlist as it was sorted.
- `tests/trend-chart.test.tsx` renders the trend chart on its own, as the comparison draws several: two hitters' charts drawn on one set of scales from `trendScales` show the same wOBA axis, and a wOBA they share sits at the same height in both. `tests/charts.ts` reads a chart's axis labels and points for both test files. This one also reads the line's pieces and the dashed join by the seasons they run through: a missed season breaks the line, and a projection after a missed latest season stands alone. The player card's chart, its text alternative and the colors it's painted in are checked in `tests/board.test.tsx`, which also checks that the committed snapshot covers the seasons the card shows. `tests/sources.test.tsx` checks the seasons the Data & Sources page credits Savant for against the files the committed manifest says the build read.
- `tests/design-tokens.test.ts` checks the contrast of every color in use for every committed club and the fake one, that the source paints with no color that isn't checked, that `styles.css` lists every token, type role, self-hosted `@font-face` rule and tabular numerals on tables, that the font files ship beside `OFL.txt` in `public/fonts/`, and that the data palette, and the percentile scale's bottom, middle and top, stay distinct with each kind of color blindness. `tests/color-vision.ts` simulates color blindness (Machado et al., 2009) and measures color difference (CIEDE2000). Both helpers are checked against published values first.
- `tests/design-page.test.tsx` renders the /design style guide for the fake club. It renders every committed club too where a club's colors show, in its club tokens, and where they mustn't, in the data palette and percentile scale.
- `tests/generated-types.test.ts` fails if the committed snapshot, club profile, pool or Brief types differ from what their committed schemas generate.
- `tests/brief.test.tsx` renders the Brief page, its links and the methodology page's counts from sample Briefs: published, blocked, missing and switched off.
- `tests/access-gate.test.ts` tests `middleware.ts` directly (ADR-0012): pass-through when `ACCESS_PASSPHRASE` is unset, `/robots.txt` open without credentials and excluded from the matcher, `401` (`Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow`) on HTML routes and direct `/assets/*.js` requests with no credentials or a wrong passphrase, `x-access-passphrase` header authentication, signed `rb_access` cookies (valid, tampered, expired, and invalidated after passphrase rotation), `?invite=` cookie setting and `302` redirect stripping `invite` while preserving board parameters (and no cookie on a wrong invite), and `POST /_access` form submission with open-redirect protection.

## Bundle scan

CI's Bundle scan job checks the built client bundle for credentials and for raw source data, and each club's whole build for another club's profile. A deployment serves one club, so the job builds the app once per club folder, in turn. It copies each club's client bundle to `bundles/`, and its whole build, the server's code included, to `builds/`, both under the club's abbreviation. `scripts/each-bundle.sh` runs each check on every club's bundle or build, and fails if there are none, so a build loop that went wrong can't pass as clean. `scripts/each-bundle.test.sh` tests it, and CI runs that first. The smoke tests scan each deployment for credentials as well.

### Credentials

The job runs `scripts/scan-bundle.sh` over the built client bundle, inside the gitleaks image pinned in `.github/workflows/ci.yml`. The script works in two stages:

1. **The canary.** It plants a freshly generated fake key in a copy of the bundle, and fails unless gitleaks finds it. A broken scanner fails here rather than passing as a clean bundle.
2. **The real scan.** It scans the real bundle, and fails on any key in a format gitleaks recognises.

Nothing can excuse a finding. Only gitleaks' built-in rules apply, so the scan ignores gitleaks config set in the environment, and fails if the bundle contains a `.gitleaks.toml` or `.gitleaksignore`. It also ignores any `.gitleaksignore` in the working directory, and `gitleaks:allow` comments. A minified bundle puts whole modules on one line, so a single comment could excuse every key on it.

`scripts/scan-bundle.test.sh` tests the script against copies of the built bundle. It covers a clean bundle, a bundle with a key, a broken scanner, and each way a finding could be excused. CI runs it before the scan. To run both yourself, with Docker running, from this directory:

```
CLUB=WSH pnpm build
image=$(grep -o -m1 'ghcr.io/gitleaks/gitleaks:[^[:space:]]*' ../.github/workflows/ci.yml)
docker run --rm --network none -v "$PWD/..:/work:ro" -w /work --entrypoint bash "$image" app/scripts/scan-bundle.test.sh app/.output/public
docker run --rm --network none -v "$PWD/..:/work:ro" -w /work --entrypoint bash "$image" app/scripts/scan-bundle.sh app/.output/public
```

### Credentials in each deployment

CI's scan covers what CI builds, but Vercel builds the site again with its own environment variables, and Vite inlines any `VITE_`-prefixed variable that client code reads. So the [smoke tests](#smoke-tests) scan what each deployment ships, too.

`smoke/bundle.spec.ts` visits every page in `PAGES` and collects what the deployment serves: each page, whose inline scripts carry the data the server sends, and every same-origin script and stylesheet the page loads. It fetches them through the deployment fixture, so private previews work, and it fails if it misses the page or anything the page names. The Smoke workflow then runs `scripts/scan-bundle.sh` over the collection, in the gitleaks image CI pins, canary included. Any finding fails the club's smoke check. The test saves each file as the pages load, and the scan runs even if a smoke test failed, so a failure can't keep what was collected from being scanned.

The scan runs without the deployment secrets. If the deployment serves a file with either secret in its body or its path, the test leaves that file out of the scan and fails.

Only what the pages load is collected. Code split off to load later, such as with React's `lazy`, is only scanned if one of the pages loads it, so never give a secret a `VITE_` name in Vercel. To scan a deployment yourself, with Docker running, from this directory (for a preview, add the bypass secret and access passphrase as in [Smoke tests](#smoke-tests)):

```
BASE_URL=https://<deployment-url> pnpm smoke smoke/bundle.spec.ts
image=$(grep -o -m1 'ghcr.io/gitleaks/gitleaks:[^[:space:]]*' ../.github/workflows/smoke.yml)
docker run --rm --network none -v "$PWD/..:/work:ro" -w /work --entrypoint bash "$image" app/scripts/scan-bundle.sh app/test-results/deployed-bundle
```

### Raw-data guard

Only derived fields may ship (ADR-0005), so `scripts/guard-raw-data.sh` fails if any column of a raw source file is in the client bundle as a whole word. `scripts/raw-columns.txt` lists the columns, by source file. It leaves out short and one-word columns, such as `ab`, `HR` and `name`, because the snapshot and the board use the same words. The rest are enough to catch any of the raw files, whether a client module imports one as text or as parsed rows, or a raw file is copied into the site. A pipeline test fails if a file the build reads has a column of that kind that isn't listed, so add a new export's columns when the pipeline starts reading it. The guard can only find raw data that keeps its source's column names: rows renamed to short names, or a file without its header row, would pass it.

Like the credentials scan, the guard proves itself before it trusts a clean result. It plants every listed column in a copy of the bundle, and fails unless it finds each one. `scripts/guard-raw-data.test.sh` tests it against copies of the built bundle: raw rows from each source, a raw file imported as text, a raw file copied into the site, a name that only contains a raw column, and a guard whose search finds nothing. CI runs it before the guard. To run both yourself, from this directory:

```
CLUB=WSH pnpm build
bash scripts/guard-raw-data.test.sh .output/public
bash scripts/guard-raw-data.sh .output/public
```

### Club guard

A deployment serves one club (ADR-0010), so `scripts/guard-club.sh` fails if another club's profile is in a club's build: the other club's name, or any URL its profile cites, wherever in the profile it cites it. It checks the whole build, not only the client bundle, because the server's code renders every page. The build's folder is named by its club's abbreviation, which is how the guard knows whose build it is. The other clubs are the other folders in `data/clubs/`. A report the build's own club cites too is its own as well, so its URL may appear. So may a name or URL the snapshot holds, since every club's build has it: a report a contract row cites can name another club, as an AP game recap Travis Bazzana's row cites names the Detroit Tigers, or be one another club's profile cites. The guard lists what it skips. A copy of a profile still gives itself away by the reports it cites, and if the snapshot holds every name and URL of the other clubs' profiles, leaving nothing to look for, the guard fails. It reads the snapshot beside the clubs, `data/snapshot.json`. With only one club, there's nothing to look for, and the build passes. The guard looks for each name and URL exactly as the profile writes it, anywhere in a file, so a copy that's reworded, split up or escaped would pass it. It reads the profiles with jq, which GitHub's runners have.

It also fails if another club's Brief or Acquisition Plan is in the build, or, unless `SHOW_BRIEFS` is `1` (for Briefs) or `SHOW_PLANS` is `1` (for Acquisition Plans), one of the club's own. It knows each by its `input_hash`, which no two share, and plants those too. Run it with the `SHOW_BRIEFS` and `SHOW_PLANS` the build was made with.

Like the other two checks, the guard proves itself before it trusts a clean result. It plants every other club's name and URLs in a copy of the build, and fails unless it finds each one. `scripts/guard-club.test.sh` tests it against copies of a club's build, with a test club standing in for the other clubs, so the tests don't depend on which clubs are committed. It covers a clean build; a missing build, a build with no scripts and one not named for a club; another club with no profile; the test club's name, a URL from each part of its profile, or its whole profile in a client script; its name in the server's code; its profile copied into the site; a URL both clubs cite; clubs with no snapshot beside them; the test club's name or a URL it cites that the snapshot holds too, its whole profile when the snapshot holds its name, and a snapshot that holds all of its profile; another club's Brief, and the club's own, with Briefs on and off; a Brief with no hash; and a guard whose search finds nothing. CI runs it before the guard. To run both yourself, from this directory:

```
CLUB=WSH pnpm build
rm -rf builds/WSH && mkdir -p builds && cp -R .output builds/WSH
bash scripts/guard-club.test.sh builds/WSH
bash scripts/guard-club.sh builds/WSH
```

## The connector

With `SHOW_CONNECTOR=1`, the site serves a read-only MCP server at `/mcp`, so a person can ask the board questions from an AI assistant (ADR-0013). Without it, that address is not found. It uses the official SDK, `@modelcontextprotocol/server`, needs no login or secret, makes no model calls and keeps nothing between requests.

- `src/routes/mcp.ts` passes requests to `src/connector/handler.ts`, which checks the switch, the address and the `Origin`, and starts a server for each request.
- `src/connector/tool.ts` holds what every tool shares. `registerTool` marks a tool read-only, adds the club, sources, credits, changed assumptions, data date, notice and board link to its answer, and writes the log line. A tool throws `CannotAnswer` for a request it can't answer, and its message goes to the assistant. Any other error is a fault, and the assistant gets a plain message without its detail.
- `src/connector/look-up-hitter.ts` is the first tool. The caller says which parts of a hitter it wants: `projection`, `contract_and_value` or `development`. If the board lacks one of them, the whole request fails and says what's missing.
- `src/connector/hitter-parts.ts` builds those parts from the board's own modules, as each new tool should, with dollar amounts as the board writes them. Development is for regulars only, as on the player card.
- `src/connector/find-hitters.ts` searches the board. It passes the choices to the board's own `listHitters`, so its hitters and their order are the board's. It gives at most 25, and counts the hitters it couldn't check or rank.
- `src/connector/compare-hitters.ts` gives the same parts for two to four hitters, as the lookup does, and links to the comparison. If the board lacks a part for any of them, the whole request fails and names each one.
- `src/connector/show-club-needs.ts` gives each positional need as the needs guide has it, with the upgrades there. It shares 25 places among the needs, first to the hitters the guide names, and says how many upgrades each need has.
- `src/connector/get-brief.ts` gives a target's Brief exactly as it's committed, with the facts it cites. `src/brief-text.ts` holds the site's own words about a Brief, which its page shares.
- `src/connector/assumptions-input.ts` takes the assumptions, by the names a link gives them, and refuses a value outside the board's limits.

`/connector` is the setup page (`src/routes/connector.tsx`), linked from the header and footer of every page: the address with a button to copy it, the steps for Claude, five questions to try, and what the connector can't answer or promise. A site without the connector has neither. `src/connector/example-questions.ts` writes the questions and picks the hitters they name from the club's targets, and `tests/connector-page.test.tsx` puts each one to its tool, with the committed data of every club whose site serves the connector.

The log holds only a tool's name and whether it worked, never what was asked for: `{"connector":"look_up_hitter","worked":true}`.

`tests/connector.test.ts` sends requests to the handler, with a made-up club and snapshot. To try it by hand, run `SHOW_CONNECTOR=1 CLUB=WSH pnpm dev`, then in another terminal:

```
curl -s localhost:3000/mcp -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"look_up_hitter","arguments":{"hitter":"James Wood","parts":["projection"]}}}'
```

## Deployment

The app is deployed on Vercel's Hobby plan, with `app` as the project's root directory. Merges to `main` deploy to production, and every PR gets a preview. Production deployments are open to everyone. Previews require a Vercel login (Deployment Protection) and sit behind the access gate (see [Access gate](#access-gate)). Each club's site is a Vercel project of its own, and `vercel-projects.json` lists each project with its club and whether its site serves the connector. Every project deploys every commit, so a PR gets a preview of each club's site. To connect a club's site, run `scripts/connect-vercel.sh <club>` from the repo root, with the club's abbreviation, such as `WSH`. It refuses a club with no club profile. It walks you through the Vercel dashboard, sets `CLUB` and `SHOW_CONNECTOR` for production and preview and `ACCESS_PASSPHRASE` for preview only, turns on the Vercel Firewall rate-limiting rule, and stores the project's bypass secret and access passphrase for the smoke tests.

Nitro (the `nitro()` plugin in `vite.config.ts`) builds the server. On Vercel it writes Vercel's build output, and elsewhere it builds a Node server in `.output/`. `vercel.json` sets the security headers, and Vercel adds HSTS itself. `public/robots.txt` disallows all crawlers (`Disallow: /`).

### Builds with Briefs and Acquisition Plans

CI builds each club twice, with `SHOW_BRIEFS`, `SHOW_CONNECTOR` and `SHOW_PLANS` off and with all three on, so a change that breaks the site with any of them fails its PR. A club with no `briefs.json` or `plans.json` yet gets a sample first, from `scripts/sample-briefs.sh` and `scripts/sample-plans.sh`. The bundle scan, the raw-data guard and the club guard run on both builds. The question check's expected calls are sent to the connector of each build that has it on ([pipeline README](../pipeline/README.md#the-expected-calls-sent-to-the-real-connector)). `scripts/has-briefs.sh` and `scripts/has-plans.sh` check that the build with features on holds every one of its club's Briefs and Acquisition Plans. No browser opens these builds: the smoke tests do that once a deployment has them on.

`sample-briefs.sh` and `sample-plans.sh` write into `data/clubs/`. If you run either yourself, delete the sample `briefs.json` and `plans.json` files afterwards.

### Access gate

Preview deployments sit behind a light access gate in Vercel Routing Middleware (`middleware.ts`, ADR-0012), covering every path except `/robots.txt` and running before Vercel serves static files (including `/assets/*.js`). It is a barrier against casual visits, spam, and indexing—not confidentiality, because this repository is public. Production deployments leave `ACCESS_PASSPHRASE` unset so the live sites are open to everyone, just like local development and unit tests, where the gate passes every request through.

A request passes the gate with any of:

- A signed `rb_access` cookie (`Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`).
- A one-click invite link (`?invite=<passphrase>`), which sets the signed cookie and returns a `302` redirect stripping `invite` while keeping the board's other query parameters.
- Submitting the passphrase at the `401` prompt (`POST /_access`).
- An `x-access-passphrase` request header (used by the smoke tests).

All passphrase and cookie checks use constant-time comparison. Unauthenticated requests receive a minimal `401 Unauthorized` club-framed prompt (whose club name and colors come only from `.tanstack/club-frame.json`, written at build time for `CLUB` alone) with `Cache-Control: no-store` and `X-Robots-Tag: noindex, nofollow`.

**Setting the passphrase** (also walked through by `scripts/connect-vercel.sh <CLUB>`):

1. Generate a 128-bit random URL-safe passphrase:
   ```
   openssl rand -base64 16 | tr '+/' '-_' | tr -d '='
   ```
2. In the club's Vercel project, open **Settings → Environment Variables** and add `ACCESS_PASSPHRASE` for **Preview** only (leave **Production** unset), marked **Sensitive**.
3. Store the same value as the GitHub Actions repository secret `ACCESS_PASSPHRASE_<CLUB>` (for example, `ACCESS_PASSPHRASE_WSH`), never in git, an issue, a PR, or a log:
   ```
   read -rs ACCESS_PASSPHRASE && printf '%s' "$ACCESS_PASSPHRASE" | gh secret set ACCESS_PASSPHRASE_WSH && unset ACCESS_PASSPHRASE
   ```
4. In the club's Vercel project, enable a Vercel Firewall rate-limiting rule at the edge where Request Path ends with `/_access` or ends with `/mcp` (120 requests per 60 seconds per IP → Deny 429). Use "ends with", because a rule that matches the exact path misses other spellings that reach the same address, such as `/x/../mcp`. The limit leaves room for assistants whose users share an address. Hobby allows one rate-limiting rule for each project, so one covers the passphrase prompt and the connector. If it can't, give it to `/mcp` (ADR-0013). Scope it to those two rather than all paths so the Playwright smoke suite's uncached browser contexts don't trip it.

**Changing (rotating) the passphrase:**

1. Generate a new 128-bit random URL-safe passphrase and replace `ACCESS_PASSPHRASE` in the club's Vercel project for **Preview**.
2. Update `ACCESS_PASSPHRASE_<CLUB>` in GitHub Actions secrets with the new value.
3. Trigger a new preview deployment (or redeploy the preview in Vercel). Because the `rb_access` cookie's signing key is derived from `ACCESS_PASSPHRASE`, rotating it immediately invalidates every prior cookie and old `?invite=` link on the new preview deploy, with no session store.

To share a gated preview with someone (production links need no invite), append `?invite=<passphrase>` (or `&invite=<passphrase>` if the URL already has query parameters) to any board or comparison link. Never paste a passphrase or invite link into a GitHub issue, PR, commit, or log.

### Vercel's daily limit

The Hobby plan allows 100 deployments a day for the whole account, previews included ([Vercel's limits](https://vercel.com/docs/limits)). Each push to a PR asks for a preview of every club's site, and each merge to `main` asks for a production deploy of every club's site, so with two clubs every push costs two. Room comes back gradually, as deployments age past a day; Vercel doesn't say when it resets. To spend less:

- Push a PR's review fixes together, not one at a time.
- Renovate rebases its PRs only when one conflicts with `main` (see [Supply chain](../README.md#supply-chain)). By default it would rebase all of them after every merge, asking for a preview of every club's site for each one. That was most of the deployments on the busiest days (#152).
- Vercel's Ignored Build Step can't help, even for a commit that changes only docs: Vercel counts a build it cancels as a full deployment.

When the allowance runs out, Vercel refuses the build. Its `Vercel – <project>` status fails with "Deployment rate limited — retry in 24 hours", no deployment is created, and so that club's smoke tests don't run. One club's build can go through while another's is refused. If the Nationals' is refused, the PR can't merge, because the ruleset requires their Vercel status and Smoke tests. A refused production deploy leaves that club's live site on its last build until the next merge deploys it.

To get a refused preview built, wait for room, then push an empty commit to the PR's branch, which asks again for every club's preview:

```
git commit --allow-empty -m "chore: rebuild the previews Vercel refused"
```

To see how much room is left, count the repo's deployments in the last 24 hours, which GitHub lists. Other projects on the account count too, so this is the least that's been used:

```
gh api 'repos/{owner}/{repo}/deployments?per_page=100' --jq '[.[] | select(.created_at | fromdateiso8601 > now - 86400)] | length'
```

## Smoke tests

The smoke tests in `smoke/` run with Playwright against a real deployment, never against a local server, because only Vercel serves the security headers and runs the Routing Middleware access gate. They check fifteen things:

- Every page in `PAGES` (`smoke/deployment.ts`) loads without errors. Add each new page to `PAGES`.
- Every page loads Public Sans from the deployment's own origin without requesting a font from another origin, renders the board's title, board cells, player card and comparison in it, sets tabular figures in every numeric column on screen and printed, and ships `OFL.txt` beside the font files (`smoke/fonts.spec.ts`).
- The frame names the club the deployment is for, read from that club's profile.
- At 1440×900, the board's header row and at least its first five hitters show on the first screen without scrolling, for each club.
- On a 1280×800 laptop, the filters take at most two lines, and the board shows its surplus value and break-even salary columns without being scrolled sideways, in both views.
- On a 1280×800 laptop, scrolled down to the hitters, a pin by mouse or by keyboard, a sort and a list tab leave the page where it is, with the focused pin still on screen, and Compare the shortlist opens the comparison at the top.
- On a 360px and a 390px phone, no page in `PAGES` is wider than the screen. On the board, the needs guide scrolls sideways within its own box: its free agents and targets keep a 15rem column, its caption fits the box, and scrolled all the way across, its position column is still at the box's left edge; with All hitters, every filter and the board's title bar fit the screen, and each position button is at least 32px tall. On the methodology page, both the worked example (Salary at least 9rem) and Default assumptions (Source at least 14rem, Why at least 20rem, both left-aligned) scroll within their own boxes with their first column held and captions fitting their boxes; at 390px the worked example's box is a focusable Tab stop that arrow keys scroll, while Default assumptions is not. At 1280×800 and 1440×900, neither methodology table scrolls, the worked example's box isn't a Tab stop, and prose stays left-aligned.
- Every page serves the security headers.
- The access gate (`smoke/access-gate.spec.ts`) lets `/robots.txt` open without access (`Disallow: /`, with the security headers) on both previews and production. On previews, it verifies that `/` and a direct `/assets/*.js` request return `401` (club-framed prompt on HTML, `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow`) without credentials and `200` with `x-access-passphrase`, that `?invite=` sets the signed `rb_access` cookie and `302`-redirects stripping `invite` while preserving board parameters (rejecting a wrong invite with `401` and no cookie), and that `POST /_access` works. On production, it verifies that `/` and a direct `/assets/*.js` request return `200` without a passphrase.
- What the deployment ships has no credentials in a format gitleaks recognises (see [Credentials in each deployment](#credentials-in-each-deployment)).
- A preview turns away visitors who don't have a Vercel login.
- Every page in `ACCESSIBLE_PAGES` (`smoke/accessibility.spec.ts`) meets WCAG 2.1 AA by axe-core's checks, with contrast axe can't measure counted as a failure, and can be used entirely by keyboard: Tab reaches every control in reading order, each with a visible focus state. That's the board, the methodology page, the Data & Sources page, the design page, the Brief page's notice, the comparison, empty and with four hitters, and the connector's setup page where there is one. On the board, moving through the hitters by keyboard never hides the focused one under the board's header, and moving through the column headers, either way and however far the board is scrolled sideways, never hides the focused one under the pinned Hitter column. Both hold with the page's own text spacing and with the wider spacing WCAG 1.4.12 lets a reader set. A click on a header half under the Hitter column still sorts by it. The board's Skip to hitters link, at the end of the board's title bar, shows only while it has focus, and Enter on it moves focus to the hitter on the player card without changing the board's link. The design page shows every color pair in use, so axe measures each one as the browser renders it.
- Briefs are on for a club with a `briefs.json`, and off for one without (`smoke/brief.spec.ts`), so a deployment that misses `SHOW_BRIEFS` fails. With them on, a published one opens from its hitter's card, passes axe and prints on one page. Either way, on `/design`'s longest Brief, citation chips open by pointer and keyboard and stay on a phone's screen, and it prints on one upright Letter or A4 page.
- The connector answers on a site `vercel-projects.json` says serves it, and isn't found on one it says doesn't, so change that file along with a project's `SHOW_CONNECTOR`. Its setup page and the links to it are there or not found in the same way. On previews the access gate covers it (`smoke/connector.spec.ts`).
- The board, the player card and the comparison print cleanly (`smoke/print.spec.ts`). Each is laid out as Chromium prints it, on the narrower of US Letter and A4, inside the print stylesheet's half-inch margins: the board across the page (960px), the card and the comparison upright (697px). A printout leaves out every control, and keeps where the club stands (the needs guide above the board with payroll room and the competitive window beside it, each naming its sources, since paper can't follow a link), the changed assumptions, any notice about the link, and a line naming the filters set. The board's percentile cells print their numbers only, without bars, and every column fits across the landscape page, all hitters included, in both views. Nothing runs past the page or hides in a box that scrolls. The board's printed pages are turned across the page and the card's upright, read from the page sizes in the PDF Chromium prints. No row, chart, or hitter's contract or trend on the comparison can be split by a page, and none is taller than one, so none has to be. Printed in black and white, against the paper, every line of text keeps 4.5:1, and every chart mark, badge outline and notice edge 3:1. A printout leaves backgrounds off, except the player card's percentile bars' fills, which are data. Rules in the border color are decorative and left out. Contrast is a ratio of luminance, so it holds in grey.

In CI, `.github/workflows/smoke.yml` runs them whenever Vercel reports that a deployment has finished, for previews and production alike. Each deployment's results show up as its club's smoke check on the PR, named by its abbreviation: **Smoke tests (WSH)** for the Nationals and **Smoke tests (DET)** for the Tigers. A failed deployment fails its club's check. None of these checks is required. Every deployment runs the workflow on the same commit, and GitHub only counts the newest run's checks toward a merge, so a Tigers run that started later would hide the Nationals' check. Instead, the workflow's last job posts the Nationals' result as the commit status **Smoke tests**, which the ruleset requires. A status keeps its latest value, and no other club's run posts it.

The workflow's first job, Find the deployment's club, works out which club the deployment is for. It's a job of its own because a job's name can use an earlier job's results but not its own steps'. Vercel names each deployment's URL by the repo, a hash and the account's scope, such as `https://roster-builder-1h6ag2911-cire102717.vercel.app`, whichever project it's from, so the URL only shows the deployment is in the account. The project is in the environment Vercel reports, after an en dash, such as `Preview – roster-builder-det` or `Production – roster-builder`. Vercel adds it only while more than one project deploys the repo, so with a single project the lookup would find no club, and the Nationals' required check would never pass. `scripts/deployment-club.sh` finds the project in `vercel-projects.json`, and the workflow passes its club to the tests as `CLUB`. A deployment from a project the list doesn't have fails its smoke check, named Smoke tests (no club), and the smoke tests don't run. `scripts/deployment-club.test.sh` tests the lookup, and CI's Workflow audit job runs it.

To reach private previews and pass their access gate, requests to the deployment carry Vercel's automation bypass secret (`x-vercel-protection-bypass`) and the club's access passphrase (`x-access-passphrase`) when set. Each club's project has its own pair, stored only as the Actions secrets `VERCEL_AUTOMATION_BYPASS_SECRET_<club>` and `ACCESS_PASSPHRASE_<club>`, such as `VERCEL_AUTOMATION_BYPASS_SECRET_WSH` and `ACCESS_PASSPHRASE_WSH`. The smoke step names each club's secrets in turn, because picking one with `secrets[...]` would give the runner every secret in the repo, so a new club needs a line for each there. If the club is missing either secret, the check fails. The workflow sends the secrets only to `vercel.app` URLs. Requests to any other origin go without them, including where a redirect leads. The runner records no traces, videos or reports, so no copy of either secret is kept.

The workflow runs the code of the deployed commit, with the secrets. Vercel's Git Fork Protection keeps a fork's pull request from deploying until you approve it. Before you approve one, review its workflow, Playwright config and lockfile changes as well as its app code.

To run them yourself, install the browser once (`pnpm exec playwright install chromium`). For a preview, read both secrets without echoing them, so they stay out of your shell history and off disk, and point the tests at the deployment and the club it's for:

```
read -rs VERCEL_AUTOMATION_BYPASS_SECRET && export VERCEL_AUTOMATION_BYPASS_SECRET
read -rs ACCESS_PASSPHRASE && export ACCESS_PASSPHRASE
BASE_URL=https://<deployment-url> CLUB=WSH DEPLOYMENT_ENVIRONMENT=Preview pnpm smoke
```

The bypass secret is in the club's project's Deployment Protection settings in Vercel, and `ACCESS_PASSPHRASE` is in its Preview Environment Variables. To test production, use the club's public address, because Vercel's login also covers each production deployment's own URL, and leave out `DEPLOYMENT_ENVIRONMENT`, `VERCEL_AUTOMATION_BYPASS_SECRET`, and `ACCESS_PASSPHRASE`; the preview privacy and access-gate tests then skip, and the production open-access test runs instead.
