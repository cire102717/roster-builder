"""Our own linear weights and wOBA (ADR-0003), derived from each season's league totals.

The weights come from Base Runs, David Smyth's run estimator, in the full version on Tom
Tango's wiki (https://tangotiger.net/wiki_archive/Base_Runs.html), fitted to the league's
actual runs. They're put on the scale of OBP as wOBA is. pipeline/README.md sets out
each step and its sources.
"""

from dataclasses import dataclass

from roster_pipeline.models import LeagueContext, ProjectedLine, SeasonLine, WobaWeights


@dataclass(frozen=True)
class _Event:
    """What one more of an event adds to each part of Base Runs, A x B / (B + C) + D:
    A, the baserunners; B, their advancement, before B's multiplier; C, the outs; and D,
    the runs that need no baserunner."""

    a: float
    b: float
    c: float = 0
    d: float = 0


# B is 1.4 TB - 0.6 H - 3 HR + 0.1 (BB + HBP - IBB) + 0.9 (SB - CS - GIDP), times its
# multiplier. So a single adds 1.4 - 0.6 to it, a double 2 x 1.4 - 0.6, and so on.
_EVENTS = {
    "ubb": _Event(a=1, b=0.1),
    "hbp": _Event(a=1, b=0.1),
    "singles": _Event(a=1, b=0.8),
    "doubles": _Event(a=1, b=2.2),
    "triples": _Event(a=1, b=3.6),
    # The batter scores himself, so a home run is in D, not A.
    "hr": _Event(a=0, b=2.0, d=1),
}
# An out at the plate: one more AB without a hit.
_OUT = _Event(a=0, b=0, c=1)


def league_context(league: SeasonLine) -> LeagueContext:
    """The season's league context, from the league's totals."""
    a = league.h + league.bb + league.hbp - league.hr - 0.5 * league.ibb
    c = league.ab - league.h + league.cs + league.gidp
    d = league.hr
    # B is fitted: it's whatever makes the league's Base Runs its actual runs. The
    # multiplier that gets it from B's sum takes the place of the published 1.1.
    b = (league.r - d) * c / (a - league.r + d)
    multiplier = b / (1.4 * _total_bases(league) - 0.6 * league.h - 3 * league.hr
                      + 0.1 * (league.bb + league.hbp - league.ibb)
                      + 0.9 * (league.sb - league.cs - league.gidp))

    def run_value(event: _Event) -> float:
        """What one more of the event adds to the league's Base Runs: the partial
        derivative, as Tango's wiki gives it."""
        event_b = event.b * multiplier
        return (((b + c) * (a * event_b + b * event.a) - a * b * (event_b + event.c))
                / (b + c) ** 2 + event.d)

    runs_per_out = league.r / c
    # Base Runs values an out with the league's other events held. Against the average,
    # it also uses up one of the league's outs, which are worth its runs per out.
    out = run_value(_OUT) - runs_per_out
    relative = {name: run_value(event) - out for name, event in _EVENTS.items()}
    counts = _event_counts(league)
    # League wOBA is put on the scale of league OBP. Both divide by the same plate
    # appearances, so the scale is the times on base over the runs relative to outs.
    on_base = league.h + league.bb - league.ibb + league.hbp
    scale = on_base / sum(relative[name] * count for name, count in counts.items())
    weights = WobaWeights(**{name: round(value * scale, 3) for name, value in relative.items()})
    return LeagueContext(season=league.season, runs_per_out=round(runs_per_out, 3),
                        woba_scale=round(scale, 3), woba=woba(league, weights),
                        weights=weights)


def woba(line: SeasonLine | ProjectedLine, weights: WobaWeights) -> float:
    """The line's wOBA, to three decimals: its events times their weights, over the PA
    wOBA counts."""
    events = sum(getattr(weights, name) * count for name, count in _event_counts(line).items())
    return round(events / woba_pa(line), 3)


def woba_pa(line: SeasonLine | ProjectedLine) -> float:
    """The PA wOBA counts: AB + BB - IBB + SF + HBP. Intentional walks and sacrifice bunts
    don't count."""
    return line.ab + line.bb - line.ibb + line.sf + line.hbp


def _event_counts(line: SeasonLine | ProjectedLine) -> dict[str, float]:
    """How many of each event wOBA weighs the line has."""
    return {
        "ubb": line.bb - line.ibb,
        "hbp": line.hbp,
        "singles": line.h - line.doubles - line.triples - line.hr,
        "doubles": line.doubles,
        "triples": line.triples,
        "hr": line.hr,
    }


def _total_bases(line: SeasonLine) -> int:
    return line.h + line.doubles + 2 * line.triples + 3 * line.hr
