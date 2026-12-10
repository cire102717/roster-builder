# Changelog

This file records two kinds of change:
- Every deliberate departure from Marcel as published (ADR-0004), with its backtest results from before and after.
- Every round of feedback and what changed because of it. Simulated persona reviews and real feedback are labeled separately.

## Marcel projections (#10)

Marcel as published is set out in [`pipeline/README.md`](pipeline/README.md#marcel-as-published), with the evidence that it reproduces Tango's own 2012 projections. There are two departures from it.

### 2026's league average comes from Savant's batting file

- **What changed:** Marcel's league average leaves out each season's pitchers. Lahman has no 2026 appearances yet to tell them apart, so 2026's league is everyone in Savant's 2026 batting file. That file only lists players with 10 PA or more. With the universal DH, pitchers hardly bat.
- **Measured effect:** for 2025, where both can be built, the Savant file's league rates are within 0.2% of Lahman's on every stat except SH, which is 0.78% lower.
- **Backtest, before and after:** not run yet. The backtest arrives with #12 (projecting 2026 from 2023–25), and the before and after numbers will be added here then. Before means 2025's league from Lahman, which is Marcel as published. After means 2025's league from Savant's file.

### 2028–32 repeat Marcel's age adjustment

- **What changed:** Marcel projects one season. The glossary's Projection and #2 need 2027 through 2032. Each later season multiplies the season before's rates by the age factor for its age, with PA held at 2027's.
- **Backtest, before and after:** none possible. The backtest scores one projected season, and Marcel as published has no second season to compare against. 2027 itself is unchanged.
