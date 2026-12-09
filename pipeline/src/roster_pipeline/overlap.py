"""The overlap check: Lahman and Savant must agree for the seasons both cover, which is
what makes it safe to fill a season Lahman hasn't published from Savant."""

from typing import get_args

from roster_pipeline.models import OverlapDifference, OverlapSeason, OverlapStat, SeasonLine

# How far apart the sources may be on any stat, for any player. In the real 2024 files
# they agree exactly; in 2025, 12 stats differ by one across six players, from scoring
# changes made after the season.
TOLERANCE = 1
STATS: tuple[OverlapStat, ...] = get_args(OverlapStat)
# The wizard's batting exports list everyone with at least this many PA, the lowest
# minimum Savant offers.
SAVANT_MINIMUM_PA = 10
# A Lahman player with this many PA must be in Savant: within the tolerance, Savant
# can't count them under its minimum.
MUST_BE_IN_SAVANT_PA = SAVANT_MINIMUM_PA + TOLERANCE


def compare(season: int, lahman: dict[int, SeasonLine], savant: dict[int, SeasonLine],
            names: dict[int, str]) -> tuple[OverlapSeason, list[str]]:
    """Compares the season's lines from each source: the result for the manifest, and
    a line for each mismatch, which stops the build.

    `lahman` and `savant` hold each source's lines by MLBAM ID, and `names` the
    players' names, for the report. A player in only one source is a mismatch too,
    except a Lahman player Savant could count under its minimum of 10 PA.
    """
    mismatches = []
    differences = []
    compared = sorted(lahman.keys() & savant.keys())
    for mlbam_id in sorted(lahman.keys() | savant.keys()):
        player = f"{season} {names[mlbam_id]} (MLBAM {mlbam_id})"
        if mlbam_id not in savant:
            if lahman[mlbam_id].pa >= MUST_BE_IN_SAVANT_PA:
                mismatches.append(f"{player}: in Lahman with {lahman[mlbam_id].pa} PA, but "
                                  "not in Savant.")
            continue
        if mlbam_id not in lahman:
            mismatches.append(f"{player}: in Savant, but not in Lahman.")
            continue
        for stat in STATS:
            in_lahman = getattr(lahman[mlbam_id], stat)
            in_savant = getattr(savant[mlbam_id], stat)
            if abs(in_lahman - in_savant) > TOLERANCE:
                mismatches.append(f"{player}: {stat.upper()} is {in_lahman} in Lahman, "
                                  f"{in_savant} in Savant.")
            elif in_lahman != in_savant:
                differences.append(OverlapDifference(
                    mlbam_id=mlbam_id, name=names[mlbam_id], stat=stat, lahman=in_lahman,
                    savant=in_savant,
                ))
    result = OverlapSeason(season=season, players_compared=len(compared),
                           differences=differences)
    return result, mismatches
