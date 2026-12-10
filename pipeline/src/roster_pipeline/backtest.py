"""Marcel's backtest (ADR-0004): a past season projected from the seasons before it, and
scored against what happened."""

import math
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass

from roster_pipeline import linear_weights, marcel
from roster_pipeline.models import (Backtest, BacktestLeftOut, ProjectedLine, SeasonLine,
                                    WobaWeights)

# Hitters with fewer PA than this in the backtest's season aren't scored: the pool rules'
# minimum.
MIN_PA = 250


@dataclass(frozen=True)
class Subject:
    """A hitter as the backtest sees them: their lines, by season, and their birth year."""

    lines: Mapping[int, SeasonLine]
    birth_year: int


def run(subjects: Sequence[Subject], *, season: int, league: Mapping[int, SeasonLine],
        published_league: Mapping[int, SeasonLine],
        weights: Mapping[int, WobaWeights]) -> Backtest | None:
    """The backtest of `season`, from `subjects`, every hitter who batted in it, or None
    if none of them can be scored.

    `league` holds each season's league totals as the board's projections take them, and
    `published_league` as Marcel was published. Marcel's projection is weighed by the
    weights of its league's last season, as Marcel restates projections against the
    latest season's league. `weights` holds each season's wOBA weights, for everything
    else.
    """
    last = season - 1
    eligible = [subject for subject in subjects if subject.lines[season].pa >= MIN_PA]
    scored = [subject for subject in eligible if last in subject.lines]
    no_seasons_before = sum(1 for subject in eligible
                            if not any(season - 3 <= year < season for year in subject.lines))
    if not scored:
        return None

    def error(projected: Callable[[Subject], SeasonLine | ProjectedLine],
              projected_weights: WobaWeights) -> float:
        """The RMSE of each hitter's `projected` line's wOBA, by `projected_weights`."""
        return _rmse([(subject.lines[season].pa,
                       linear_weights.woba(projected(subject), projected_weights),
                       linear_weights.woba(subject.lines[season], weights[season]))
                      for subject in scored])

    def marcel_error(league: Mapping[int, SeasonLine]) -> float:
        def projected(subject: Subject) -> ProjectedLine:
            history = [line for year, line in subject.lines.items() if year < season]
            [line] = marcel.project(history, league, birth_year=subject.birth_year,
                                    first=season, last=season).seasons
            return line
        return error(projected, linear_weights.league_context(league[last]).weights)

    return Backtest(
        season=season,
        min_pa=MIN_PA,
        hitters=len(scored),
        left_out=BacktestLeftOut(no_seasons_before=no_seasons_before,
                                 no_last_season=len(eligible) - len(scored) - no_seasons_before),
        marcel=marcel_error(league),
        marcel_as_published=marcel_error(published_league),
        last_season_repeated=error(lambda subject: subject.lines[last], weights[last]),
        three_season_average=error(
            lambda subject: _added(season - 3, [line for year, line in subject.lines.items()
                                                if season - 3 <= year < season]),
            weights[last]),
    )


def gate(backtest: Backtest | None) -> list[str]:
    """Why the backtest fails CI's gate, or nothing if it passes. Marcel's error must be
    lower than each baseline's (ADR-0004)."""
    if backtest is None:
        return ["The backtest scored no hitters, so Marcel hasn't been tested."]
    last = backtest.season - 1
    baselines = {
        f"{last} repeated": backtest.last_season_repeated,
        f"the {backtest.season - 3}–{last % 100:02} average": backtest.three_season_average,
    }
    return [f"Marcel's error, {_error(backtest.marcel)}, isn't lower than {name}'s, "
            f"{_error(error)}."
            for name, error in baselines.items() if backtest.marcel >= error]


def _error(error: float) -> str:
    """An error as wOBA is written, to four decimals: .0296."""
    return f"{error:.4f}".removeprefix("0")


def _added(season: int, lines: Sequence[SeasonLine]) -> SeasonLine:
    """The lines added together, as one line."""
    return SeasonLine.from_counts(season, {
        field: sum(getattr(line, field) for line in lines)
        for field in SeasonLine.model_fields if field not in ("season", "pa")
    })


def _rmse(errors: Sequence[tuple[int, float, float]]) -> float:
    """The RMSE of each (PA, projected, actual), weighted by PA, to four decimals."""
    squared = sum(pa * (projected - actual) ** 2 for pa, projected, actual in errors)
    return round(math.sqrt(squared / sum(pa for pa, _, _ in errors)), 4)
