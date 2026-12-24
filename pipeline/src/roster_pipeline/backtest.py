"""Marcel's backtest (ADR-0004): a past season projected from the seasons before it, and
scored against what happened. CI's gate fails a snapshot in which Marcel doesn't beat
both baselines."""

import math
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from typing import NamedTuple

from roster_pipeline import linear_weights, marcel
from roster_pipeline.models import (Backtest, BacktestLeftOut, SeasonLine,
                                    WobaWeights)
from roster_pipeline.pool import REGULAR_MIN_PA


def seasons_before(season: int) -> range:
    """The seasons Marcel projects `season` from, oldest first."""
    return range(season - len(marcel.WEIGHTS), season)


@dataclass(frozen=True)
class Hitter:
    """A hitter as the backtest sees them: their lines, by season, and their birth year."""

    lines: Mapping[int, SeasonLine]
    birth_year: int

    def history(self, season: int) -> list[SeasonLine]:
        """Their lines from the seasons Marcel projects `season` from, oldest first."""
        return [self.lines[year] for year in seasons_before(season) if year in self.lines]


class _Scored(NamedTuple):
    """One hitter's projected and actual wOBA, and their PA in the backtest's season."""

    pa: int
    projected: float
    actual: float


def marcel_woba(season: int, league: Mapping[int, SeasonLine]) -> Callable[[Hitter], float]:
    """Projects a hitter's wOBA for `season` with Marcel, from the seasons before it alone. It's
    weighed by the weights of the last one's league, as Marcel restates projections against
    the latest season's league."""
    projected_weights = linear_weights.league_context(league[seasons_before(season)[-1]]).weights

    def projected(hitter: Hitter) -> float:
        [line] = marcel.project(hitter.history(season), league, birth_year=hitter.birth_year,
                                first=season, last=season).seasons
        return linear_weights.woba(line, projected_weights)
    return projected


def run(hitters: Sequence[Hitter], *, season: int, league: Mapping[int, SeasonLine],
        published_league: Mapping[int, SeasonLine],
        weights: Mapping[int, WobaWeights]) -> Backtest | None:
    """The backtest of `season`, from `hitters`, everyone who batted in it, or None if
    none of them can be scored.

    `league` holds each season's league totals as the board's projections take them, and
    `published_league` as Marcel was published. `weights` holds each season's wOBA
    weights, for everything but Marcel's projections.
    """
    last = seasons_before(season)[-1]
    # Only regulars in the backtest's season are scored, as only regulars can be targets.
    eligible = [hitter for hitter in hitters if hitter.lines[season].pa >= REGULAR_MIN_PA]
    scored = [hitter for hitter in eligible if last in hitter.lines]
    no_seasons_before = sum(1 for hitter in eligible if not hitter.history(season))
    if not scored:
        return None

    def error(projected: Callable[[Hitter], float]) -> float:
        """The error of each hitter's `projected` wOBA."""
        return _rmse([_Scored(pa=hitter.lines[season].pa, projected=projected(hitter),
                              actual=linear_weights.woba(hitter.lines[season], weights[season]))
                      for hitter in scored])

    def marcel_error(league: Mapping[int, SeasonLine]) -> float:
        return error(marcel_woba(season, league))

    def repeated(hitter: Hitter) -> float:
        return linear_weights.woba(hitter.lines[last], weights[last])

    def average(hitter: Hitter) -> float:
        # Weighed by the last season's weights, so it's labelled with that season.
        return linear_weights.woba(SeasonLine.added(last, hitter.history(season)), weights[last])

    return Backtest(
        season=season,
        min_pa=REGULAR_MIN_PA,
        hitters_scored=len(scored),
        left_out=BacktestLeftOut(no_seasons_before=no_seasons_before,
                                 no_last_season=len(eligible) - len(scored) - no_seasons_before),
        marcel=marcel_error(league),
        marcel_as_published=marcel_error(published_league),
        last_season_repeated=error(repeated),
        three_season_average=error(average),
    )


def baselines(backtest: Backtest) -> dict[str, float]:
    """Each baseline's error, by its name: 2025 repeated, and the 2023–25 average."""
    before = seasons_before(backtest.season)
    return {
        f"{before[-1]} repeated": backtest.last_season_repeated,
        f"the {before[0]}–{before[-1] % 100:02} average": backtest.three_season_average,
    }


def gate(backtest: Backtest | None) -> list[str]:
    """Why the backtest fails CI's gate, or nothing if it passes. Marcel's error must be
    lower than each baseline's (ADR-0004)."""
    if backtest is None:
        return ["The backtest scored no hitters, so Marcel hasn't been tested."]
    return [f"Marcel's error, {format_error(backtest.marcel)}, isn't lower than {name}'s, "
            f"{format_error(error)}."
            for name, error in baselines(backtest).items() if backtest.marcel >= error]


def format_error(error: float) -> str:
    """An error written as wOBA is, to four decimals: .0296."""
    return f"{error:.4f}".removeprefix("0")


def _rmse(scored: Sequence[_Scored]) -> float:
    """The RMSE of projected wOBA against actual, weighted by PA, to four decimals."""
    squared = sum(hitter.pa * (hitter.projected - hitter.actual) ** 2 for hitter in scored)
    return round(math.sqrt(squared / sum(hitter.pa for hitter in scored)), 4)
