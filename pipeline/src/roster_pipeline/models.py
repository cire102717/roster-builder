"""The shapes of the snapshot, its provenance manifest, the club profile, a club's pool and
the contract rows. These models are the single source of truth for each."""

from collections.abc import Iterable, Mapping, Sequence
from datetime import date
import re
from typing import Annotated, Literal

from pydantic import (AwareDatetime, BaseModel, ConfigDict, Field, HttpUrl, RootModel,
                      model_validator)


class StrictModel(BaseModel):
    """A model for a written file: an unknown key is an error, never a silent extra."""

    model_config = ConfigDict(
        # Only derived fields ship (ADR-0005), so an unknown key is an error, and the
        # generated schema says so with additionalProperties: false.
        extra="forbid",
        # The schema describes the written file, so fields with defaults are required.
        json_schema_serialization_defaults_required=True,
    )


# The schema's mark on everything derived, even in part, from MLB Advanced Media's data:
# Baseball Savant's files. It's © MLBAM, so the snapshot's CC BY-SA 3.0 license doesn't
# cover it (ADR-0005). A mark on a field, a row or a model covers everything inside it.
MLBAM = {"x-copyright": "© MLBAM"}

# Where a season's lines come from. Lahman wins for every season it covers, and Savant
# fills the seasons Lahman hasn't published yet.
Source = Literal["lahman", "savant"]


# A hitter's position, in the scorer's order, with DH last.
Position = Literal["C", "1B", "2B", "3B", "SS", "LF", "CF", "RF", "DH"]

# An sRGB color as #RRGGBB.
HexColor = Annotated[str, Field(pattern=r"^#[0-9A-Fa-f]{6}$")]


class ClubColors(StrictModel):
    """sRGB hex colors (#RRGGBB) that frame the interface. Data never uses them."""

    primary: HexColor = Field(description="The frame's background: the header and footer.")
    on_primary: HexColor = Field(description="Text and focus rings on the frame.")
    accent: HexColor = Field(
        description="The stripe under the header and focus rings on the page.")


class Citation(StrictModel):
    """A public report a figure is taken from."""

    title: str = Field(description="The report's title, which a link to it reads.")
    publisher: str = Field(description="Who published it.")
    url: HttpUrl
    published: date = Field(description="The day it was published.")


class PayrollRoom(StrictModel):
    """What the club can add to its payroll for a season, read from public reports. It's the
    default for the payroll-room assumption."""

    season: int = Field(description="The season whose payroll it's for.")
    dollars: int = Field(ge=0, description="What the club can add to that season's payroll.")
    reason: str = Field(description="How the figure is read from the reports, and why it's the "
                                    "default.")
    sources: list[Citation] = Field(min_length=1, description="The reports the figure is read from.")


class CompetitiveWindow(StrictModel):
    """The seasons the club expects to contend, as we read its public statements, and why. It's a
    judgment, which the board shows but can't change."""

    first_season: int = Field(description="The first season the club expects to contend.")
    last_season: int = Field(description="The last season the club expects to contend.")
    reason: str = Field(description="Why those seasons, from what the sources report.")
    sources: list[Citation] = Field(min_length=1, description="The reports the reason rests on.")

    @model_validator(mode="after")
    def _starts_before_it_ends(self) -> "CompetitiveWindow":
        if self.last_season < self.first_season:
            raise ValueError(f"The competitive window ends in {self.last_season}, before it "
                             f"starts in {self.first_season}")
        return self


class ClubProfile(StrictModel):
    """The club the board is prepared for, and the only place it's defined. One deployment
    serves one club. Its name and colors frame the interface, and its abbreviation marks its
    own hitters on the board and decides which hitters are its own when its positional needs
    and the pool are worked out. The club is named in text only, never with a logo."""

    name: str = Field(description="The club's full name, as the frame shows it.")
    abbreviation: str = Field(
        description="The club's abbreviation as Baseball Savant writes it, such as a hitter's "
                    "team: how the board and the pipeline tell the club's own hitters.")
    colors: ClubColors
    payroll_room: PayrollRoom
    competitive_window: CompetitiveWindow


# Contract rows are curated by hand, one for each target, from news reports and club
# announcements (ADR-0002).

# The reports a team or a contract in a contract row is taken from: at least one.
Citations = Annotated[list[Citation], Field(min_length=1, description="The reports it's taken "
                                                                      "from.")]
# Money in a contract row, in whole dollars.
Dollars = Annotated[int, Field(ge=0)]


class TeamAsOfLockout(StrictModel):
    """The team a hitter was on when the lockout began, and the reports that say so."""

    abbreviation: str = Field(description="The team's abbreviation as Baseball Savant writes it, "
                                          "such as LAD.")
    sources: Citations


class FreeAgent(StrictModel):
    """A hitter with no contract for the first projected season."""

    kind: Literal["free agent"]
    sources: Citations


class SignedOverseas(StrictModel):
    """A hitter who signed with a club outside MLB for the first projected season, so no club can
    acquire them. Their row keeps them out of every pool (ADR-0009)."""

    kind: Literal["signed overseas"]
    sources: Citations


class TeamControl(StrictModel):
    """Team control through `last_season`, as a report states it."""

    kind: Literal["team control"]
    last_season: int = Field(description="The last season before the hitter can become a free "
                                         "agent.")
    sources: Citations


class EstimatedTeamControl(StrictModel):
    """Team control that no report states. The pipeline works its last season out from the
    hitter's debut year, and the board badges it as estimated."""

    kind: Literal["estimated team control"]


class GuaranteedSeason(StrictModel):
    """A guaranteed season and its salary: the contract's reported average annual value."""

    season: int
    dollars: Dollars = Field(description="The contract's reported average annual value.")


class ContractOption(StrictModel):
    """An option on a season, with its price and the buyout owed if it's declined."""

    season: int
    kind: Literal["club", "player", "mutual", "vesting"] = Field(
        description="Who decides it. A vesting option counts as a club option.")
    price: Dollars = Field(description="The season's salary if the option is exercised.")
    buyout: Dollars = Field(description="What's owed if it's declined.")


class GuaranteedContract(StrictModel):
    """A guaranteed contract: each remaining guaranteed season, the options on the seasons after
    them, and the seasons after which the hitter can opt out."""

    kind: Literal["guaranteed contract"]
    salaries: list[GuaranteedSeason] = Field(
        min_length=1, description="Each guaranteed season from the first projected season on.")
    options: list[ContractOption] = Field(description="The options on the seasons after the "
                                                      "guaranteed ones.")
    opt_outs_after: list[int] = Field(description="The seasons after which the hitter can opt out.")
    sources: Citations

    @model_validator(mode="after")
    def _seasons_follow_one_another(self) -> "GuaranteedContract":
        # The valuation needs a salary or an option for every season until the contract ends.
        guaranteed = [salary.season for salary in self.salaries]
        optional = [option.season for option in self.options]
        seasons = guaranteed + optional
        if seasons != list(range(seasons[0], seasons[0] + len(seasons))):
            listed = _listed(guaranteed)
            if optional:
                listed += (f", then {'an option' if len(optional) == 1 else 'options'} on "
                           f"{_listed(optional)}")
            raise ValueError(f"its seasons must follow one another, the guaranteed ones and then "
                             f"the options, but they're {listed}")
        return self

    @model_validator(mode="after")
    def _opt_outs_come_between_guaranteed_seasons(self) -> "GuaranteedContract":
        guaranteed = {salary.season for salary in self.salaries}
        for season in self.opt_outs_after:
            if not {season, season + 1} <= guaranteed:
                raise ValueError(f"an opt-out after {season} must come between two of its "
                                 f"guaranteed seasons")
        return self


def _listed(seasons: Sequence[int]) -> str:
    """`seasons` as a sentence lists them: 2027, 2028 and 2029."""
    *rest, last = map(str, seasons)
    return f"{', '.join(rest)} and {last}" if rest else last


class ContractRow(StrictModel):
    """A target's contract, as a contract row records it, or that a hitter signed overseas."""

    mlbam_id: int = Field(description="The hitter's MLBAM ID, as the snapshot gives it.")
    name: str = Field(description="The hitter's name as the snapshot gives it, so a reviewer "
                                  "can tell whose row it is.")
    team: TeamAsOfLockout | None = Field(description="Their team as of the lockout. Null for a "
                                                     "free agent or a hitter who signed overseas, "
                                                     "and only for them.")
    contract: Annotated[FreeAgent | SignedOverseas | TeamControl | EstimatedTeamControl
                        | GuaranteedContract, Field(discriminator="kind")]

    @model_validator(mode="after")
    def _only_a_free_agent_or_a_hitter_signed_overseas_has_no_team(self) -> "ContractRow":
        if isinstance(self.contract, FreeAgent | SignedOverseas):
            if self.team is not None:
                who = "a hitter who signed overseas" if self.signed_overseas else "a free agent"
                raise ValueError(f"{who} has no team as of the lockout, so their team is null")
        elif self.team is None:
            raise ValueError("only a free agent or a hitter who signed overseas has no team as of "
                             "the lockout")
        return self

    @property
    def signed_overseas(self) -> bool:
        """Whether the row keeps its hitter out of every pool, rather than giving a target's
        contract."""
        return isinstance(self.contract, SignedOverseas)

    def citations(self) -> list[Citation]:
        """Every report the row cites, for its team and its contract."""
        team = self.team.sources if self.team else []
        contract = [] if isinstance(self.contract, EstimatedTeamControl) else self.contract.sources
        return team + contract


class ContractRows(RootModel[list[ContractRow]]):
    """The contract rows, one for each target and each hitter who signed overseas, by MLBAM ID
    (ADR-0002)."""


class TeamControlEstimate(StrictModel):
    """Team control that no report states, as the snapshot carries it: worked out from the
    hitter's MLB debut year (ADR-0002). The board badges it as estimated, with its rule."""

    kind: Literal["estimated team control"]
    debut: int = Field(description="The year of the hitter's first MLB game, from the Chadwick "
                                   "register.")
    last_season: int = Field(description="The last season before the hitter can become a free "
                                         "agent: six after their debut year.")


class Contract(StrictModel):
    """A target's contract, as the snapshot carries it from their contract row, with estimated
    team control worked out."""

    team: TeamAsOfLockout | None = Field(description="Their team as of the lockout. Null for a "
                                                     "free agent, and only for one.")
    terms: Annotated[FreeAgent | TeamControl | TeamControlEstimate | GuaranteedContract,
                     Field(discriminator="kind")] = Field(
        description="What they're owed from the first projected season, or that they're a free "
                    "agent.")


# Sentence-boundary pattern that avoids tripping on common abbreviations like St. Louis, Jr.,
# Sr., Mr., Dr., vs., or single-letter initials like J.D.
_MULTI_SENTENCE = re.compile(
    r"(?:[!?]\s+\S|(?<!\bSt)(?<!\bJr)(?<!\bSr)(?<!\bMr)(?<!\bDr)(?<!\bvs)(?<!\b[A-Z])\.\s+[A-Z])"
)


def _validate_trade_summary(summary: str) -> str:
    """Checks that a trade-report summary is one non-blank plain-text sentence."""
    stripped = summary.strip()
    if not stripped:
        raise ValueError("summary must not be blank")
    if stripped != summary:
        raise ValueError("summary must not have leading or trailing whitespace")
    if "\n" in stripped or "\r" in stripped:
        raise ValueError("summary must be a single line")
    if _MULTI_SENTENCE.search(stripped):
        raise ValueError("summary must be a single sentence")
    return summary


class TradeReportRow(StrictModel):
    """A target's trade report, as data/trade-reports.json records it (ADR-0011)."""

    mlbam_id: int = Field(description="The hitter's MLBAM ID, as the snapshot gives it.")
    name: str = Field(description="The hitter's name as the snapshot gives it, so a reviewer "
                                  "can tell whose row it is.")
    summary: str = Field(
        description="A one-sentence plain-text summary of what the cited reports say about "
                    "the selling team's willingness to trade the hitter.")
    sources: Citations

    @model_validator(mode="after")
    def _summary_is_one_plain_sentence(self) -> "TradeReportRow":
        _validate_trade_summary(self.summary)
        return self


class TradeReportRows(RootModel[list[TradeReportRow]]):
    """The trade reports, curated by hand for targets under contract, by MLBAM ID (ADR-0011)."""


class TradeReport(StrictModel):
    """Current-offseason public reporting that a target's team is open to trading them, as the
    snapshot carries it from their trade report row (ADR-0011)."""

    summary: str = Field(
        description="A one-sentence plain-text summary of what the cited reports say about "
                    "the selling team's willingness to trade the hitter.")
    sources: Citations

    @model_validator(mode="after")
    def _summary_is_one_plain_sentence(self) -> "TradeReport":
        _validate_trade_summary(self.summary)
        return self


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


class LahmanHitterSeason(HitterSeason):
    """A season of a hitter's from Lahman."""

    source: Literal["lahman"]


class SavantHitterSeason(HitterSeason):
    """A season of a hitter's from Savant, so © MLBAM."""

    model_config = ConfigDict(json_schema_extra=MLBAM)

    source: Literal["savant"]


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


class StatcastSeason(StrictModel):
    """A hitter's Statcast metrics for one season, so © MLBAM. None is a metric Savant left
    blank. Percentages run from 0 to 100, speeds are in mph and the launch angle is in
    degrees."""

    model_config = ConfigDict(json_schema_extra=MLBAM)

    season: int
    # wOBA and xwOBA as Savant works them out, by its own weights. A season's `woba` is by
    # the snapshot's, so only these two compare with each other.
    savant_woba: float | None
    savant_xwoba: float | None
    expected_avg: float | None
    expected_slg: float | None
    exit_velocity: float | None
    launch_angle: float | None
    sweet_spot_pct: float | None
    barrel_pct: float | None
    hard_hit_pct: float | None
    gb_pct: float | None
    fb_pct: float | None
    pull_pct: float | None
    k_pct: float | None
    bb_pct: float | None
    whiff_pct: float | None
    chase_pct: float | None
    bat_speed: float | None
    squared_up_pct: float | None


class FlagTrigger(StrictModel):
    """A fact that set off an upside flag, with the threshold it reached."""

    metric: Literal["xwoba_lead", "hard_hit_pct", "gb_pct"]
    value: float
    threshold: float


UpsideFlagRule = Literal["xwoba_ahead_of_woba", "hard_contact_on_the_ground"]


class UpsideFlag(StrictModel):
    """A sign that a regular's underlying Statcast metrics run ahead of their results, from
    one season, so © MLBAM."""

    model_config = ConfigDict(json_schema_extra=MLBAM)

    rule: UpsideFlagRule
    triggers: list[FlagTrigger]


class UpsideFlagThresholds(StrictModel):
    """The least a regular needs for each upside flag. Hard contact on the ground needs both
    of its rates."""

    min_pa: int
    # xwOBA minus wOBA, both as Savant works them out.
    xwoba_lead: float
    # Percentages, from 0 to 100.
    hard_hit_pct: float
    gb_pct: float


class Hitter(StrictModel):
    mlbam_id: int
    # None for a hitter Lahman hasn't published a season for yet.
    lahman_id: str | None
    name: str
    # Their primary position in the latest season, by their outs in Savant's fielding file.
    position: Position = Field(json_schema_extra=MLBAM)
    # The team Savant's baserunning file lists them under in the latest season, by its
    # abbreviation, such as LAD: for a hitter traded during it, the last team they batted for.
    # None for a hitter it has no row for.
    team: str | None = Field(json_schema_extra=MLBAM)
    seasons: list[Annotated[LahmanHitterSeason | SavantHitterSeason,
                            Field(discriminator="source")]]
    # Every projection rests on Savant's lines and run values as well as Lahman's lines.
    projection: Projection = Field(json_schema_extra=MLBAM)
    # Their contract, from their contract row. None for a hitter with no row, who isn't any
    # club's target.
    contract: Contract | None = None
    # Current-offseason public reporting that their team is open to trading them (ADR-0011).
    # None when no trade report is on file.
    trade_report: TradeReport | None = None
    # Their Statcast metrics in the latest season. None for a hitter Savant's file lacks.
    statcast: StatcastSeason | None
    # The upside flags they carry, from the latest season. Only a regular can carry one.
    upside_flags: list[UpsideFlag]

    def pa_in(self, season: int) -> int:
        """Their PA in `season`. A hitter with no line for it had none."""
        return next((line.pa for line in self.seasons if line.season == season), 0)

    def projected_war(self, season: int) -> float:
        """Their Projected WAR (approx.) for `season`, one Marcel projects."""
        return next(line.war for line in self.projection.seasons if line.season == season)


class PositionalNeed(StrictModel):
    """A position where the club's best 2027 Projected WAR (approx.) is below the median of
    regulars there (ADR-0009), with the two figures behind it."""

    position: Position
    # The best 2027 Projected WAR (approx.) of the club's hitters at the position, regulars or
    # not. Where the club has none, it's 0, replacement level.
    club_best: float
    # The median 2027 Projected WAR (approx.) of the regulars at the position, the club's
    # own included.
    regulars_median: float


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


class LahmanLeagueContext(LeagueContext):
    """A season's league context, from Lahman's lines."""

    source: Literal["lahman"]


class SavantLeagueContext(LeagueContext):
    """A season's league context, from Savant's lines, so © MLBAM."""

    model_config = ConfigDict(json_schema_extra=MLBAM)

    source: Literal["savant"]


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


class FlagGroup(StrictModel):
    """How a group of hitters did against Marcel's projections of their wOBA."""

    hitters: int
    # The share whose wOBA beat its projection, from 0 to 1, and the mean of wOBA minus its
    # projection. None for a group with no hitters.
    beat_projection: float | None
    mean_difference: float | None


class FlagBacktest(StrictModel):
    """Whether the upside flags have worked: regulars flagged on the season before `season`,
    against Marcel's projections of `season`. Every hitter was a regular in both seasons."""

    season: int
    any_flag: FlagGroup
    xwoba_ahead_of_woba: FlagGroup
    hard_contact_on_the_ground: FlagGroup
    unflagged: FlagGroup


class PositionalAdjustment(StrictModel):
    """The standard positional adjustment for a position: the runs a full season there is
    worth against the average position."""

    position: Position
    runs: float


class WarInputs(StrictModel):
    """What every hitter's Projected WAR (approx.) is worked out with: the latest season's
    run environment, how fielding and baserunning are regressed, the framing factor, the
    replacement level and the standard positional adjustments."""

    # The latest season's runs per nine innings, to three decimals. Its runs and innings
    # come from Savant's files.
    runs_per_nine_innings: float = Field(json_schema_extra=MLBAM)
    # Tango's runs per win: 1.5 x runs per nine innings + 3, to two decimals.
    runs_per_win: float = Field(json_schema_extra=MLBAM)
    # The PA one lineup spot gets in a full season of 1458 innings, the season the
    # positional adjustments are for, in the latest season's league. To one decimal.
    full_season_pa: float = Field(json_schema_extra=MLBAM)
    # The outs a team gets in the field in that full season: three an inning.
    full_season_outs: int
    # The average fielding and baserunning added to a hitter's weighted outs in the field
    # and weighted PA, as Marcel adds the league average to their weighted PA.
    fielding_regression_outs: int
    baserunning_regression_pa: int
    # What a run of catchers' framing before the ABS challenge system counts for in their
    # fielding: the standard deviation of catchers' framing runs since ABS over their
    # standard deviation before it, to two decimals. 1 when there's no spread before it to
    # scale. It comes from Savant's fielding files.
    pre_abs_framing_factor: float = Field(json_schema_extra=MLBAM)
    replacement_runs_per_600_pa: float
    positional_adjustments: list[PositionalAdjustment]

    def positional_adjustment(self, position: Position) -> float:
        """The standard positional adjustment for `position`, in runs per full season."""
        return next(adjustment.runs for adjustment in self.positional_adjustments
                    if adjustment.position == position)


class Snapshot(StrictModel):
    """The derived data the board serves, built from the sources at one point in time.
    It's licensed CC BY-SA 3.0, as an adaptation of the Lahman Baseball Database. Fields
    and rows marked "x-copyright": "© MLBAM" are derived, even in part, from MLB Advanced
    Media's data in Baseball Savant's files, and that license excludes them (ADR-0005)."""

    # Bump on every breaking change to the snapshot's shape. Being a literal, it
    # appears in the JSON Schema, so a snapshot of another version fails validation.
    schema_version: Literal[16] = 16
    built_at: AwareDatetime
    season: int
    # Every season anyone batted in, oldest first.
    league: list[Annotated[LahmanLeagueContext | SavantLeagueContext,
                           Field(discriminator="source")]]
    war_inputs: WarInputs
    # How much more 2027 Projected WAR (approx.) than a club's best at a need makes a hitter
    # an upgrade. Every club's pool uses the same one.
    upgrade_margin: float
    hitters: list[Hitter]
    # None when no hitter could be scored, which fails CI's backtest gate. Its actuals and
    # the league of the season before come from Savant's files.
    backtest: Backtest | None = Field(json_schema_extra=MLBAM)
    upside_flag_thresholds: UpsideFlagThresholds
    flag_backtest: FlagBacktest = Field(json_schema_extra=MLBAM)


class Pool(StrictModel):
    """A club's positional needs and its pool, worked out from the snapshot by the pool rules
    (ADR-0009). Each club has its own, in its folder beside its club profile. It's derived from
    the snapshot, so it's licensed as the snapshot is. All of it rests on the positions, teams
    and projections that MLB Advanced Media's data feeds, so all of it is marked
    "x-copyright": "© MLBAM", and CC BY-SA doesn't cover it (ADR-0005)."""

    # The club's positional needs, in the scorer's order. They rest on its 2026 roster.
    positional_needs: list[PositionalNeed] = Field(json_schema_extra=MLBAM)
    # The MLBAM IDs of the club's targets, in ascending order. A hitter is on the club, and so
    # not its target, if their 2026 team is the club or their contract row's team is. A hitter
    # whose contract row says they signed overseas is no club's target.
    targets: list[int] = Field(json_schema_extra=MLBAM)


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


def club_profile_schema() -> dict:
    """The JSON Schema for the club profile, which the app's type is generated from."""
    return ClubProfile.model_json_schema(mode="serialization")


def contract_rows_schema() -> dict:
    """The JSON Schema for the contract rows, which an editor can check them against as
    they're written."""
    return ContractRows.model_json_schema(mode="serialization")


def trade_report_rows_schema() -> dict:
    """The JSON Schema for the trade reports, which an editor can check them against as
    they're written."""
    return TradeReportRows.model_json_schema(mode="serialization")


def pool_schema() -> dict:
    """The JSON Schema for a club's pool, one for every club, which the app's type is generated
    from."""
    return Pool.model_json_schema(mode="serialization")


def snapshot_schema() -> dict:
    """The JSON Schema for the written snapshot, generated from the models above."""
    return Snapshot.model_json_schema(mode="serialization")
