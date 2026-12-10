"""Projected WAR (approx.), our own approximation of wins above replacement (ADR-0003),
and the primary position its positional adjustment rests on.

pipeline/README.md sets out each step and its sources.
"""

from collections.abc import Mapping
from typing import NamedTuple, get_args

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
LINEUP_SPOTS = 9
REPLACEMENT_RUNS_PER_600_PA = 20


def inputs(league: SeasonLine, catchers_outs: int) -> WarInputs:
    """What every hitter's Projected WAR (approx.) is worked out with, from the latest
    season's league totals and its catchers' outs in the field.

    There's always one catcher on the field, so the league's innings are its catchers'
    outs over three.
    """
    innings = catchers_outs / 3
    runs_per_nine = round(9 * league.r / innings, 3)
    return WarInputs(
        runs_per_nine_innings=runs_per_nine,
        runs_per_win=round(1.5 * runs_per_nine + 3, 2),
        full_season_pa=round(FULL_SEASON_INNINGS * league.pa / innings / LINEUP_SPOTS, 1),
        replacement_runs_per_600_pa=REPLACEMENT_RUNS_PER_600_PA,
        positional_adjustments=[PositionalAdjustment(position=position, runs=runs)
                                for position, runs in POSITIONAL_ADJUSTMENTS.items()],
    )


class ProjectedWar(NamedTuple):
    """A projected season's Projected WAR (approx.) and the runs it adds up, each to one
    decimal."""

    batting_runs: float
    positional_runs: float
    replacement_runs: float
    war: float


def projected(line: ProjectedLine, position: Position, league: LeagueContext,
              war_inputs: WarInputs) -> ProjectedWar:
    """The season's Projected WAR (approx.) for a hitter at `position`, against `league`,
    the latest season's, as its wOBA is, and with `war_inputs`, the latest season's too.

    Each part is worked out from stored values, rounded as the snapshot stores them, so it
    can be checked by hand from the snapshot.
    """
    batting = round((woba(line, league.weights) - league.woba) / league.woba_scale
                    * woba_pa(line), 1)
    positional = round(war_inputs.positional_adjustment(position) * line.pa
                       / war_inputs.full_season_pa, 1)
    replacement = round(war_inputs.replacement_runs_per_600_pa * line.pa / 600, 1)
    return ProjectedWar(
        batting_runs=batting, positional_runs=positional, replacement_runs=replacement,
        war=round((batting + positional + replacement) / war_inputs.runs_per_win, 1),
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
