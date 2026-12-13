"""The club's positional needs and the pool, by the rules in ADR-0009."""

import statistics
from collections.abc import Sequence

from roster_pipeline.models import Hitter, Position, PositionalNeed

# The fewest PA in the latest season that make a hitter a regular.
REGULAR_MIN_PA = 250
# How much more 2027 Projected WAR (approx.) than the club's best at a need makes a hitter an
# upgrade. It keeps the pool small enough to curate contracts for by hand (ADR-0009).
UPGRADE_MARGIN = 1.0

# Every position, in the scorer's order, with DH last.
POSITIONS: tuple[Position, ...] = ("C", "1B", "2B", "3B", "SS", "LF", "CF", "RF", "DH")


def positional_needs(hitters: Sequence[Hitter], *, club: str,
                     season: int) -> list[PositionalNeed]:
    """The positions where the club's best Projected WAR (approx.) for the season after
    `season` is below the median of the regulars there, in the scorer's order. `club` is the
    club's abbreviation, as a hitter's team writes it. A position with no regulars has no
    median to fall short of, so it isn't a need."""
    needs = []
    for position in POSITIONS:
        at = [hitter for hitter in hitters if hitter.position == position]
        regulars = [_war(hitter, season) for hitter in at if _is_regular(hitter, season)]
        if not regulars:
            continue
        club_best = max((_war(hitter, season) for hitter in at if hitter.team == club),
                        default=0.0)
        # The snapshot stores Projected WAR (approx.) to one decimal, so a median is at
        # most halfway between two of them.
        median = round(statistics.median(regulars), 2)
        if club_best < median:
            needs.append(PositionalNeed(position=position, club_best=club_best,
                                        regulars_median=median))
    return needs


def targets(hitters: Sequence[Hitter], needs: Sequence[PositionalNeed], *, club: str,
            season: int) -> set[int]:
    """The MLBAM IDs of the hitters in the pool: regulars in `season` who aren't on the club,
    at one of its `needs`, and project at least UPGRADE_MARGIN above the club's best there for
    the season after. A hitter Savant lists under no team isn't on the club."""
    # The snapshot stores Projected WAR (approx.) to one decimal, so the bar is rounded to one
    # too, or adding the margin could leave it a hair off.
    bars = {need.position: round(need.club_best + UPGRADE_MARGIN, 1) for need in needs}
    return {hitter.mlbam_id for hitter in hitters
            if hitter.position in bars and hitter.team != club and _is_regular(hitter, season)
            and _war(hitter, season) >= bars[hitter.position]}


def _is_regular(hitter: Hitter, season: int) -> bool:
    """Whether the hitter had at least REGULAR_MIN_PA in `season`. A hitter with no line for
    it had none."""
    pa = next((line.pa for line in hitter.seasons if line.season == season), 0)
    return pa >= REGULAR_MIN_PA


def _war(hitter: Hitter, season: int) -> float:
    """The hitter's Projected WAR (approx.) for the season after `season`."""
    return next(line.war for line in hitter.projection.seasons if line.season == season + 1)
