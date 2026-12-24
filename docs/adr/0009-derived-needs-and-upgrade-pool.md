# Positional needs are derived from the snapshot, and the pool takes only upgrades and flagged regulars

The pool decides which hitters get a hand-curated contract row (ADR-0002), so it has to follow a written rule rather than a list of names. A position is a positional need when the club's best 2027 Projected WAR (approx.) there is below the median of regulars at that position. A hitter fills that need only as an upgrade: one who projects at least the upgrade margin, 1.0 Projected WAR (approx.), above the club's best there in 2027. Deriving the needs keeps the club profile free of judgments the data can make. It works unchanged for the fake club in tests, and it lets the board show the two figures behind each need. The upgrade margin keeps the pool small enough to curate by hand. At the December 2026 snapshot, the five needs (C, 1B, 2B, 3B and DH) hold about 175 regulars, and the margin cuts them to 68.

## Considered options

- **Needs entered in the club profile**: closer to how a front office works, but it asks the maintainer to stand in for the club's judgment, and the board couldn't explain a need.
- **Every regular at a position of need**: about 175 rows to curate and review by hand.
- **The top N at each position of need**: also a rule, but a fixed count lets in hitters who are no better than the club's incumbent.

## Consequences

- The club's own moves since the 2026 season aren't in the snapshot, so the needs reflect its 2026 roster. The methodology page says so.
- A refresh can move a hitter across the margin. The pool check runs both ways, across every club (ADR-0010): a contract row for a hitter who isn't any club's target fails the build, and so does any club's target with no row. The refresh's diff summary lists each club's rows to add and remove.
- Each club gets its own needs and pool from the same rules and the same snapshot (ADR-0010). A hitter can be one club's target and not another's.
- In v3, a regular who isn't on the club and carries an upside flag joins the pool whatever their position or margin. Flag thresholds are calibrated on 2026 regulars to flag roughly 15–30 hitters league-wide (never on backtest outcomes), keeping hand-curated contract rows bounded without falling back to flagging only at a positional need (ADR-0004).
- A hitter who signed overseas for 2027 can't be acquired, so they're in no pool. A cited contract row of its own kind says so, which keeps the exclusion a written rule and stops a refresh from adding them back.
