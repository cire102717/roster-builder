"""The shapes of the snapshot and its provenance manifest. These models are the
single source of truth for both."""

from collections.abc import Iterable, Mapping
from typing import Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict


class StrictModel(BaseModel):
    """A model for a written file: an unknown key is an error, never a silent extra."""

    model_config = ConfigDict(
        # Only derived fields ship (ADR-0005), so an unknown key is an error, and the
        # generated schema says so with additionalProperties: false.
        extra="forbid",
        # The schema describes the written file, so fields with defaults are required.
        json_schema_serialization_defaults_required=True,
    )


# A hitter's position, in the scorer's order, with DH last.
Position = Literal["C", "1B", "2B", "3B", "SS", "LF", "CF", "RF", "DH"]


# A *Line model is a line as a source or Marcel gives it. A *Season model is that line as
# the snapshot holds it, with its wOBA.


class SeasonLine(StrictModel):
    season: int
    g: int
    pa: int
    ab: int
    r: int
    h: int
    doubles: int
    triples: int
    hr: int
    rbi: int
    sb: int
    cs: int
    bb: int
    so: int
    ibb: int
    hbp: int
    sh: int
    sf: int
    gidp: int

    @classmethod
    def from_counts(cls, season: int, counts: Mapping[str, int]) -> "SeasonLine":
        """A line from its other stats, by field, with PA worked out the same way for
        every source: AB + BB + HBP + SH + SF."""
        pa = counts["ab"] + counts["bb"] + counts["hbp"] + counts["sh"] + counts["sf"]
        return cls(season=season, pa=pa, **counts)

    @classmethod
    def added(cls, season: int, lines: Iterable["SeasonLine"]) -> "SeasonLine":
        """The lines added together into one, labelled `season`: a league's totals, or a
        hitter's seasons combined."""
        lines = list(lines)
        return cls.from_counts(season, {
            field: sum(getattr(line, field) for line in lines)
            for field in cls.model_fields if field not in ("season", "pa")
        })


class HitterSeason(SeasonLine):
    """A season a hitter batted in, with its wOBA by that season's weights."""

    woba: float


class ProjectedLine(StrictModel):
    """Marcel's line for one projected season. Stats are to two decimals, except AB: PA
    less BB, HBP, SH and SF, each as a whole number, as in Tango's published projections.
    A half goes to the even number, as the board shows it, so the line adds up."""

    season: int
    age: int
    pa: float
    ab: float
    r: float
    h: float
    doubles: float
    triples: float
    hr: float
    rbi: float
    sb: float
    cs: float
    bb: float
    so: float
    ibb: float
    hbp: float
    sh: float
    sf: float
    gidp: float


class ProjectedSeason(ProjectedLine):
    """One season of a projection, with its wOBA and Projected WAR (approx.), both against
    the latest season's league: Marcel restates every projection against it."""

    woba: float
    # The runs Projected WAR (approx.) adds up, each to one decimal: runs above average
    # from batting; the season's share of a full season of baserunning, of fielding and of
    # the positional adjustment, by its PA; and the runs a replacement player would fall
    # below average in them.
    batting_runs: float
    baserunning_runs: float
    fielding_runs: float
    positional_runs: float
    replacement_runs: float
    # Those runs over the runs per win, to one decimal.
    war: float


class Projection(StrictModel):
    """Marcel's projection of a hitter, with its reliability: how much of it rests on
    the hitter's own history rather than the league average, from 0 to 1."""

    reliability: float
    # A full season of the hitter's baserunning and fielding, in runs above average, each
    # weighted and regressed as Marcel weighs and regresses a stat, to one decimal. Every
    # projected season gets its share.
    baserunning_runs_per_full_season: float
    fielding_runs_per_full_season: float
    seasons: list[ProjectedSeason]


class Hitter(StrictModel):
    mlbam_id: int
    # None for a hitter Lahman hasn't published a season for yet.
    lahman_id: str | None
    name: str
    # Their primary position in the latest season.
    position: Position
    seasons: list[HitterSeason]
    projection: Projection


class WobaWeights(StrictModel):
    """What each event is worth in a season's wOBA: its run value relative to an out, times
    the season's wOBA scale. To three decimals."""

    ubb: float
    hbp: float
    singles: float
    doubles: float
    triples: float
    hr: float


class LeagueContext(StrictModel):
    """A season's league context, as the snapshot records it: its run environment and the
    wOBA weights derived from it. Its league totals stay in the pipeline. The league's
    wOBA comes from the weights as stored, as every wOBA does."""

    season: int
    # The league's runs per out, counting outs as Base Runs does: AB - H + CS + GIDP.
    runs_per_out: float
    woba_scale: float
    woba: float
    weights: WobaWeights


class BacktestLeftOut(StrictModel):
    """How many hitters with enough PA the backtest leaves out, because a method can't
    project them."""

    # No season in the three before the backtest's, such as a rookie's.
    no_seasons_before: int
    # Seasons before it, but not the last one, which a baseline repeats.
    no_last_season: int


class Backtest(StrictModel):
    """Marcel's backtest: `season` projected from the three seasons before it and scored
    against what happened, for the hitters with at least `min_pa` PA in it. Each error is
    the RMSE of projected wOBA against actual wOBA, weighted by PA in `season`, to four
    decimals."""

    season: int
    min_pa: int
    hitters_scored: int
    left_out: BacktestLeftOut
    # Marcel as the board's projections use it: the last season's league comes from
    # everyone in Savant's batting file for it, as the latest season's does on the board.
    marcel: float
    # Marcel as published: every season's league leaves out that season's pitchers. It's
    # the "before" for that departure in CHANGELOG.md, and isn't gated.
    marcel_as_published: float
    # The baseline that repeats each hitter's last season before `season`.
    last_season_repeated: float
    # The baseline that adds each hitter's lines from the three seasons before `season`
    # together: the unweighted average, with no regression or aging.
    three_season_average: float


class PositionalAdjustment(StrictModel):
    """The standard positional adjustment for a position: the runs a full season there is
    worth against the average position."""

    position: Position
    runs: float


class WarInputs(StrictModel):
    """What every hitter's Projected WAR (approx.) is worked out with: the latest season's
    run environment, how fielding and baserunning are regressed, the replacement level and
    the standard positional adjustments."""

    # The latest season's runs per nine innings, to three decimals.
    runs_per_nine_innings: float
    # Tango's runs per win: 1.5 x runs per nine innings + 3, to two decimals.
    runs_per_win: float
    # The PA one lineup spot gets in a full season of 1458 innings, the season the
    # positional adjustments are for, in the latest season's league. To one decimal.
    full_season_pa: float
    # The outs a team gets in the field in that full season: three an inning.
    full_season_outs: int
    # The average fielding and baserunning added to a hitter's weighted outs in the field
    # and weighted PA, as Marcel adds the league average to their weighted PA.
    fielding_regression_outs: int
    baserunning_regression_pa: int
    replacement_runs_per_600_pa: float
    positional_adjustments: list[PositionalAdjustment]

    def positional_adjustment(self, position: Position) -> float:
        """The standard positional adjustment for `position`, in runs per full season."""
        return next(adjustment.runs for adjustment in self.positional_adjustments
                    if adjustment.position == position)


class Snapshot(StrictModel):
    # Bump on every breaking change to the snapshot's shape. Being a literal, it
    # appears in the JSON Schema, so a snapshot of another version fails validation.
    schema_version: Literal[8] = 8
    built_at: AwareDatetime
    season: int
    # Every season anyone batted in, oldest first.
    league: list[LeagueContext]
    war_inputs: WarInputs
    hitters: list[Hitter]
    # None when no hitter could be scored, which fails CI's backtest gate.
    backtest: Backtest | None


# Why a 2026 player couldn't be linked: the register has no one with their MLBAM ID.
UnmatchedReason = Literal["not_in_register"]


class UnmatchedPlayer(StrictModel):
    """A 2026 player whose IDs couldn't be linked across sources, so the snapshot leaves
    them out."""

    mlbam_id: int
    name: str
    reason: UnmatchedReason


# The stats the overlap check compares.
OverlapStat = Literal["pa", "hr", "bb", "so"]


class OverlapDifference(StrictModel):
    """A stat on which Lahman and Savant differ for a player, within the tolerance."""

    mlbam_id: int
    name: str
    stat: OverlapStat
    lahman: int
    savant: int


class OverlapSeason(StrictModel):
    season: int
    # Players in both sources, whose stats were compared.
    players_compared: int
    differences: list[OverlapDifference]


class OverlapCheck(StrictModel):
    """The overlap check's results. A difference beyond the tolerance stops the build,
    so only those within it are recorded."""

    tolerance: int
    seasons: list[OverlapSeason]


class Manifest(StrictModel):
    """The provenance manifest written beside the snapshot."""

    built_at: AwareDatetime
    # The git commit the pipeline was built from, suffixed -dirty if pipeline/ had
    # uncommitted changes.
    pipeline_sha: str
    snapshot_schema_version: int
    # The SHA-256 of every source file the build read, by path under the sources directory.
    source_sha256: dict[str, str]
    unmatched: list[UnmatchedPlayer]
    overlap_check: OverlapCheck


def snapshot_schema() -> dict:
    """The JSON Schema for the written snapshot, generated from the models above."""
    return Snapshot.model_json_schema(mode="serialization")
