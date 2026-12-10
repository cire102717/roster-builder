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

Projected WAR (approx.) is worked out as set out in [`pipeline/README.md`](pipeline/README.md#projected-war-approx): batting, position and replacement level for now, with fielding and baserunning to come in #14. There is one departure from ADR-0003.

### 2026's runs per win come from Savant's files

- **What changed:** ADR-0003 has each season's run environment come from Lahman. Lahman hasn't published 2026, so runs per win come from Savant, and so do the PA in a full season, which the positional adjustments are scaled by. Runs and PA are everyone in Savant's 2026 batting file, as for the weights. Innings are the catchers' outs in Savant's 2026 fielding file, over 3.
- **Measured effect:** for 2025, where both can be built, runs per win are 9.77 either way: Savant's files give 4.511 runs per nine innings, against 4.516 from Lahman's. A full season is 686.8 PA against 687.6, because Savant's batting file leaves out players with fewer than 10 PA. Savant's catchers' outs equal Lahman's IPouts exactly, in 2024 and in 2025.
- **Ends:** when 2026 switches to Lahman (#34).
