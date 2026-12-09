"""Marcel, the projection method Tom Tango published, exactly as published (ADR-0004).

The rules are the ones that reproduce Tango's own 2012 forecasts from Lahman's 2009-11
lines; pipeline/README.md has the evidence.
"""

import math
from collections.abc import Mapping, Sequence

from roster_pipeline.models import ProjectedSeason, Projection, SeasonLine

# The three seasons before the projected one, most recent first.
WEIGHTS = (5, 4, 3)
# The league average is added in at this many weighted PA, so a hitter with little
# history is pulled most of the way to it.
REGRESSION_PA = 1200
# Hitters improve until this age and decline after it: by this share of each rate for
# every year younger, and by this share for every year older.
PEAK_AGE = 29
YOUNGER = 0.006
OLDER = 0.003
# Stats where more is worse. Aging works the other way on them, so the age factor
# divides them instead.
_WORSE_WITH_MORE = frozenset({"so", "cs", "gidp"})
# Every stat Marcel projects as a rate per PA. AB is worked out instead.
_RATE_STATS = ("r", "h", "doubles", "triples", "hr", "rbi", "sb", "cs", "bb", "so", "ibb",
               "hbp", "sh", "sf", "gidp")


def project(history: Sequence[SeasonLine], league: Mapping[int, SeasonLine], *,
            birth_year: int, first: int, last: int) -> Projection:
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
    return Projection(reliability=round(weighted_pa / (weighted_pa + REGRESSION_PA), 2),
                      seasons=seasons)


def _aged(rates: Mapping[str, float], age: int) -> dict[str, float]:
    """The rates a year on, at `age`."""
    factor = 1 + (PEAK_AGE - age) * (YOUNGER if age < PEAK_AGE else OLDER)
    return {stat: rate / factor if stat in _WORSE_WITH_MORE else rate * factor
            for stat, rate in rates.items()}


def _projected_season(season: int, age: int, pa: float,
                      rates: Mapping[str, float]) -> ProjectedSeason:
    counts = {stat: rate * pa for stat, rate in rates.items()}
    return ProjectedSeason(
        season=season,
        age=age,
        pa=round(pa, 2),
        ab=_round_half_up(pa) - sum(_round_half_up(counts[stat])
                                    for stat in ("bb", "hbp", "sh", "sf")),
        **{stat: round(count, 2) for stat, count in counts.items()},
    )


def _pa(lines: Mapping[int, SeasonLine], season: int) -> int:
    return lines[season].pa if season in lines else 0


def _rate(line: SeasonLine, stat: str) -> float:
    return getattr(line, stat) / line.pa


def _round_half_up(value: float) -> int:
    """Rounds as people do, and as the board's display does: halves go up."""
    return math.floor(value + 0.5)
