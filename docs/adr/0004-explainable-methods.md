# Marcel exactly as published, and upside flags as plain rules

Projections use Marcel exactly as Tom Tango published it, including its default treatment of thin histories and its reliability score. Upside flags are simple threshold rules, and each one is shown with the facts that triggered it. We chose these over stronger or combined models for two reasons: every number on the board has to be explainable to the AGM in a sentence, and a published method gives the tests a fixed reference to check against. Both are backtested. CI fails if Marcel ever does worse than the baselines, and the flags' hit rate is published even if it turns out weak.

In v3, there are two upside flag rules: (1) xwOBA ahead of wOBA (measured apples-to-apples on Savant's wOBA scale) and (2) hard contact on the ground (high hard-hit rate paired with a high ground-ball rate). Their thresholds are calibrated purely on the 2026 regulars' (250+ PA) feature distribution to flag roughly 15–30 hitters league-wide—never tuned against the 2025→2026 flag backtest outcomes. This replaces the planning round's earlier choice: thresholds set on principle, an allowance of about 40 new pool rows, and a fallback to flagging only at a positional need.

## Consequences

- Any departure from published Marcel is deliberate: it becomes a changelog entry with backtest results from before and after. Don't "improve" Marcel in passing.
- Flag thresholds live in configuration, so tuning them doesn't change the rules themselves, and the snapshot records the active thresholds so the methodology page displays them alongside the 2025→2026 flag backtest.
- Calibrating thresholds on 2026 regulars alone keeps the 2025→2026 flag backtest honest (no peeking at outcomes) while keeping ADR-0009's pool expansion and hand-curated contract workload (ADR-0002) bounded without falling back to positional-need-only flagging.
