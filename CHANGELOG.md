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
