# Trade reports are curated by hand, league-wide, with a cited source for every row

Surplus value peaks on young, team-controlled regulars whose teams have no reason to trade them. Listing the top three targets by surplus value in the needs guide fills it with hitters no club can realistically acquire, drowning out free agents and targets whose teams have actually discussed moving them. At the same time, no public dataset records which hitters teams are open to trading without scraping (ADR-0001), and the board cannot call a hitter "available" or "gettable" on its own judgment.

So trade reports are curated by hand, in a shared `data/trade-reports.json` file alongside `data/contracts.json`, for targets under contract only. Each row records a target's MLBAM ID, their name, a plain-text one-sentence summary of what public reporting says about their team's willingness to move them, and at least one cited report published during the current offseason (on or after October 1 of the snapshot's latest season). The pipeline merges each row onto its hitter in `snapshot.json`, and CI checks every row against `data/trade-reports.schema.json`, the snapshot, and every club's pool.

Sourcing follows ADR-0002's rules plus an evidentiary bar:

- **Permitted sources:** individual news articles, club beat reports, and reputable national or MLB Trade Rumors news summaries citing front-office reporting. Never scraped, and never from Spotrac, Cot's, FanGraphs, Baseball-Reference, or MLB Trade Rumors' arbitration projections.
- **Reporting, not speculation:** a row requires a report that the hitter's team is shopping them, actively listening on offers, open to trading them, or has held trade talks involving them in the current offseason. Columnist "trade ideas", hypothetical proposals, and "five players Team X should target" pieces do not qualify.
- **League-wide, not club-specific:** rows record the selling team's reported stance, never rumors linking a hitter to a specific acquiring club. One shared file serves every club deployment without leaking another club's context (ADR-0010).
- **Human review:** an AI agent may draft rows in a `data:` PR, with the supporting sentence beside each link; a person checks every row against its reports before it merges.

## Considered options

- **Keep every target in the needs guide, ranked by surplus value:** leaves the guide crowded with franchise cornerstones under long control; real feedback found it unhelpful.
- **Filter the whole pool and board to free agents and reported trade targets:** breaks ADR-0009's written upgrade rule, leaves the board thin during a quiet offseason or lockout, and hides hitters an AGM may still want to check or call about.
- **Record club-specific trade rumors inside each club's folder:** splits curation across clubs, leaves many positions empty during a lockout, and turns the board into a rumor tracker tied to whichever club was linked that week.
- **Store trade reports as an optional field inside `data/contracts.json`:** mixes durable contract terms (ADR-0002) with seasonal offseason reporting, muddying diffs on both kinds of PRs.
- **Infer availability from contract status or team record:** substitutes our own judgment for reporting, contradicting the rule against ungrounded claims.

## Consequences

- `data/trade-reports.json` is optional per target: most targets will have no row, and a positional need with neither a free agent nor a reported target says "None reported" in the needs guide rather than falling back to unobtainable targets.
- Absence of a trade report never means a hitter is untouchable — only that no curated current-offseason report says their team is open to trading them. The needs guide, the Methodology page, and the Data & Sources page all state this plainly.
- Trade reports are offseason-scoped: a refresh for a new season clears prior-offseason rows whose citations precede the new cutoff date, enforced by CI.
- The snapshot carries `trade_report` on each hitter (bumping `schema_version` to 15) and remains the app's single committed data source (ADR-0005). Because trade reports are hand-curated summaries linking to news reports, they carry the same non-MLBAM license note as contracts on `/sources`.
- Adding a new club deployment reuses the shared trade reports automatically (ADR-0010), with any new targets in that club's pool checked during its curation PR.
