# Marcel exactly as published, and upside flags as plain rules

Projections use Marcel exactly as Tom Tango published it, including its default treatment of thin histories and its reliability score. Upside flags are simple threshold rules, and each one is shown with the facts that triggered it. We chose these over stronger or combined models for two reasons: every number on the board has to be explainable to the AGM in a sentence, and a published method gives the tests a fixed reference to check against. Both are backtested. CI fails if Marcel ever does worse than the baselines, and the flags' hit rate is published even if it turns out weak.

## Consequences

- Any departure from published Marcel is deliberate: it becomes a changelog entry with backtest results from before and after. Don't "improve" Marcel in passing.
- Flag thresholds live in configuration, so tuning them doesn't change the rules themselves.
