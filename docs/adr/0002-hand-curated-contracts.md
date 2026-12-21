# Contracts are curated by hand, with a cited source for every row

No free source of current contract data can be used without scraping (ADR-0001), so contracts are curated by hand, for the pool only. Claude drafts each row from individual news articles and club announcements, never from Spotrac, Cot's, FanGraphs or Baseball-Reference, and records the source URL. MLB Trade Rumors' reporting may be cited for a contract's terms and a hitter's status, but never its arbitration projections: arbitration salaries come from our own rule. A person checks every row in the PR before it merges. The rows arrive one PR per positional need, with the sentence that supports each row beside its link.

Each row records the hitter's team as of the lockout. Team control is entered by hand, as its last season, because service time can't be derived reliably from public data. Where no report states it, it's estimated as the hitter's debut year in the Chadwick register plus six, and badged as estimated. Pre-arbitration and arbitration salaries are estimated by rule and badged as estimated. Guaranteed seasons count the reported average annual value, because year-by-year breakdowns mostly come from the databases ruled out above.

## Considered options

- **No salaries at all**: gives up surplus value, which is the core of the board.
- **A licensed contract database**: none is available on terms this project can use.
- **Leaving out hitters whose status no report states**: the pool would follow what happened to be reported, not its rules (ADR-0009).

## Consequences

- The pool stays small (about 60–80 hitters). Hitters without a contract row show no surplus value.
- Super Two isn't modeled, so a Super Two hitter's first arbitration year is priced as pre-arbitration.
