# Projected WAR is our own approximation

FanGraphs and Baseball-Reference WAR are off-limits (ADR-0001), so we compute Projected WAR (approx.) ourselves:

- batting runs from our own linear weights, scaled to each season's run environment from Lahman
- Savant Fielding Run Value for defense
- Savant baserunning run value, if the export includes it
- the standard positional adjustments
- replacement level at about 20 runs per 600 PA

It's always labeled approximate, and the methodology page documents it.

## Considered options

- **Offense and positional adjustment only**: undervalues hitters whose value is mostly defensive.
- **Linear weights derived from Retrosheet play-by-play from the start**: more v1 work for a small gain. It remains a possible later upgrade, recorded in the changelog if adopted.
