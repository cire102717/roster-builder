"""The club's positional needs and the pool, by the rules in ADR-0009."""

import statistics
from collections.abc import Sequence
from typing import get_args

from roster_pipeline.models import Hitter, Position, PositionalNeed

# The fewest PA in the latest season that make a hitter a regular.
REGULAR_MIN_PA = 250
# How much more 2027 Projected WAR (approx.) than the club's best at a need makes a hitter an
# upgrade. It keeps the pool small enough to curate contracts for by hand (ADR-0009).
UPGRADE_MARGIN = 1.0


def positional_needs(hitters: Sequence[Hitter], *, club_abbreviation: str,
                     season: int) -> list[PositionalNeed]:
    """The positions where the club's best Projected WAR (approx.) for the season after
    `season` is below the median of the regulars there, in the scorer's order. The club's
    hitters are those whose team is `club_abbreviation`. A position with no regulars has no
    median to fall short of, so it isn't a need."""
    needs = []
    for position in get_args(Position):
        at_position = [hitter for hitter in hitters if hitter.position == position]
        regulars = [hitter.projected_war(season + 1) for hitter in at_position
                    if _is_regular(hitter, season)]
        if not regulars:
            continue
        club_best = max((hitter.projected_war(season + 1) for hitter in at_position
                         if hitter.team == club_abbreviation), default=0.0)
        # The snapshot stores Projected WAR (approx.) to one decimal, so a median is at
        # most halfway between two of them.
        median = round(statistics.median(regulars), 2)
        if club_best < median:
            needs.append(PositionalNeed(position=position, club_best=club_best,
                                        regulars_median=median))
    return needs


def targets(hitters: Sequence[Hitter], needs: Sequence[PositionalNeed], *,
            club_abbreviation: str, season: int) -> set[int]:
    """The MLBAM IDs of the hitters in the pool: regulars in `season` who aren't on the club,
    at one of its `needs`, and project at least UPGRADE_MARGIN above the club's best there for
    the season after. A hitter Savant lists under no team isn't on the club."""
    # The snapshot stores Projected WAR (approx.) to one decimal, so the bar is rounded to one
    # too, or adding the margin could leave it a hair off.
    bars = {need.position: round(need.club_best + UPGRADE_MARGIN, 1) for need in needs}
    return {hitter.mlbam_id for hitter in hitters
            if hitter.position in bars and hitter.team != club_abbreviation
            and _is_regular(hitter, season)
            and hitter.projected_war(season + 1) >= bars[hitter.position]}


def _is_regular(hitter: Hitter, season: int) -> bool:
    return hitter.pa_in(season) >= REGULAR_MIN_PA
