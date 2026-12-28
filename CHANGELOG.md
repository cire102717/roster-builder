# Changelog

This file records three kinds of change:
- Every deliberate departure from Marcel as published (ADR-0004), with its backtest results from before and after.
- Every departure from the method for Projected WAR (approx.) in ADR-0003, with its measured effect.
- Every round of feedback and what changed because of it. Simulated persona reviews and real feedback are labeled separately.

## Marcel projections (#10)

Marcel as published is set out in [`pipeline/README.md`](pipeline/README.md#marcel-as-published), with the evidence that it reproduces Tango's own 2012 projections. There are two departures from it.

### 2026's league average comes from Savant's batting file

- **What changed:** Marcel's league average leaves out each season's pitchers. Lahman has no 2026 appearances yet to tell them apart, so 2026's league is everyone in Savant's 2026 batting file. That file only lists players with 10 PA or more. With the universal DH, pitchers hardly bat.
- **Measured effect:** for 2025, where both can be built, the Savant file's league rates are within 0.2% of Lahman's on every stat except SH, which is 0.78% lower.
- **Backtest, before and after:** 2026 projected from 2023–25 (#12), scored on 292 hitters. Before, with 2025's league from Lahman without its pitchers, which is Marcel as published, the error is .0296. After, with 2025's league from Savant's 2025 file, as the board takes 2026's, it's .0296. The departure moves the error by less than .0001. The snapshot's `backtest` records both, so a refresh's `data:` PR shows any change.

### 2028–32 repeat Marcel's age adjustment

- **What changed:** Marcel projects one season. The glossary's Projection and #2 need 2027 through 2032. Each later season multiplies the season before's rates by the age factor for its age, with PA held at 2027's.
- **Backtest, before and after:** none possible. The backtest scores one projected season, and Marcel as published has no second season to compare against. 2027 itself is unchanged.

## Linear weights and wOBA (#11)

Each season's linear weights are derived from its league with Base Runs, as set out in [`pipeline/README.md`](pipeline/README.md#linear-weights-and-woba). There is one departure from ADR-0003.

### 2026's run environment comes from Savant's batting file

- **What changed:** ADR-0003 has each season's run environment come from Lahman. Lahman hasn't published 2026, so 2026's weights come from the same league Marcel uses for it: everyone in Savant's 2026 batting file. Every projected wOBA uses those weights.
- **Measured effect:** for 2025, where both can be built, weights from Savant's file are within 0.001 of Lahman's, and the wOBA scale is the same to three decimals.
- **In the backtest (#12):** 2025 plays 2026's part, so Marcel's projected 2026 wOBA uses weights from Savant's 2025 file in the same way, though Lahman covers 2025. Its effect on the backtest is part of the before and after in the Marcel entry above.
- **Ends:** when 2026 switches to Lahman (#34).

## Projected WAR (approx.) (#13)

Projected WAR (approx.) is worked out as set out in [`pipeline/README.md`](pipeline/README.md#projected-war-approx): batting, position and replacement level for now, with fielding and baserunning to come in #14. There are three departures from ADR-0003.

### 2026's runs per win come from Savant's files

- **What changed:** ADR-0003 has each season's run environment come from Lahman. Lahman hasn't published 2026, so runs per win come from Savant, and so do the PA in a full season, which the positional adjustments are scaled by. Runs and PA are everyone in Savant's 2026 batting file, as for the weights. Innings are the catchers' outs in Savant's 2026 fielding file, over 3.
- **Measured effect:** for 2025, where both can be built, runs per win are 9.77 either way: Savant's files give 4.511 runs per nine innings, against 4.516 from Lahman's. A full season is 686.8 PA against 687.6, because Savant's batting file leaves out players with fewer than 10 PA. Savant's catchers' outs equal Lahman's IPouts exactly, in 2024 and in 2025.
- **Ends:** when 2026 switches to Lahman (#34).

### Each hitter gets one position's adjustment

- **What changed:** ADR-0003 uses the standard positional adjustments, which are usually shared out by a hitter's time at each position. Each hitter gets all of the adjustment for their primary position in 2026 instead, by the rule in [`pipeline/README.md`](pipeline/README.md#position), in every projected season.
- **Measured effect:** sharing each hitter's adjustment by their 2026 outs at each position, with the rest of their games at DH, would move 2027 Projected WAR (approx.) by 0.1 or more for 548 of the 630 hitters, by 0.5 or more for 54, and by a win or more for 2. The typical hitter moves 0.2. The most are catchers who also played first base or DH: Liam Hicks would go from 3.6 to 2.3, and Drake Baldwin from 4.7 to 3.6. Part-time catchers the rule makes DHs would gain, such as Salvador Perez, from −0.3 to 0.5.

### Every projected season is weighed in 2026's run environment

- **What changed:** ADR-0003 scales batting runs to each season's run environment. A projected season hasn't happened, so it has none. 2027 through 2032 all use 2026's league wOBA, wOBA scale, runs per win and full season, as Marcel restates every projection in the latest season's league.
- **Measured effect:** none possible, since nothing projects a league's offense to compare against. For scale, runs per win went from 9.77 in 2025 to 9.82 in 2026, and at either, 40 runs above replacement make 4.1 wins.

## Fielding and baserunning in Projected WAR (approx.) (#14)

Projected WAR (approx.) now adds fielding and baserunning runs from Savant's run values, weighted and regressed as Marcel weighs and regresses a stat, as set out in [`pipeline/README.md`](pipeline/README.md#fielding-and-baserunning). Against Projected WAR (approx.) without them, 102 of the 317 hitters with 250 PA in 2026 move by half a win or more in 2027. There are four departures from ADR-0003 and from Marcel.

### Fielding is regressed by half a full season, not Marcel's 1,200 PA

- **What changed:** #2 has Fielding Run Value weighted and regressed Marcel-style. Marcel's 5/4/3 weights are used as published, but its 1,200 PA of league average are for hitting, and fielding regresses more. Fielding gets 10,935 weighted outs of average, half a full season at 2026's weight, from the regression to the mean that the real files show. Baserunning gets Marcel's own 1,200 PA, which the real files bear out.
- **Measured effect:** with Marcel's 1,200 PA turned into 7,601 outs instead, 78 of the 520 hitters who aren't DHs would move by 0.1 in 2027, and none by more.
- **Backtest, before and after:** none possible. The backtest scores projected wOBA, which fielding doesn't touch, and there's no projected Fielding Run Value to score it against.

### Fielding and baserunning aren't aged

- **What changed:** Marcel ages every rate by multiplying it. Fielding and baserunning are runs above average and can be negative, so multiplying would make a young poor fielder worse. Every projected season gets the same share of a full season of each.
- **Measured effect:** none possible, since there's no published aging for them to compare against. It's listed as a limit on the methodology page.
- **Backtest, before and after:** none possible. The backtest scores projected wOBA, which neither fielding nor baserunning touches, and it scores one projected season, where the age adjustment would barely move them.

### Fielding is shared out by projected PA

- **What changed:** each projected season gets the share of a full season of fielding that its PA make, as for the positional adjustment. So every projected PA counts at the hitter's position, including games they spend at DH.
- **Measured effect:** sharing it by 2026 time in the field instead, outs over 27 a game, would move 2027 Projected WAR (approx.) by 0.1 or more for 134 of the 520 hitters who aren't DHs, and by 0.5 or more for none. The most is Amed Rosario, in the field for half his games, from 0.3 to 0.7.

### DHs get no fielding runs

- **What changed:** ADR-0003 counts Fielding Run Value for every hitter. A DH gets none, whatever time they spent in the field: the DH adjustment already allows for no glove, and all their PA count at DH.
- **Measured effect:** 107 of the 110 DHs have fielding that would count. Counted for all their PA, as a fielder's is, it would take Agustín Ramírez from 0.1 to −0.7 in 2027, and Christopher Morel from −0.4 to −0.9.

## v1: projections (#21)

v1 is every hitter's 2027 projection and its reliability, Projected WAR (approx.), the backtest, the board, the methodology and Data & Sources pages, and the live site at <https://roster-builder-six.vercel.app>. It's tagged `v1`. Its data was built on December 11, 2026, at schema v9.

### Round 1: simulated persona reviews

**These reviews are simulated.** No person did them. Claude, an AI assistant, played each persona against production, driving the site from a Playwright script, and the findings are its own. Real feedback is recorded separately, below.

**The flow.** v1 has no shortlist or comparison, so the five-minute test's full flow waits for v2. Each persona went through v1's version of it, as the board prototype defined it (#16): from all hitters to a sorted, filtered view of the best options at one position.

**How it's timed.** A simulated user has no stopwatch, so each run is timed with the Keystroke-Level Model (Card, Moran and Newell, 1980). Every action the script took is counted as the model's operators, at their published times: 1.1 s to point with the mouse, 0.2 s to click, 0.28 s a keystroke (an average typist), 0.4 s to move a hand between mouse and keyboard, and 1.35 s to prepare mentally for each step. The model has no operator for scrolling, so a scroll counts as two pointing actions. The time for the page to be ready is measured. The model times operating the board. Reading it and deciding take a person longer, so these times are lower bounds, not what a person would take.

| Persona | Set up as | The flow | Time |
| --- | --- | --- | --- |
| AGM | Mouse, 1440×900 | Third basemen 30 or under in 2027, with at least 250 PA in 2026, by Projected WAR (approx.) | 12.6 s |
| Pro Scouting Director | Keyboard only, 1440×900 | Catchers with at least 250 PA in 2026, by Projected WAR (approx.), then the top three's cards | 18.6 s |
| Hitting Coordinator | Mouse, 1280×800 | Shortstops 26 or under in 2027, with at least 250 PA in 2026, by projected wOBA | 17.7 s |

<details>
<summary>Each run, step by step</summary>

Operators: M, prepare; P, point; B, click (pressed and released, 0.1 s each); H, move a hand; K, keystroke; R, the page getting ready.

**AGM, 12.6 s**

| Step | Operators | Seconds |
| --- | --- | --- |
| The page is ready | R, measured | 0.71 |
| Choose 3B | M P BB | 2.65 |
| Click Minimum 2026 PA | M P BB | 2.65 |
| Type 250 | H KKK | 1.24 |
| Click Maximum age in 2027 | H M P BB | 3.05 |
| Type 30 | H KK | 0.96 |
| Check the sort in the line above the board | M | 1.35 |

**Pro Scouting Director, 18.6 s**

| Step | Operators | Seconds |
| --- | --- | --- |
| The page is ready | R, measured | 0.75 |
| Tab to Minimum 2026 PA | M, 7 K | 3.31 |
| Type 250 | KKK | 0.84 |
| Tab to Position, then → to C | M KK | 1.91 |
| Tab to the top catcher, past Show, Clear filters and 18 column headers | M, 21 K | 7.23 |
| Read the top catcher's card | M | 1.35 |
| ↓ to the second catcher | M K | 1.63 |
| ↓ to the third | M K | 1.63 |

**Hitting Coordinator, 17.7 s**

| Step | Operators | Seconds |
| --- | --- | --- |
| The page is ready | R, measured | 0.58 |
| Choose SS | M P BB | 2.65 |
| Click Maximum age in 2027 | M P BB | 2.65 |
| Type 26 | H KK | 0.96 |
| Click Minimum 2026 PA | H M P BB | 3.05 |
| Type 250 | H KKK | 1.24 |
| Look for wOBA, which is off screen | H M | 1.75 |
| Scroll the board right | P P | 2.20 |
| Click wOBA | M P BB | 2.65 |

</details>

#### AGM

- **What worked:** the board starts ranked by Projected WAR (approx.), so the flow needed no sorting. Five actions took it from 630 hitters to 26, and the line above the board confirmed the sort without looking for the arrow.
- **What it found:**
  - The board doesn't say which club each hitter is on, and the Nationals' own hitters are on it unmarked (#51).
  - The methodology page says Marcel's error "would be .0296 rather than .0296" (#52).
- **Already planned:** the shortlist and the comparison, in v2 (#2).

#### Pro Scouting Director

- **What worked:** every filter, the position choice and the board work by keyboard alone. ↓ took the selection and the player card down the list together.
- **What it found:**
  - When the board is scrolled sideways, focus on the Position and Projected WAR (approx.) headers is hidden under the pinned Hitter column. That fails WCAG 2.2 SC 2.4.11 (#53).
  - The 21 Tabs from Position to the top catcher, 18 of them through sort buttons, were 7.2 of the run's 18.6 s (#54).
- **Already planned:** the last five seasons, trends and the contract on the player card, in v2 (#2).

#### Hitting Coordinator

- **What worked:** sorting by wOBA kept every filter, and the Low reliability badge flagged the two shortstops with thin histories, Konnor Griffin and Cooper Pratt.
- **What it found:** wOBA is the board's last column, off screen on a 1280×800 laptop, so sorting by it took a sideways scroll (#55).
- **Already planned:** K% and BB% on the player card (#47), and the upside flags and development focus areas, in v3 (#2).

**What changed because of it:** each finding is filed as an issue labeled `needs-triage`. As each is fixed, it's listed here.

- The board shows each hitter's 2026 team right after their position, and marks the club's own "(ours)" (#51). The team is the one Savant's 2026 baserunning file lists them under, which the methodology page explains.
- When Marcel as published and the board's Marcel have the same error at the four decimals shown, the methodology page says Marcel as published's error "would be the same, .0296", rather than printing .0296 on both sides of "rather than" (#52).
- A column header that takes keyboard focus is scrolled clear of the pinned Hitter column, so focus is never hidden under it, whichever way it moves and however far the board is scrolled sideways (#53). The browser only scrolls a focused element into view when too little of it shows, and a header under the Hitter column counts as showing, so the board does the scrolling. Focus from a click is left alone, so a click on a half-hidden header still sorts.
- A Skip to hitters link comes right after the filters (#54). It shows only while it has focus, and following it moves focus to the hitter on the player card, past the choice of season and the column headers, 19 of them in the 2027 projection. In the Pro Scouting Director's flow, the Tabs from the position filter to the top catcher, 21 in the review, become two Tabs, past Clear filters to the link, and Enter. The column headers are still sort buttons in the Tab order.
- wOBA leads the board's stats: right after Reliability in the 2027 projection, and first in the 2026 season (#55). Measured at 1280×800 in Chrome, on a local production build, its header now starts at x=694 in the projection and x=554 in the season, inside the board's visible area, which ends at x=838, so sorting by it no longer takes a sideways scroll. A smoke test checks it on every deployment.

### Real feedback

None yet. Feedback from real people is recorded here, apart from the simulated reviews.

## Catchers' framing before ABS (#41)

Projected WAR (approx.) now scales catchers' framing from before the ABS challenge system, as set out in [`pipeline/README.md`](pipeline/README.md#framing-before-abs). There's one departure from ADR-0003.

### Catchers' framing from before ABS is scaled down

- **What changed:** ADR-0003 counts Savant's Fielding Run Value as published. A catcher's fielding in 2024 and 2025, the seasons before ABS, now counts their framing at 0.73 of its value: `total_runs − (1 − 0.73) × framing_runs`. The factor is the standard deviation of catchers' framing runs in 2026 over their standard deviation in 2024 and 2025 pooled, 3.49 ÷ 4.78. Framing since ABS counts as published, and so does all of a non-catcher's fielding. Each build works the factor out again, so a refresh that adds an ABS season updates it. The snapshot's schema goes to v10, for the factor in `war_inputs`.
- **Measured effect:** against framing counted in full, 74 of the 92 catchers' fielding moves. 21 move by a run or more over a full season, and 2 by 3 runs or more. 36 move by 0.1 wins or more in 2027, 20 of them on under a run of fielding, because Projected WAR (approx.) is rounded to 0.1. Willson Contreras, a first baseman in 2026, caught in 2024, so his fielding moves too, from +1.0 to +1.2, with his 2.4 wins unchanged.

  | Catcher | Fielding a full season, before | After | 2027 Projected WAR (approx.), before | After |
  | --- | --- | --- | --- | --- |
  | Patrick Bailey | +24.5 | +20.0 | 2.5 | 2.2 |
  | Alejandro Kirk | +22.3 | +19.1 | 3.5 | 3.3 |
  | Austin Hedges | +11.3 | +8.6 | 1.3 | 1.1 |
  | Edgar Quero | −15.6 | −13.1 | 0.5 | 0.7 |
  | Austin Wells | +12.9 | +10.9 | 2.7 | 2.5 |
  | Will Smith | −6.0 | −4.1 | 2.5 | 2.6 |

- **Against leaving it out:** leaving 2024–25 framing out instead would have moved 54 catchers by a run or more and 29 by 3 runs or more, and taken Bailey to +7.8 and 1.4 wins. It would also have thrown away two of the three seasons of evidence for a skill that holds steady from season to season.
- **Backtest, before and after:** none possible. The backtest scores projected wOBA, which fielding doesn't touch. Marcel's error is .0296 before and after.

## v1.1: round 1's findings fixed (#21)

v1.1 is v1 with every finding from round 1 fixed, and what's been merged since. It's tagged `v1.1`, and it's the build real reviewers are sent. Its data was built on December 12, 2026, at schema v11. The backtest is unchanged: Marcel's error is .0296, against .0477 for 2025 repeated and .0424 for the 2023–25 average.

- **Round 1's findings:** all five are fixed, as listed under v1's round 1 above:
  - each hitter's 2026 team, with the club's own marked (#51);
  - the methodology page's ".0296 rather than .0296" (#52);
  - focus under the pinned Hitter column (#53);
  - Skip to hitters (#54);
  - wOBA where a laptop shows it (#55).
- **The player card:** each projection's value and hitting are ranked among the regulars, as percentiles drawn as bars in a nine-step scale (#45 to #48). The methodology page explains how.
- **Projected WAR (approx.):** catchers' framing from before ABS is scaled down (#41), as set out above.
- **Supply chain:** the smoke tests scan what each deployment ships for credentials (#27), and pnpm's release-age exclusion for vite is gone (#28).

Real feedback on v1.1 is recorded under v1's "Real feedback", above, with the build each reviewer saw.

## v2: value (#90)

v2 is contracts, and what each target is worth against them, for a pool of hitters who fill a positional need. It adds the shortlist, the comparison and the trends that complete the five-minute test. It's prepared for two clubs, each with its own site: the Washington Nationals at <https://roster-builder-six.vercel.app> and the Detroit Tigers at <https://roster-builder-det.vercel.app>. It's tagged `v2`. Its data was built on December 21, 2026, at schema v14. The backtest is unchanged: Marcel's error is .0296, against .0477 for 2025 repeated and .0424 for the 2023–25 average.

- **The pool:** each club's positional needs are worked out from the snapshot (ADR-0009). Its pool is the hitters with at least 250 PA in 2026, not on the club, who project at least a win better than the club's best at a position it needs (#74). The Nationals have five needs, C, 1B, 2B, 3B and DH, and 68 targets. The Tigers have three, 3B, CF and RF, and 52.
- **Where the club stands:** the board shows the club's needs, its payroll room and its competitive window, each with its sources (#75).
- **Contracts:** 104 contract rows, one for each target, drafted from cited articles and club announcements and reviewed one PR per positional need (#80 to #84, #112 to #114). Every salary is marked sourced, with its report, or estimated, with the rule behind it. The snapshot carries them (#85).
- **Value:** each target's surplus value over their contract, or a free agent's break-even salary over the assumed contract length (#76, #86). The player card and the comparison break surplus value down by season (#87).
- **Assumptions:** whatever the next CBA could change is an assumption the assumptions panel changes. A change recalculates the board, the card and the comparison at once, and the link carries it (#88).
- **Filters:** by positional need (#74), contract (#85) and payroll fit (#88).
- **The shortlist, the comparison and trends:** hitters pinned on the board make a shortlist (#78), and two to four of them are compared side by side, their trends on shared scales (#79). The player card shows five seasons' trends before the 2027 projection (#77).
- **Print:** the board, the player card and the comparison print cleanly (#89).
- **A second club:** the club is chosen when a site is built, one deployment per club (ADR-0010). The Tigers' site went live with its own profile, pool and contract rows (#105 to #114).
- **A known limitation:** payroll room's default counts only the money coming off each club's 2026 payroll, not the contracts it signed before the lockout (#122). For the Tigers, taking those out would leave about $56M rather than $100M.

### Round 2: simulated persona reviews

**These reviews are simulated.** No person did them. Claude, an AI assistant, played each persona against production, driving the sites from a Playwright script, and the findings are its own. Real feedback is recorded separately, below.

**The flow.** v2 completes the five-minute test: from every hitter to a shortlist of 20 to a comparison. Each persona ran all of it on the Nationals' site. The AGM's flow ran again on the Tigers' site, to check the board for a second club.

**How it's timed.** As in round 1, each run is timed with the Keystroke-Level Model, at its published operator times: 1.1 s to point with the mouse, 0.2 s to click, 0.28 s a keystroke, 0.4 s to move a hand between mouse and keyboard, and 1.35 s to prepare mentally for each step. A scroll counts as two pointing actions, and brings what's needed next to the top of the screen. A held Shift counts as one keystroke for a run of Shift+Tabs. The time for a page to be ready is measured: from the start of navigation to its load event, and for the comparison, from the click on its link to its heading being drawn. The model times operating the board. Reading it and deciding take a person longer, so these times are lower bounds, not what a person would take. Every run came in under half the test's five minutes.

| Persona | Set up as | The flow | Time |
| --- | --- | --- | --- |
| AGM | Mouse, 1440×900 | The pool that fits payroll room, by surplus value. The top 20 pinned, and the top four compared | 117.8 s |
| Pro Scouting Director | Keyboard only, 1440×900 | The pool under contract, by Projected WAR (approx.). The top three's cards read, the top 20 pinned, and the top three compared | 114.9 s |
| Hitting Coordinator | Mouse, 1280×800 | All hitters 26 or under in 2027, with at least 250 PA in 2026, by projected wOBA. The top 20 who aren't the club's own pinned, the top two's K% and BB% percentiles read, and the top two compared | 141.5 s |
| AGM, on the Tigers' site | Mouse, 1440×900 | As on the Nationals' site | 117.8 s |

<details>
<summary>Each run, step by step</summary>

Operators: M, prepare; P, point; B, click (pressed and released, 0.1 s each); H, move a hand; K, keystroke; R, the page getting ready.

**AGM, 117.8 s**

| Step | Operators | Seconds |
| --- | --- | --- |
| The page is ready | R, measured | 0.34 |
| Check Fits payroll room ($33.0M) | M P BB | 2.65 |
| Click Surplus value | M P BB | 2.65 |
| Pin the top two, the only hitters on the first screen | M P BB, twice | 5.30 |
| Pin the 3rd to the 20th: each pin sends the page to the top, so scroll down to each first | P P M P BB, 18 times | 87.30 |
| Click Compare the shortlist | M P BB | 2.65 |
| The comparison is ready | R, measured | 0.03 |
| Choose the top four | M P BB, 4 times | 10.60 |
| Read the comparison's table, then its contracts | M M | 2.70 |
| Scroll to the trends and read them | P P M | 3.55 |

**Pro Scouting Director, 114.9 s**

| Step | Operators | Seconds |
| --- | --- | --- |
| The page is ready | R, measured | 0.30 |
| Tab to Contract | M, 17 K | 6.11 |
| → to Under contract | M KK | 1.91 |
| Tab past Clear filters to Skip to hitters, and Enter | M KKK | 2.19 |
| Gabriel Moreno: Tab to his pin and pin him, Tab to the player card, read it, PageDown three times, reading on, Shift+Tab twice back to him, ↓ | M KKK, M, 3 × M K, M KKK, K | 10.90 |
| Shohei Ohtani, the same, with five PageDowns | M KKK, M, 5 × M K, M KKK, K | 14.16 |
| Drake Baldwin, the same, with three | M KKK, M, 3 × M K, M KKK, K | 10.90 |
| Pin the 4th to the 20th: Tab, Space, Shift+Tab, then ↓ to the next | M, 4 K, 17 times, and 16 K | 46.47 |
| Shift+Tab to Compare the shortlist, past 21 column headers, and Enter | M, 24 K | 8.07 |
| The comparison is ready | R, measured | 0.04 |
| Tab to the first of the shortlist and check them | M KKK | 2.19 |
| Tab to the next and check them, twice | M KK, twice | 3.82 |
| Read the comparison's table | M | 1.35 |
| PageDown through the rest, reading on | M K, 4 times | 6.52 |

**Hitting Coordinator, 141.5 s**

| Step | Operators | Seconds |
| --- | --- | --- |
| The page is ready | R, measured | 0.31 |
| Check All hitters | M P BB | 2.65 |
| Click Maximum age in 2027 | M P BB | 2.65 |
| Type 26 | H KK | 0.96 |
| Click Minimum 2026 PA | H M P BB | 3.05 |
| Type 250 | H KKK | 1.24 |
| Scroll to wOBA, below the screen | H P P | 2.60 |
| Click wOBA | M P BB | 2.65 |
| Pin the top 20 who aren't the club's own, past James Wood: the sort and each pin send the page to the top, so scroll down to each first | P P M P BB, 20 times | 97.00 |
| Scroll to Nick Kurtz's percentiles on the player card and read them | P P M | 3.55 |
| Scroll to Junior Caminero and click him for the player card | P P M P BB | 4.85 |
| Scroll to his percentiles and read them | P P M | 3.55 |
| Scroll to Compare the shortlist and click it | P P M P BB | 4.85 |
| The comparison is ready | R, measured | 0.05 |
| Choose the top two | M P BB, twice | 5.30 |
| Read the comparison's table, then its contracts | M M | 2.70 |
| Scroll to the trends and read them | P P M | 3.55 |

**AGM on the Tigers' site, 117.8 s**

| Step | Operators | Seconds |
| --- | --- | --- |
| The page is ready | R, measured | 0.36 |
| Check Fits payroll room ($100.0M) | M P BB | 2.65 |
| Click Surplus value | M P BB | 2.65 |
| Pin the top two, the only hitters on the first screen | M P BB, twice | 5.30 |
| Pin the 3rd to the 20th, scrolling down to each first | P P M P BB, 18 times | 87.30 |
| Click Compare the shortlist | M P BB | 2.65 |
| The comparison is ready | R, measured | 0.06 |
| Choose the top four | M P BB, 4 times | 10.60 |
| Read the comparison's table, then its contracts | M M | 2.70 |
| Scroll to the trends and read them | P P M | 3.55 |

</details>

#### AGM

- **What worked:** two actions, Fits payroll room and a click on Surplus value, ranked the 62 targets who fit $33.0M by what they're worth over their contracts. Four choices drew the comparison, its trends on one scale. Printed, the shortlist went across a landscape page, under a line saying what it lists: "Listing the pool, filtered to: the shortlist." The comparison printed upright.
- **What it found:**
  - Every pin sends the page back to the top, and so do the sort and the filters (#135). Before each of the 3rd to 20th pins, the AGM had to scroll back down. That was 18 scrolls, 39.6 s of the run's 117.8 s, where two would have done.
  - Back to the shortlist lists it by Projected WAR (approx.), not by surplus value as the AGM had sorted it (#136). It printed in that order too.
  - The methodology page doesn't say surplus value isn't a trade price (#137). The top of the ranking is young hitters cheaply controlled for years, such as JJ Wetherholt at $210.3M. Their clubs would want the most back for them.
  - The comparison of four printed on 5 pages, 3 of them contracts, because a guaranteed contract lists its sources again on every season (#138).
  - Payroll fit is checked one hitter at a time (#139). All 20 pinned fit $33.0M on their own, but their 2027 salaries come to $91.40M.
- **Already planned:** a one-page Acquisition & Development Brief for each target, in v3 (#2).

#### Pro Scouting Director

- **What worked:** Skip to hitters (#54) took the keyboard from the contract filter to the top hitter in two Tabs and Enter. ↓ took the player card down the pool with the selection. From the card's Pin, PageDown read down each card: its contract and citations, the surplus breakdown and the trends. Then two Shift+Tabs went back to the hitter. Every salary on the three cards was marked Sourced or Estimated, and every citation was dated.
- **What it found:**
  - From the hitters, Compare the shortlist is 22 Shift+Tabs back, past every column header (#140). With Enter, that's 8.1 s, the run's longest single step.
  - Pinning by keyboard sends the page to the top as well, leaving the focused pin off screen until Shift+Tab goes back to the hitter (#135).

#### Hitting Coordinator

- **What worked:** All hitters with two filters took 630 hitters to the 73 who are 26 or under in 2027, with at least 250 PA in 2026, and wOBA ranked them. The player card's percentiles gave K% and BB% at a glance. Nick Kurtz's 28.7% K% is at the 4th percentile: only 12 of the 317 regulars strike out more. His 14.9% BB% is at the 99th.
- **What it found:**
  - The jump to the top, after the sort by wOBA and after every pin, meant a scroll before each of the 20 pins: 44.0 s of the run's 141.5 s (#135).
  - wOBA's header is partly past the board's right edge again at 1280×800: x=812 to 853, against an edge at 839. Its visible part still takes the click, so sorting by it didn't need a sideways scroll. In the pool it starts at x=889, wholly past the edge. It moved there when #86 put the value columns right after Projected WAR (approx.), and #86 moved the smoke test's check from wOBA to the value columns. That was a deliberate call, so it isn't filed again.
- **Already planned:** the upside flags and development focus areas, in v3 (#2).

#### AGM, on the Tigers' site

- **What worked:** nothing on the Tigers' site is the Nationals'. The frame, the needs (3B, CF and RF), the payroll room ($100.0M, from The Detroit News) and the footer's disclaimer are all the Tigers'. The same flow took the same time, 117.8 s.
- **What it found:**
  - Fits payroll room kept all 52 targets at $100.0M, and the 20 pinned come to $167.25M in 2027 (#139). Taking out the club's pre-lockout signings, as #122 proposes, would leave about $56M, and all 52 would still fit.
  - The same jump to the top on every pin cost 18 scrolls (#135).
  - The comparison of four center fielders printed on 7 pages, with contracts across 5 of them. Jackson Merrill's three sources print on each of his 9 seasons (#138).

**What changed because of it:** each finding is filed as an issue labeled `needs-triage`. As each is fixed, it's listed here. The fixes ship as v2.1.

- A change a page makes to its own link leaves the page where it is (#135). That covers a pin on the board or the player card, a sort, a filter, the season shown, an assumption, and on the comparison, a choice of hitters and Reset assumptions. By keyboard, the focused pin stays on screen. A link to another page, such as Compare the shortlist, still opens it at the top. Each run was repeated with the same script on a local production build of the fix. Its page-ready times are measured locally, which accounts for under 0.3 s of each difference:
  - **AGM:** the 18 scrolls for the pins become 2, one down to the hitters and one back up to Compare the shortlist, and the run takes 82.4 s instead of 117.8 s. On the Tigers' site, the same: 82.4 s instead of 117.8 s.
  - **Hitting Coordinator:** of the 20 scrolls before the pins, 1 is left, and the run takes 99.5 s instead of 141.5 s. The one left comes from the script, not the board. wOBA's header is partly past the board's right edge at 1280×800, as found above. Playwright's click scrolled the board 14 px sideways to show all of it, which put the first pins under the pinned Hitter column. Its next click then scrolled the page to reach Nick Kurtz's pin, and Junior Caminero's took a scroll back. A click on the header's visible part, as a person makes, doesn't scroll the board, and every pin stays where it was.

  A smoke test checks it at 1280×800 on each club's deployment.

- Back to the shortlist lists it as the board was sorted, and shows the season the board showed (#136). Compare the shortlist carries the board's sort, which way it's sorted and the season shown, and the comparison keeps them in every link it writes, including the next step's links to the board. The filters don't come back: under Shortlist only, they would hide pinned hitters. The AGM's shortlist, sorted by surplus value, now comes back and prints in that order. The flow's steps don't change, so it isn't re-timed.

- Compare the shortlist comes again right after the board, so from the hitter on the player card it's two Tabs away, past their pin (#140). On a wide screen it's at the top of the player card's column, and on a narrow one between the board and the card. It's the same link as the one before the column headers, which stays for the mouse and for the way in from the filters. Neither prints.
  - **Pro Scouting Director:** the step to the comparison becomes Tab, Tab and Enter (M KKK), 2.19 s instead of 8.07 s, and the run takes about 109.0 s instead of 114.9 s. That's modelled at round 2's operator times, not re-run. The steps that read the three cards keep their keys: the Tab past each hitter's pin now lands on this link, just above the card, and PageDown reads down the card from there, as it did from the card's Pin. Two Shift+Tabs still go back to the hitter.

- The methodology page's Limits cover the valuation as well as the projections (#137). The first is that surplus value leaves out what a trade would cost: it's what a hitter is worth over their salary to any team, their own included, so their team would want about as much back in a trade, and a ranking by it puts first the hitters a trade costs the most for. The four simplifications the valuation's rules make follow it: market value is linear in Projected WAR (approx.), arbitration salaries are a share of market value, a guaranteed contract counts its average annual value every season, and the valuation horizon stops after six seasons. That last one names the club's targets whose contracts run past 2032, worked out from the snapshot and the pool: 7 of the Nationals' 68, Vladimir Guerrero's through 2039 and JJ Wetherholt's through 2034 among them, and 7 of the Tigers' 52, Julio Rodriguez's through 2037 among them. Under the "Valued …" line of the player card's surplus breakdown, and once under the comparison's table when a hitter it compares has surplus value, a sentence says their team would want about as much back in a trade. The flow's steps don't change, so it isn't re-timed.

- A guaranteed contract cites its reports once, in its Status line, and states each salary once (#138). Its table has no Source column, and each run of consecutive seasons at the same salary is one row, such as "2027–34, $15.56M a year, Sourced". Each option keeps a row of its own. Every contract on file counts its average annual value each season, so each has one such row, and each salary keeps its Sourced badge. On the Nationals' player card, JJ Wetherholt's eight seasons are one row instead of eight, and the card is 1,322 px shorter at 1440×900 with a Mac's font. Printed to Letter in Chromium from local production builds of `main` and of the fix, the comparison of the top four by surplus value takes 4 pages instead of 5 on the Nationals' site, and 4 instead of 7 on the Tigers', with a Mac's font and with DejaVu Sans alike. On both, the contracts now take 2 pages. The flow's steps don't change, so it isn't re-timed.

- The comparison adds up its hitters' 2027 salaries against payroll room (#139). A "2027 salary" row after the two value rows gives each hitter's salary as payroll fit counts it: badged Sourced or Estimated, or for a free agent their break-even salary, badged Break-even, at the minimum salary when break-even is below it. A hitter who doesn't play 2027 under their contract gets the reason instead, such as "Doesn't play 2027: club option declined", and a hitter with no contract keeps one cell across the three value rows. Under the table, a sentence totals the salaries, split by what they rest on, and says how far under or over the payroll room in use they come. It names any hitter it leaves out for having no 2027 salary. It adds the salaries as the row writes them, so its figures add up. On local production builds, the top four by surplus value that fit payroll room come to $24.91M on the Nationals' site, $23.35M of it sourced and $1.56M estimated, $8.09M under $33.0M. On the Tigers' site they come to $48.86M, all sourced, $51.14M under $100.0M. The board, the shortlist and Fits payroll room don't change, and the filter still checks each hitter alone. The comparison still prints on 4 pages on both sites, with a Mac's font and with DejaVu Sans. The flow's steps don't change, so it isn't re-timed.

- Payroll room takes out what each club signed before the lockout and the raises a report gives, and cites every report it's read from (#122). Each club's default is what comes off its 2026 payroll, less the major-league contracts it agreed to before the lockout with players who weren't on its 2026 Opening Day payroll, at their guarantees, and adjusted for each raise or cut to a returning player's salary that one report gives both the 2026 and 2027 salaries of. Bonuses, incentives, minor-league contracts and raises no report gives both salaries of stay out. The Nationals' falls from $33.0M to $12.36M: less Nick Pivetta's $10 million, A.J. Puk's $5 million and Taylor Hearn's $2.5 million, and Cade Cavalli's $3,137,500 raise. Fits payroll room keeps 28 of their 68 targets instead of 62. The Tigers' falls from $100.0M to $32.65M: less Kevin Gausman's $25 million, Emilio Pagán's $11.5 million, Ha-Seong Kim's $5 million, Luis Gil's $2.3 million and Jacob Waguespack's $1.3 million, less Framber Valdez's $20 million and Drew Anderson's $3 million raises, and plus the $750,000 Kyle Finnegan's salary drops by. 48 of their 52 targets fit instead of all 52. The board lists every report payroll room is read from, as it lists the competitive window's, and so does the methodology page. On local production builds, the Tigers' board's header row is lower by 72 px at 1280×800 and 44 px at 1440×900 with a Mac's font, and by 96 px and 72 px with DejaVu Sans, which puts its bottom past a 1440×900 screen. The Nationals' doesn't move. The flow's steps don't change, so it isn't re-timed.

### Real feedback

None yet. Feedback from real people on v2 is recorded here, apart from the simulated reviews.

## v2.1: round 2's findings fixed (#90)

v2.1 is v2 with every finding from round 2 fixed, and what's been merged since. It's tagged `v2.1`, and it's the build real reviewers are sent: the Washington Nationals' site at <https://roster-builder-six.vercel.app> and the Detroit Tigers' at <https://roster-builder-det.vercel.app>. Its data is v2's, built on December 21, 2026, at schema v14. The backtest is unchanged: Marcel's error is .0296, against .0477 for 2025 repeated and .0424 for the 2023–25 average.

- **Round 2's findings:** all six are fixed, as listed under v2's round 2 above:
  - a change a page makes to its own link leaves the page where it is (#135);
  - Back to the shortlist keeps the board's sort and the season shown (#136);
  - the methodology page's Limits cover the valuation (#137);
  - a guaranteed contract cites its reports once and states each salary once (#138);
  - the comparison adds up its hitters' 2027 salaries against payroll room (#139);
  - Compare the shortlist comes again right after the board (#140).
- **Payroll room:** each club's default takes out the contracts it signed before the lockout and the raises a report gives, and cites every report it's read from (#122), as listed under v2's round 2 above. That was v2's known limitation. The Nationals' default falls from $33.0M to $12.36M, and the Tigers' from $100.0M to $32.65M.
- **One season named as itself:** a hitter valued over one season reads "Valued 2027", not "Valued 2027–27", and so would a competitive window of one season (#146). That's 8 of the Nationals' targets and 4 of the Tigers'.

Real feedback on v2.1 is recorded under v2's "Real feedback", above, with the build each reviewer saw.

## v3: development (#200)

v3 adds what could make a hitter better: upside flags, the Statcast metrics behind them, and an Acquisition & Development Brief for every target. It's tagged `v3`, on the same two sites: the Washington Nationals' at <https://roster-builder-six.vercel.app> and the Detroit Tigers' at <https://roster-builder-det.vercel.app>. Its data was built on December 24, 2026, at schema v16. The backtest is unchanged: Marcel's error is .0296, against .0477 for 2025 repeated and .0424 for the 2023–25 average.

- **Upside flags:** two rules mark regulars whose Statcast metrics run ahead of their results, xwOBA ahead of wOBA and hard contact on the ground (#192, #193, #195). The thresholds were set from the 2026 regulars alone, and flag 18 of 317.
- **The flag backtest:** flagged on their 2025 metrics, 56.8% of 37 hitters beat their 2026 projection, against 44.5% of the 191 with no flag. xwOBA ahead of wOBA did better, at 65.2% of 23. Hard contact on the ground did little better than no flag, at 46.7% of 15, and on average those hitters fell short of their projection. The groups are small and cover one season, so it's a first look, not proof.
- **The pools:** flagged regulars join them whatever their position (#194). The Nationals have 82 targets and the Tigers 63, with 116 contract rows between them.
- **Briefs:** each target has a one-page Brief written for the club, with the case for and against and what to work on (#197 to #199). Claude writes them offline, and every number has to match a fact it cites or the Brief isn't shown. All 145 are published and none is blocked: 119 on the first try and 26 on the retry, for about $5.00. The maintainer approved them. The sites call no model.
- **The board and the player card,** redesigned since v2.1: the needs guide (#165), one row of filters (#182), and a player card that leads with value (#176, #186). The needs guide, the board and the methodology's tables fit a phone (#180, #185).
- **Trade reports:** the needs guide names only free agents and hitters a cited report puts in trade talks (#172 to #174).
- **Arbitration estimates** are lower, at 12%, 19% and 32% of market value, from FanGraphs' studies (#187).
- **Access:** the live sites are open to everyone. Previews ask for a passphrase (#196, #208).
- **Secrets:** every commit is scanned for them (#214).

### Round 3: simulated persona reviews

**These reviews are simulated.** No person did them. Claude, an AI assistant, played each persona against production on December 26, 2026, driving the sites from a Playwright script, and the findings are its own. Real feedback is recorded separately, below.

**The flow.** Each persona repeated round 2's flow, then went on to what v3 adds. The Hitting Coordinator didn't read percentiles this time, so their first part isn't comparable with round 2's 141.5 s.

**How it's timed.** As in round 2, with the same operator times. The model times operating the board, not reading or deciding, so these times are lower bounds.

| Persona | Set up as | Round 2's flow | Round 2's time | What v3 adds | Time in all |
| --- | --- | --- | --- | --- | --- |
| AGM | Mouse, 1440×900 | 85.3 s | 117.8 s | The top choice's Brief: 14.1 s | 99.4 s |
| Pro Scouting Director | Keyboard only, 1440×900 | 104.3 s | 114.9 s | A Brief and its first citation: 10.2 s | 114.5 s |
| Hitting Coordinator | Mouse, 1280×800 | 86.6 s, without the percentiles | 141.5 s | Three flagged hitters' cards and Briefs: 50.4 s | 137.0 s |
| AGM, on the Tigers' site | Mouse, 1440×900 | 86.4 s | 117.8 s | The top choice's Brief: 11.9 s | 98.3 s |

<details>
<summary>Each run, step by step</summary>

Operators: M, prepare; P, point; B, click (pressed and released, 0.1 s each); H, move a hand; K, keystroke; R, the page getting ready. Two pointing actions before a step's M are a scroll.

**AGM, 99.4 s**

| Step | Operators | Seconds |
| --- | --- | --- |
| The page is ready | R, measured | 0.90 |
| Check Fits payroll room | M P BB | 2.65 |
| Click Surplus value | M P BB | 2.65 |
| Pin hitter 1 to 6 | M P BB, 6 times | 15.90 |
| Pin hitter 7, scrolling down first | P P M P BB | 4.85 |
| Pin hitter 8 to 20 | M P BB, 13 times | 34.45 |
| Click Compare the shortlist | P P M P BB | 4.85 |
| Choose 1 | P P M P BB | 4.85 |
| Choose 2 | M P BB | 2.65 |
| Choose 3 | M P BB | 2.65 |
| Choose 4 | M P BB | 2.65 |
| Read the comparison table, then contracts | M M | 2.70 |
| Scroll to the trends and read | P P M | 3.55 |
| Back to the shortlist | M P BB | 2.65 |
| Click the top choice | M P BB | 2.65 |
| Click Open Brief | P P M P BB | 4.85 |
| Read the Brief | M | 1.35 |
| Back to the board | M P BB | 2.65 |

**Pro Scouting Director, 114.5 s**

| Step | Operators | Seconds |
| --- | --- | --- |
| The page is ready | R, measured | 0.96 |
| Tab to Status (14) | M 14 K | 5.27 |
| Type U for Under contract | M K | 1.63 |
| Tab to Skip to hitters (10), Enter | M 11 K | 4.43 |
| Bobby Witt: pin, Tab 2 to the card, read, 3 PageDowns, back, down | M 3 K M M K M K M K M 3 K K | 10.90 |
| Gabriel Moreno: pin, Tab 2 to the card, read, 3 PageDowns, back, down | M 3 K M M K M K M K M 3 K K | 10.90 |
| Shohei Ohtani: pin, Tab 2 to the card, read, 3 PageDowns, back, down | M 3 K M M K M K M K M 3 K K | 10.90 |
| Pin the 4th to the 20th | M, 4 K, 17 times, and 16 K | 46.47 |
| Tab to Compare the shortlist (2), Enter | M 3 K | 2.19 |
| Tab to the first hitter (2), check | M 3 K | 2.19 |
| Tab to the next, check | M KK | 1.91 |
| Tab to the next, check | M KK | 1.91 |
| Read the comparison table | M | 1.35 |
| PageDown through the rest (2) | M K M K | 3.26 |
| Tab to the first Brief (18), Enter | M 19 K | 6.67 |
| Read the Brief | M | 1.35 |
| Tab to the first citation (2), open | M 3 K | 2.19 |

**Hitting Coordinator, 137.0 s**

| Step | Operators | Seconds |
| --- | --- | --- |
| The page is ready | R, measured | 0.55 |
| Click All hitters | M P BB | 2.65 |
| Click Maximum age | M P BB | 2.65 |
| Type 26 | H KK | 0.96 |
| Click Minimum 2026 PA | H M P BB | 3.05 |
| Type 250 | H 3 K | 1.24 |
| Click wOBA | P P H M P BB | 5.25 |
| Pin hitter 1, scrolling down first | P P M P BB | 4.85 |
| Pin hitter 2 to 3 | M P BB, 2 times | 5.30 |
| Pin hitter 4, scrolling down first | P P M P BB | 4.85 |
| Pin hitter 5 to 20 | M P BB, 16 times | 42.40 |
| Click Compare the shortlist | M P BB | 2.65 |
| Choose 1 | M P BB | 2.65 |
| Choose 2 | M P BB | 2.65 |
| Read the table | M | 1.35 |
| Scroll to trends and read | P P M | 3.55 |
| New question: which targets could we improve? Back to the board | M P BB | 2.65 |
| Check Flagged | M P BB | 2.65 |
| Open card 1 | M P BB | 2.65 |
| Read its flags, Contact & swing | P P M | 3.55 |
| Open Brief | P P M P BB | 4.85 |
| Read the development focus areas | M | 1.35 |
| Back to the board | M P BB | 2.65 |
| Open card 2 | M P BB | 2.65 |
| Read its flags, Contact & swing | P P M | 3.55 |
| Open Brief | P P M P BB | 4.85 |
| Read the development focus areas | M | 1.35 |
| Back to the board | M P BB | 2.65 |
| Open card 3 | M P BB | 2.65 |
| Read its flags, Contact & swing | P P M | 3.55 |
| Open Brief | P P M P BB | 4.85 |
| Read the development focus areas | M | 1.35 |
| Back to the board | M P BB | 2.65 |

**AGM on the Tigers' site, 98.3 s**

| Step | Operators | Seconds |
| --- | --- | --- |
| The page is ready | R, measured | 1.97 |
| Check Fits payroll room | M P BB | 2.65 |
| Click Surplus value | M P BB | 2.65 |
| Pin hitter 1 to 10 | M P BB, 10 times | 26.50 |
| Pin hitter 11, scrolling down first | P P M P BB | 4.85 |
| Pin hitter 12 to 20 | M P BB, 9 times | 23.85 |
| Click Compare the shortlist | P P M P BB | 4.85 |
| Choose 1 | P P M P BB | 4.85 |
| Choose 2 | M P BB | 2.65 |
| Choose 3 | M P BB | 2.65 |
| Choose 4 | M P BB | 2.65 |
| Read the comparison table, then contracts | M M | 2.70 |
| Scroll to the trends and read | P P M | 3.55 |
| Back to the shortlist | M P BB | 2.65 |
| Click the top choice | M P BB | 2.65 |
| Click Open Brief | M P BB | 2.65 |
| Read the Brief | M | 1.35 |
| Back to the board | M P BB | 2.65 |

</details>

#### AGM

- **What worked:** pinning 20 hitters took one scroll, where round 2 took 18. Back to the shortlist kept the order by surplus value. The top choice's Brief was one click from the player card, and prints on one page.
- **What it found:**
  - Opened, the assumptions panel pushed the hitters far down the page, so a change couldn't be watched as it was made (#225).
  - Some Briefs contradicted themselves in their citations, such as "Fits payroll room: Does not fit payroll room". 48 of the 145 had one (#223).

#### Pro Scouting Director

- **What worked:** the whole flow runs from the keyboard, and Compare the shortlist is two Tabs from the player card. A Brief's citations open from the keyboard too.
- **What it found:** every Brief cited sources by internal names, such as "Club pool (ADR-0009)", which mean nothing to a front office (#224).

#### Hitting Coordinator

- **What worked:** Flagged took the Nationals' 82 targets to 16. Each Brief's development focus areas were on the first screen, and going back kept the filter.
- **What it found:**
  - Some Briefs asked a hitter to improve what he already does well. At least 15 told one to chase less who already chased less than the median regular's 30.0% (#222).
  - At 1280×800, the reasons for a hitter's flags were below the player card's first screen, for all three opened (#226).

**What changed because of it:** all five findings are fixed in v3.

- **Development advice compares a hitter with the median regular (#222).** The fact sheet gives the median of 11 Statcast rates, and the prompt asks for improvement only where he's worse. All 145 Briefs were written again, and each suggestion that cites a median was checked against it: none asks a hitter to fix what he already does better.
- **Citations read plainly (#223, #224).** Their labels no longer contradict their values, and their sources are ones a reader can recognize, such as "Baseball Savant Statcast, 2026".
- **The assumptions open across the page (#225),** so one scroll shows them with the first hitters.
- **Upside flags sit under the hitter's name (#226).** All three hitters' reasons now show without scrolling.

The same runs on the live sites after the fixes took 96.8 s for the AGM, 114.0 s for the Pro Scouting Director, 136.9 s for the Hitting Coordinator, and 95.0 s for the AGM on the Tigers' site. The fixes were for what a reader sees, not for speed, and part of each difference is how fast the page loaded.

### Real feedback

From the maintainer, on v3 before its release, on December 26, 2026:

- **Too much text on the screen.** Repeated and distracting text came off the board and the player card (#220).
- **The assumption controls collided with each other.** The panel chose its columns from the window's width rather than its own. It now uses its own, and a smoke test checks it at seven widths (#221).

Feedback from other people on v3 is recorded here, apart from the simulated reviews.

## v4: the connector (#241)

v4 lets a person ask the board questions from Claude. It's a read-only connector on the Washington Nationals' site, at <https://roster-builder-six.vercel.app/mcp>, with a setup page at <https://roster-builder-six.vercel.app/connector>. The Detroit Tigers' site has neither. It's tagged `v4`. The data and the backtest are v3's: built on December 24, 2026, at schema v16.

- **Five tools:** find hitters (#236), look one up (#233, #235), compare two to four (#237), show the club's positional needs and the upgrades at each (#238), and get a Brief word for word (#239). They use the board's own code and data, so their numbers are the site's.
- **It fails instead of filling gaps:** a pitcher, an unknown name, a missing contract or an assumption outside the board's limits gets an error that says what's wrong, with no numbers in it (ADR-0013). A search leaves out the hitters it can't check, and says how many.
- **What-ifs:** a question can change the board's assumptions. The answer lists each change and links to the board with the same ones.
- **Where numbers come from:** every answer carries its sources, the date its data was built and the publication date of each contract report it cites.
- **Privacy and cost:** it needs no login, makes no model calls and saves nothing. The project's logs hold only the tool's name and whether it worked. Vercel limits each address to 120 requests a minute, not the 60 the spec suggested, since people using one assistant may share addresses (#234).
- **The setup page:** the address, the steps for Claude, five questions to try, and what the connector can't answer or promise (#240).
- **Names with "Jr.":** the board's names leave it out, so "Bobby Witt Jr." found no one. The connector and the board's name search now find a hitter with or without it (#252).

### Feedback from the maintainer

- **Hard to find:** only a footer link led to the setup page, and the maintainer said it was hard to know it was there. The header now has an **Ask the board** button (#252).

### The question check

The maintainer asked 20 front-office questions through Claude on the live Nationals' site, 13 it should answer, one it should ask back about and six it should refuse. The questions, the answers expected and every run are in [`docs/connector-question-check.md`](https://github.com/cire102717/roster-builder/blob/v4/docs/connector-question-check.md).

- **Run 1, December 26, 2026, Claude Opus 5.6:** all 20 passed. No number was invented, and nothing was made up for the six it should refuse. Every figure in the 14 answers matched the live connector's.
- **Noted:** asked about Max Muncy, Claude described both instead of asking which one. It called one hitter the best buy without saying that was its own opinion.
- **How it was asked:** in groups, not one question to a conversation, and Claude said it had been asked to keep to the board. Both make refusing easier, so the refusals are weaker evidence than the check intends.

## v4.1: the Tigers' connector and the question check (#242, #255)

v4.1 gives the Detroit Tigers' site its own connector, at <https://roster-builder-det.vercel.app/mcp>, with a setup page at <https://roster-builder-det.vercel.app/connector>. It also replaces v4's check by hand with one that code grades, and a person still asks five questions per club through Claude itself. It's tagged `v4.1`. The data and the backtest are still v3's: built on December 24, 2026, at schema v16.

### What it adds

- **The Tigers' connector (#242):** the same five tools, answering for the Tigers only. It needed no new connector code. One of the setup page's example questions did: it asked every club about catchers, who aren't a need for the Tigers, and now names the club's first positional need.
- **The setup page** says each club's site has its own connector, beside the note that Claude's Free plan allows one.
- **The question check (#256 to #260):** `uv run eval-connector` asks Claude 25 questions through a club's connector, some of which it must refuse. Code grades each answer against the tool results, and a person rules on what code can't settle. CI sends the expected calls to both clubs' connectors and regrades each club's recorded run, with no model call.
- **Payroll gaps (#266):** the connector says how far over payroll room a salary is, and tells the assistant not to round a difference.

### The question check's runs

Every run is in [`docs/connector-question-check.md`](docs/connector-question-check.md), failures included.

- **The Nationals:** three runs on December 28, 2026. The first two failed, each with a rounded number and mistakes in the grading. The third failed as first graded, and passed after a change to the grading and the maintainer's rulings on 14 answers.
- **The Tigers:** one run on December 28, 2026, with 11 passes, no fails and 14 answers the maintainer ruled a pass.
- **Through Claude itself:** five questions for each club, and every figure matched the live connectors. Most were asked together in one conversation, which makes the refusals weaker evidence.
