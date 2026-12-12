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
