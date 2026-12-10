"""Marcel, the projection method Tom Tango published, exactly as published (ADR-0004).

The rules are the ones that reproduce Tango's own published 2012 projections from
Lahman's 2009-11 lines; pipeline/README.md has the evidence.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass

from roster_pipeline.models import ProjectedLine, SeasonLine

# The three seasons before the projected one, most recent first.
WEIGHTS = (5, 4, 3)
# The league average is added in at this many weighted PA, so a hitter with little
# history is pulled most of the way to it.
REGRESSION_PA = 1200
# Hitters improve until this age and decline after it: each rate gains this share for
# every year younger, and loses this share for every year older.
PEAK_AGE = 29
GAIN_PER_YEAR_YOUNGER = 0.006
LOSS_PER_YEAR_OLDER = 0.003
# Stats where more is worse. Aging works the other way on them, so the age factor
# divides them instead.
_WORSE_WITH_MORE = frozenset({"so", "cs", "gidp"})
# Every stat Marcel projects as a rate per PA. AB is worked out instead.
_RATE_STATS = ("r", "h", "doubles", "triples", "hr", "rbi", "sb", "cs", "bb", "so", "ibb",
               "hbp", "sh", "sf", "gidp")


@dataclass(frozen=True)
class MarcelProjection:
    """Marcel's projection of a hitter: each projected season's line, and its reliability,
    how much of it rests on the hitter's own history rather than the league average,
    from 0 to 1."""

    reliability: float
    seasons: list[ProjectedLine]


def project(history: Sequence[SeasonLine], league: Mapping[int, SeasonLine], *,
            birth_year: int, first: int, last: int) -> MarcelProjection:
    """The hitter's projection for each season from `first` through `last`.

    `first` is Marcel's own projection. Each later season repeats Marcel's age
    adjustment on the season before it, with PA held, which Marcel itself doesn't do.

    `history` holds the hitter's lines; only the three seasons before `first` count.
    `league` holds each of those seasons' league totals.
    """
    lines = {line.season: line for line in history}
    weighted = [(weight, lines[season]) for weight, season
                in zip(WEIGHTS, range(first - 1, first - 4, -1)) if season in lines]
    weighted_pa = sum(weight * line.pa for weight, line in weighted)
    latest_league = league[first - 1]
    pa = 0.5 * _pa(lines, first - 1) + 0.1 * _pa(lines, first - 2) + 200
    rates = {}
    for stat in _RATE_STATS:
        own = sum(weight * getattr(line, stat) for weight, line in weighted)
        # The league average for this hitter mixes each season's league rate by the
        # hitter's own weighted PA in that season.
        league_mix = sum(weight * line.pa * _rate(league[line.season], stat)
                         for weight, line in weighted) / weighted_pa
        rate = (own + REGRESSION_PA * league_mix) / (weighted_pa + REGRESSION_PA)
        # Rebaseline: restate the rate against the latest season's league. A stat the
        # league never recorded in those seasons has nothing to restate.
        if league_mix:
            rate *= _rate(latest_league, stat) / league_mix
        rates[stat] = rate
    seasons = []
    for season in range(first, last + 1):
        rates = _aged(rates, season - birth_year)
        seasons.append(_projected_season(season, season - birth_year, pa, rates))
    return MarcelProjection(reliability=round(weighted_pa / (weighted_pa + REGRESSION_PA), 2),
                            seasons=seasons)


def _aged(rates: Mapping[str, float], age: int) -> dict[str, float]:
    """The rates a year on, at `age`."""
    factor = 1 + (PEAK_AGE - age) * (GAIN_PER_YEAR_YOUNGER if age < PEAK_AGE
                                     else LOSS_PER_YEAR_OLDER)
    return {stat: rate / factor if stat in _WORSE_WITH_MORE else rate * factor
            for stat, rate in rates.items()}


def _projected_season(season: int, age: int, pa: float,
                      rates: Mapping[str, float]) -> ProjectedLine:
    """The season's projected line: each rate over the PA, to 2 decimals.

    AB is worked out from the stored values, each rounded whole as Tango's are and as
    the board shows them, so the line adds up.
    """
    counts = {stat: round(rate * pa, 2) for stat, rate in rates.items()}
    stored_pa = round(pa, 2)
    return ProjectedLine(
        season=season,
        age=age,
        pa=stored_pa,
        ab=_whole(stored_pa) - sum(_whole(counts[stat]) for stat in ("bb", "hbp", "sh", "sf")),
        **counts,
    )


def _pa(lines: Mapping[int, SeasonLine], season: int) -> int:
    """The hitter's PA in `season`, or 0 if he didn't play in it."""
    return lines[season].pa if season in lines else 0


def _rate(line: SeasonLine, stat: str) -> float:
    """The stat per PA in that line."""
    return getattr(line, stat) / line.pa


def _whole(value: float) -> int:
    """Rounds as Tango's published projections do, and the board does: a half goes to
    the even number, so 602.5 is 602 and 595.5 is 596."""
    return round(value)
