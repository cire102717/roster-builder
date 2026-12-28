"""A club's positional needs and its pool, by the rules in ADR-0009."""

import statistics
from collections.abc import Collection, Sequence
from typing import get_args

from roster_pipeline.models import (ClubProfile, ContractRow, Hitter, Pool, Position,
                                    PositionalNeed, Snapshot)

# The fewest PA in the latest season that make a hitter a regular.
REGULAR_MIN_PA = 250
# How much more 2027 Projected WAR (approx.) than the club's best at a need makes a hitter an
# upgrade. It keeps the pool small enough to curate contracts for by hand (ADR-0009).
UPGRADE_MARGIN = 1.0


def club_pool(snapshot: Snapshot, club: ClubProfile, rows: Sequence[ContractRow]) -> Pool:
    """The club's positional needs and its pool, worked out from the snapshot's hitters by the
    rules below, with the snapshot's season as the latest. A hitter whose contract row, among
    `rows`, puts them on the club as of the lockout, or says they signed overseas, isn't in its
    pool. Fails on a club no hitter in the snapshot plays for."""
    if not any(hitter.team == club.abbreviation for hitter in snapshot.hitters):
        # Most likely a mistyped abbreviation, which would quietly give the club a best of 0 at
        # every position.
        raise ValueError(f"No hitter in the snapshot plays for {club.abbreviation}, the "
                         f"abbreviation in the club profile of the {club.name}. A club's "
                         f"abbreviation is the team Baseball Savant lists its hitters under.")
    needs = positional_needs(snapshot.hitters, club_abbreviation=club.abbreviation,
                             season=snapshot.season)
    in_pool = targets(snapshot.hitters, needs, club_abbreviation=club.abbreviation,
                      season=snapshot.season,
                      on_club_at_lockout={row.mlbam_id for row in rows if row.team is not None
                                          and row.team.abbreviation == club.abbreviation})
    overseas = {row.mlbam_id for row in rows if row.signed_overseas}
    return Pool(positional_needs=needs, targets=sorted(in_pool - overseas))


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
                    if is_regular(hitter, season)]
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
            club_abbreviation: str, season: int, on_club_at_lockout: Collection[int]) -> set[int]:
    """The MLBAM IDs of the hitters in the pool: regulars in `season` who aren't on the club
    and either carry an upside flag, whatever their position, or are at one of its `needs` and
    project at least UPGRADE_MARGIN above the club's best there for the season after. A
    hitter is on the club if `season`'s team is the club, or if they're among
    `on_club_at_lockout`, by MLBAM ID, the hitters whose contract rows put them on it as of the
    lockout. A hitter Savant lists under no team, with no row putting them on the club, isn't on
    it."""
    bars = {need.position: upgrade_bar(need) for need in needs}
    return {hitter.mlbam_id for hitter in hitters
            if hitter.team != club_abbreviation
            and hitter.mlbam_id not in on_club_at_lockout
            and is_regular(hitter, season)
            and (hitter.upside_flags
                 or (hitter.position in bars
                     and hitter.projected_war(season + 1) >= bars[hitter.position]))}


def upgrade_bar(need: PositionalNeed) -> float:
    """The least Projected WAR (approx.) that makes a regular an upgrade at `need`. The snapshot
    stores it to one decimal, so the bar is rounded to one too, or adding the margin could leave it
    a hair off."""
    return round(need.club_best + UPGRADE_MARGIN, 1)


def is_regular(hitter: Hitter, season: int) -> bool:
    return hitter.pa_in(season) >= REGULAR_MIN_PA
