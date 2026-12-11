"""Projected WAR (approx.), our own approximation of wins above replacement (ADR-0003),
and the primary position its positional adjustment rests on.

pipeline/README.md sets out each step and its sources.
"""

import statistics
from collections.abc import Mapping, Sequence
from typing import NamedTuple, get_args

from roster_pipeline import marcel
from roster_pipeline.linear_weights import woba, woba_pa
from roster_pipeline.models import (
    LeagueContext,
    Position,
    PositionalAdjustment,
    ProjectedLine,
    SeasonLine,
    WarInputs,
)

# Outs in a game in the field: nine innings of three.
OUTS_PER_GAME = 27
# The standard positional adjustments, in runs per full season of 1458 innings, 162 games
# of nine: FanGraphs' library sets them out.
POSITIONAL_ADJUSTMENTS: dict[Position, float] = {
    "C": 12.5, "1B": -12.5, "2B": 2.5, "3B": 2.5, "SS": 7.5, "LF": -7.5, "CF": 2.5,
    "RF": -7.5, "DH": -17.5,
}
FULL_SEASON_INNINGS = 1458
FULL_SEASON_OUTS = 3 * FULL_SEASON_INNINGS
LINEUP_SPOTS = 9
REPLACEMENT_RUNS_PER_600_PA = 20
# Average fielding added to a hitter's weighted outs, as Marcel adds league-average hitting
# to their weighted PA: half a full season at the latest season's weight, so 2187 outs for
# one season of it. In the real files, one season of Fielding Run Value predicts the next
# as if 1745 to 3140 outs of average had been added; pipeline/README.md has the evidence.
FIELDING_REGRESSION_OUTS = marcel.WEIGHTS[0] * FULL_SEASON_OUTS // 2
# Average baserunning added to a hitter's weighted PA: Marcel's own amount, so 240 PA for
# one season at the latest season's weight. The real files say 209 to 295 PA.
BASERUNNING_REGRESSION_PA = marcel.REGRESSION_PA


def inputs(league: SeasonLine, catchers_outs: int, pre_abs_framing_factor: float) -> WarInputs:
    """What every hitter's Projected WAR (approx.) is worked out with, from the latest
    season's league totals and its catchers' outs in the field, and the factor catchers'
    framing before the ABS challenge system is scaled by.

    There's always one catcher on the field, so the league's innings are its catchers'
    outs over three.
    """
    innings = catchers_outs / 3
    runs_per_nine = round(9 * league.r / innings, 3)
    return WarInputs(
        runs_per_nine_innings=runs_per_nine,
        runs_per_win=round(1.5 * runs_per_nine + 3, 2),
        full_season_pa=round(FULL_SEASON_INNINGS * league.pa / innings / LINEUP_SPOTS, 1),
        full_season_outs=FULL_SEASON_OUTS,
        fielding_regression_outs=FIELDING_REGRESSION_OUTS,
        baserunning_regression_pa=BASERUNNING_REGRESSION_PA,
        pre_abs_framing_factor=pre_abs_framing_factor,
        replacement_runs_per_600_pa=REPLACEMENT_RUNS_PER_600_PA,
        positional_adjustments=[PositionalAdjustment(position=position, runs=runs)
                                for position, runs in POSITIONAL_ADJUSTMENTS.items()],
    )


def pre_abs_framing_factor(before_abs: Sequence[float], since_abs: Sequence[float]) -> float:
    """What a run of catchers' framing before the ABS challenge system counts for, to two
    decimals: the spread of their framing runs since it over the spread before it.

    `before_abs` and `since_abs` hold each catcher's framing runs in each season before
    and since, pooled. Each spread is their population standard deviation. Framing skill
    holds steady from season to season, so seasons before ABS still show who frames well.
    What ABS changed is how many runs that skill is worth.

    With no spread before ABS, there's nothing to scale, so it's 1.
    """
    spread_before = statistics.pstdev(before_abs) if before_abs else 0
    if not spread_before:
        return 1.0
    return round(statistics.pstdev(since_abs) / spread_before, 2)


def with_framing_scaled(fielding_runs: float, framing_runs: float, factor: float) -> float:
    """A season's Fielding Run Value, with the framing runs it includes counting for
    `factor` of their value. A fielder who didn't catch has no framing to scale."""
    return fielding_runs - (1 - factor) * framing_runs


class SeasonRuns(NamedTuple):
    """A season's fielding or baserunning, in runs above average, and the playing time they
    came in: outs in the field, or PA."""

    runs: float
    playing_time: int


def fielding_per_full_season(position: Position, seasons: Sequence[SeasonRuns],
                             war_inputs: WarInputs) -> float:
    """A full season of the hitter's fielding at `position`, in runs above average, to one
    decimal.

    `seasons` holds their Fielding Run Value and outs in the field in each of the three
    seasons before the projected one, most recent first. They're regressed, and a full
    season's outs counted, by `war_inputs`.

    A DH gets none, whatever time they spent in the field: all their PA count at DH, whose
    positional adjustment already allows for no glove.
    """
    if position == "DH":
        return 0.0
    return round(_regressed(seasons, war_inputs.fielding_regression_outs)
                 * war_inputs.full_season_outs, 1)


def baserunning_per_full_season(seasons: Sequence[SeasonRuns],
                                war_inputs: WarInputs) -> float:
    """A full season of the hitter's baserunning, in runs above average, to one decimal.

    `seasons` holds their baserunning run value and PA in each of the three seasons before
    the projected one, most recent first. They're regressed, and a full season's PA
    counted, by `war_inputs`.
    """
    return round(_regressed(seasons, war_inputs.baserunning_regression_pa)
                 * war_inputs.full_season_pa, 1)


def _regressed(seasons: Sequence[SeasonRuns], regression: float) -> float:
    """Runs above average per unit of playing time, from each season's, most recent first.
    Seasons are weighted as Marcel weighs PA, and `regression` units of average, which is
    no runs, are added in, as Marcel adds the league average."""
    weighted = list(zip(marcel.WEIGHTS, seasons))
    runs = sum(weight * season.runs for weight, season in weighted)
    playing_time = sum(weight * season.playing_time for weight, season in weighted)
    return runs / (playing_time + regression)


class RunsPerFullSeason(NamedTuple):
    """A full season of a hitter's baserunning and fielding, in runs above average, each
    to one decimal. Every projected season gets the share its PA make of a full season."""

    baserunning: float
    fielding: float


class ProjectedWar(NamedTuple):
    """A projected season's Projected WAR (approx.) and the runs it adds up, each to one
    decimal."""

    batting_runs: float
    baserunning_runs: float
    fielding_runs: float
    positional_runs: float
    replacement_runs: float
    war: float


def projected(line: ProjectedLine, position: Position, league: LeagueContext,
              war_inputs: WarInputs, per_full_season: RunsPerFullSeason) -> ProjectedWar:
    """The season's Projected WAR (approx.) for a hitter at `position`, against `league`,
    the latest season's, as its wOBA is, and with `war_inputs`, the latest season's too.
    `per_full_season` is a full season of their baserunning and fielding.

    Each part is worked out from stored values, rounded as the snapshot stores them, so it
    can be checked by hand from the snapshot.
    """
    def share(runs_per_full_season: float) -> float:
        return round(runs_per_full_season * line.pa / war_inputs.full_season_pa, 1)

    batting = round((woba(line, league.weights) - league.woba) / league.woba_scale
                    * woba_pa(line), 1)
    baserunning = share(per_full_season.baserunning)
    fielding = share(per_full_season.fielding)
    positional = share(war_inputs.positional_adjustment(position))
    replacement = round(war_inputs.replacement_runs_per_600_pa * line.pa / 600, 1)
    runs = batting + baserunning + fielding + positional + replacement
    return ProjectedWar(
        batting_runs=batting, baserunning_runs=baserunning, fielding_runs=fielding,
        positional_runs=positional, replacement_runs=replacement,
        war=round(runs / war_inputs.runs_per_win, 1),
    )


def primary_position(outs: Mapping[Position, int], games: int) -> Position:
    """The hitter's primary position in a season: where they got the most outs in the field,
    or DH if their outs in the field come to under half their games. A tie goes to the
    position the scorer numbers first.

    `outs` holds their outs at each position, and `games` the games they batted in. Savant
    has no DH games, so a hitter's time at DH is the games they didn't spend in the field.
    """
    if 2 * sum(outs.values()) < OUTS_PER_GAME * games:
        return "DH"
    # Position lists them in the scorer's order, and max keeps the first of equals.
    return max((position for position in get_args(Position) if position in outs),
               key=lambda position: outs[position])
