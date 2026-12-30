"""Builds the snapshot, its provenance manifest and each club's pool from the source files."""

import csv
import hashlib
import io
import json
from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

from roster_pipeline import (backtest, linear_weights, marcel, overlap, pool, savant,
                             upside_flags, war)
from roster_pipeline.clubs import CLUBS_FOLDER, pool_file, read_clubs
from roster_pipeline.contracts import (ROWS_FILE, contract_row_problems, snapshot_contract,
                                       well_formed_rows)
from roster_pipeline.trade_reports import (TRADE_REPORTS_FILE, snapshot_trade_report,
                                           trade_report_problems, well_formed_trade_reports)
from roster_pipeline.brief_models import briefs_schema
from roster_pipeline.plan_models import plans_schema
from roster_pipeline.models import (
    ClubProfile,
    Contract,
    ContractRow,
    ContractRows,
    EstimatedTeamControl,
    Hitter,
    LeagueContext,
    Manifest,
    OverlapCheck,
    Pool,
    Position,
    ProjectedSeason,
    Projection,
    SeasonLine,
    Snapshot,
    StatcastSeason,
    Source,
    TradeReport,
    UnmatchedPlayer,
    WarInputs,
    WobaWeights,
    club_profile_schema,
    contract_rows_schema,
    pool_schema,
    snapshot_schema,
    trade_report_rows_schema,
)

# The season Savant fills, because Lahman hasn't published it yet.
SAVANT_SEASON = 2026
# How many seasons the player card shows, the latest last, as the app's SEASONS_SHOWN does. The
# snapshot covers them: the one Savant fills, and those before it, which Lahman has published.
# They take in the seasons the backtest projects the Savant season from.
SEASONS_SHOWN = 5
SNAPSHOT_SEASONS = tuple(range(SAVANT_SEASON - SEASONS_SHOWN + 1, SAVANT_SEASON + 1))
LAHMAN_SEASONS = SNAPSHOT_SEASONS[:-1]
BACKTEST_LAST = backtest.seasons_before(SAVANT_SEASON)[-1]
# Projected seasons: the valuation horizon is at most six.
FIRST_PROJECTED = SAVANT_SEASON + 1
LAST_PROJECTED = SAVANT_SEASON + 6
# The seasons Marcel projects the first of them from, most recent first, which fielding and
# baserunning are weighted over too.
MARCEL_SEASONS = tuple(reversed(backtest.seasons_before(FIRST_PROJECTED)))
# Savant's exports cover the seasons Marcel projects from, for their fielding and baserunning.
# The overlap check compares the sources in those of them Lahman covers too.
SAVANT_SEASONS = tuple(backtest.seasons_before(FIRST_PROJECTED))
OVERLAP_SEASONS = tuple(season for season in LAHMAN_SEASONS if season in SAVANT_SEASONS)
# The first season of MLB's ABS challenge system, which left catchers less to frame, and the
# seasons Marcel projects from before it and since. Catchers' framing in those before it
# counts for the framing factor.
ABS_CHALLENGE_FIRST_SEASON = 2026
PRE_ABS_SEASONS = tuple(s for s in MARCEL_SEASONS if s < ABS_CHALLENGE_FIRST_SEASON)
ABS_SEASONS = tuple(s for s in MARCEL_SEASONS if s >= ABS_CHALLENGE_FIRST_SEASON)

# The files a build writes into its output directory, which a refresh commits with each club's
# pool.
SNAPSHOT_FILE = "snapshot.json"
SCHEMA_FILE = "snapshot.schema.json"
MANIFEST_FILE = "manifest.json"
CLUB_SCHEMA_FILE = "club.schema.json"
POOL_SCHEMA_FILE = "pool.schema.json"
CONTRACTS_SCHEMA_FILE = "contracts.schema.json"
TRADE_REPORTS_SCHEMA_FILE = "trade-reports.schema.json"
BRIEFS_SCHEMA_FILE = "briefs.schema.json"
PLANS_SCHEMA_FILE = "plans.schema.json"
WRITTEN_FILES = (SNAPSHOT_FILE, SCHEMA_FILE, MANIFEST_FILE, CLUB_SCHEMA_FILE, POOL_SCHEMA_FILE,
                 CONTRACTS_SCHEMA_FILE, TRADE_REPORTS_SCHEMA_FILE, BRIEFS_SCHEMA_FILE,
                 PLANS_SCHEMA_FILE)

Rows = list[dict[str, str]]
# Each season's Lahman lines, by Lahman ID.
LahmanLines = dict[int, dict[str, SeasonLine]]


def build(sources_dir: Path, out_dir: Path, *, clubs: Sequence[ClubProfile], rows_json: str,
          built_at: datetime, pipeline_sha: str,
          trade_reports_json: str = "[]",
          rows_may_disagree: bool = False) -> tuple[Snapshot, Manifest]:
    """Builds the snapshot, its schema, the provenance manifest, and the club profile's, the
    pool's, the contract rows' and the trade reports' schemas into `out_dir`, and the pool of
    each of `clubs` into the club's folder in `out_dir`'s clubs directory. Returns the snapshot
    and the manifest. It writes nothing unless every check passes.

    `rows_json` is the contract rows file's text, and `trade_reports_json` is the trade reports
    file's text. Each hitter with a row carries its contract and trade report. The build stops if
    the contract check or trade-report check finds a problem against every club's pool. With
    `rows_may_disagree`, as a refresh builds, a row that's no club's target (including one whose
    hitter left the snapshot) and a target with no row don't stop it: they're drafted on the
    refresh's PR.

    `built_at` and `pipeline_sha` are the build time and the pipeline's git commit,
    which the manifest records. The caller supplies them so the build stays repeatable.
    """
    sources = _SourceReader(sources_dir)
    identities = _Identities(sources.read("lahman/People.csv"),
                             sources.read_all("chadwick/people-*.csv"))
    lahman_lines = _lahman_lines(sources.read("lahman/Batting.csv"), identities)
    appearances = sources.read("lahman/Appearances.csv")
    pitching_seasons = _pitching_seasons(appearances)
    pitchers = _pitchers(appearances, pitching_seasons)
    exports = savant.load(sources.read_table, SAVANT_SEASONS)
    overlap_check = _overlap_check(lahman_lines, exports, identities)
    league = _league(lahman_lines, exports, pitching_seasons)
    # A season nobody batted in has no league to derive weights from, and no lines to weigh.
    contexts = [linear_weights.league_context(league[season])
                for season in SNAPSHOT_SEASONS if league[season].pa]
    weights = {context.season: context.weights for context in contexts}
    latest = _latest_season(league[SAVANT_SEASON],
                            {c.season: c for c in contexts}[SAVANT_SEASON], exports)
    linked, unmatched = _linked_hitters(lahman_lines, exports, identities, pitchers)
    run_values = _RunValues.read(exports, latest.war_inputs.pre_abs_framing_factor)
    # Malformed rows are left out here, and the checks below stop the build on them.
    rows = {row.mlbam_id: row for row in well_formed_rows(rows_json)}
    contracts = _contracts(linked, rows, identities)
    trade_reports = {row.mlbam_id: snapshot_trade_report(row)
                     for row in well_formed_trade_reports(trade_reports_json)}
    # The season before plays the part the Savant season plays on the board, so its league is
    # everyone in Savant's batting file for it too.
    backtest_league = {**league, BACKTEST_LAST: _savant_league(exports, BACKTEST_LAST)}
    backtest_hitters = {hitter.mlbam_id: backtest.Hitter(lines=hitter.lines,
                                                         birth_year=hitter.birth_year)
                        for hitter in linked}
    snapshot = Snapshot(
        built_at=built_at, season=SAVANT_SEASON,
        league=[{**context.model_dump(), "source": _source(context.season)}
                for context in contexts],
        war_inputs=latest.war_inputs,
        upgrade_margin=pool.UPGRADE_MARGIN,
        hitters=[_hitter(hitter, league, weights, latest, run_values,
                         contracts.get(hitter.mlbam_id),
                         trade_reports.get(hitter.mlbam_id))
                 for hitter in linked],
        backtest=backtest.run(
            list(backtest_hitters.values()),
            season=SAVANT_SEASON,
            league=backtest_league, published_league=league, weights=weights),
        upside_flag_thresholds=upside_flags.THRESHOLDS,
        flag_backtest=upside_flags.flag_backtest(
            [(backtest_hitters[mlbam_id], statcast)
             for mlbam_id, statcast in exports.statcast_lines(BACKTEST_LAST).items()
             if mlbam_id in backtest_hitters],
            season=SAVANT_SEASON, league=backtest_league, weights=weights),
    )
    manifest = Manifest(
        built_at=built_at,
        pipeline_sha=pipeline_sha,
        snapshot_schema_version=snapshot.schema_version,
        source_sha256=sources.sha256(),
        unmatched=unmatched,
        overlap_check=overlap_check,
    )
    pools = {club.abbreviation: pool.club_pool(snapshot, club, list(rows.values()))
             for club in clubs}
    if problems := contract_row_problems(rows_json, snapshot.hitters, pools,
                                         rows_may_disagree=rows_may_disagree):
        raise ValueError(f"The contract check found problems with {ROWS_FILE}:\n"
                         + "\n".join(f"  {problem}" for problem in problems))
    if problems := trade_report_problems(trade_reports_json, snapshot.hitters, pools,
                                         season=SAVANT_SEASON,
                                         rows_may_disagree=rows_may_disagree):
        raise ValueError(f"The trade-report check found problems with {TRADE_REPORTS_FILE}:\n"
                         + "\n".join(f"  {problem}" for problem in problems))
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / SNAPSHOT_FILE).write_text(snapshot.model_dump_json(indent=2) + "\n")
    (out_dir / SCHEMA_FILE).write_text(json.dumps(snapshot_schema(), indent=2) + "\n")
    (out_dir / MANIFEST_FILE).write_text(manifest.model_dump_json(indent=2) + "\n")
    (out_dir / CLUB_SCHEMA_FILE).write_text(json.dumps(club_profile_schema(), indent=2) + "\n")
    (out_dir / POOL_SCHEMA_FILE).write_text(json.dumps(pool_schema(), indent=2) + "\n")
    (out_dir / CONTRACTS_SCHEMA_FILE).write_text(
        json.dumps(contract_rows_schema(), indent=2) + "\n")
    (out_dir / TRADE_REPORTS_SCHEMA_FILE).write_text(
        json.dumps(trade_report_rows_schema(), indent=2) + "\n")
    (out_dir / BRIEFS_SCHEMA_FILE).write_text(
        json.dumps(briefs_schema(), indent=2) + "\n")
    (out_dir / PLANS_SCHEMA_FILE).write_text(
        json.dumps(plans_schema(), indent=2) + "\n")
    _write_pools(out_dir, pools)
    return snapshot, manifest


def build_pools(data_dir: Path) -> dict[str, Pool]:
    """Builds the pool of every club in `data_dir`'s clubs directory from the snapshot and the
    contract rows in `data_dir`, with neither the source files nor a refresh, and writes each in
    its club's folder. Returns them, by the club's abbreviation. It writes nothing unless every
    club's pool can be worked out.

    The rows and the pools may disagree: a new club's pool says which rows it needs, and CI's
    contract check lists them."""
    snapshot = Snapshot.model_validate_json((data_dir / SNAPSHOT_FILE).read_text())
    rows = ContractRows.model_validate_json((data_dir / ROWS_FILE).read_text()).root
    pools = {club.abbreviation: pool.club_pool(snapshot, club, rows)
             for club in read_clubs(data_dir / CLUBS_FOLDER)}
    _write_pools(data_dir, pools)
    return pools


def _write_pools(data_dir: Path, pools: dict[str, Pool]) -> None:
    """Writes each club's pool in `pools`, by the club's abbreviation, into its folder under
    `data_dir`."""
    for abbreviation, club_pool in pools.items():
        path = pool_file(data_dir, abbreviation)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(club_pool.model_dump_json(indent=2) + "\n")


class _Identities:
    """Links players across Lahman's People file and the Chadwick register, through
    Baseball-Reference IDs: Lahman's own playerID isn't always one. A blank ID never
    matches."""

    def __init__(self, people: Rows, register: Rows):
        self.people = {row["playerID"]: row for row in people}
        self._people_by_bbref = {row["bbrefID"]: row for row in people if row["bbrefID"]}
        self._register_by_mlbam = {int(row["key_mlbam"]): row for row in register
                                   if row["key_mlbam"]}
        # Most register rows have no Baseball-Reference ID, so blanks are left out rather
        # than all landing on one key.
        self._register_by_bbref = {row["key_bbref"]: row for row in register
                                   if row["key_bbref"]}

    def mlbam_id(self, player_id: str) -> int | None:
        """The MLBAM ID the register gives the Lahman player, if it links them."""
        registered = self._register_by_bbref.get(self.people[player_id]["bbrefID"])
        return int(registered["key_mlbam"]) if registered and registered["key_mlbam"] else None

    def registered(self, mlbam_id: int) -> dict[str, str] | None:
        """The register's row for the MLBAM ID, if it has one."""
        return self._register_by_mlbam.get(mlbam_id)

    def lahman_person(self, registered: dict[str, str]) -> dict[str, str] | None:
        """Lahman's People row for the register's person, if Lahman has them."""
        return self._people_by_bbref.get(registered["key_bbref"])


def _lahman_lines(batting: Rows, identities: _Identities) -> LahmanLines:
    """Each Lahman season's lines. Every player with a plate appearance must have a
    People row, since there'd be no name or ID to link them by."""
    if any(int(row["yearID"]) == SAVANT_SEASON for row in batting):
        # Lahman wins for every season it covers, so switching would change the season's
        # lines. That's a refresh with a comparison report, never a plain rebuild.
        raise ValueError(
            f"lahman/Batting.csv now has {SAVANT_SEASON}, the season Savant fills. "
            "Switching it to Lahman is a refresh with a comparison report: see "
            "pipeline/README.md."
        )
    # Only these seasons' rows are parsed, so blanks in early seasons can't matter.
    lines = {
        season: _season_lines([row for row in batting if int(row["yearID"]) == season], season)
        for season in LAHMAN_SEASONS
    }
    nameless = sorted({player_id for season_lines in lines.values()
                       for player_id, line in season_lines.items()
                       if line.pa > 0 and player_id not in identities.people})
    if nameless:
        raise ValueError("lahman/Batting.csv has players with no row in "
                         f"lahman/People.csv: {', '.join(nameless)}")
    return lines


def _overlap_check(lahman_lines: LahmanLines, exports: savant.SavantExports,
                   identities: _Identities) -> OverlapCheck:
    """The overlap check for every season both sources cover. Any mismatch stops the
    build, and the error lists them all."""
    mismatches = []
    seasons = []
    for season in OVERLAP_SEASONS:
        lahman_by_mlbam: dict[int, SeasonLine] = {}
        # Lahman's names win over Savant's.
        names = exports.player_names(season)
        for player_id, line in lahman_lines[season].items():
            if line.pa == 0:
                continue
            person = identities.people[player_id]
            mlbam_id = identities.mlbam_id(player_id)
            if mlbam_id is not None:
                lahman_by_mlbam[mlbam_id] = line
                names[mlbam_id] = _name(person)
            elif line.pa >= overlap.MUST_BE_IN_SAVANT_PA:
                mismatches.append(f"{season} {_name(person)} (Lahman {player_id}): in Lahman "
                                  f"with {line.pa} PA, but the register has no MLBAM ID for "
                                  "them.")
        result, season_mismatches = overlap.compare(season, lahman_by_mlbam,
                                                    exports.batting_lines(season), names)
        seasons.append(result)
        mismatches += season_mismatches
    if mismatches:
        raise ValueError(
            f"The overlap check failed: Lahman and Savant differ by more than "
            f"{overlap.TOLERANCE} for these players.\n"
            + "\n".join(f"  {mismatch}" for mismatch in mismatches)
        )
    return OverlapCheck(tolerance=overlap.TOLERANCE, seasons=seasons)


def _league(lahman_lines: LahmanLines, exports: savant.SavantExports,
            pitching_seasons: set[tuple[str, int]]) -> dict[int, SeasonLine]:
    """Each season's league totals, for Marcel's league average.

    Lahman's seasons leave out that season's pitchers, as Marcel does. Savant's season
    is everyone in its batting file: Lahman has no appearances for it yet, and with the
    universal DH, pitchers hardly bat.
    """
    league = {season: SeasonLine.added(season, [
                  line for player_id, line in lines.items()
                  if (player_id, season) not in pitching_seasons])
              for season, lines in lahman_lines.items()}
    league[SAVANT_SEASON] = _savant_league(exports, SAVANT_SEASON)
    return league


def _savant_league(exports: savant.SavantExports, season: int) -> SeasonLine:
    """The season's league totals from everyone in Savant's batting file for it."""
    return SeasonLine.added(season, exports.batting_lines(season).values())


@dataclass(frozen=True)
class _LinkedHitter:
    """A hitter in Savant's batting file for the season it fills, linked to their Lahman
    lines, with every season's line the build reads, by season."""

    mlbam_id: int
    lahman_id: str | None
    name: str
    birth_year: int
    lines: dict[int, SeasonLine]


def _linked_hitters(lahman_lines: LahmanLines, exports: savant.SavantExports,
                    identities: _Identities, pitchers: set[str]
                    ) -> tuple[list[_LinkedHitter], list[UnmatchedPlayer]]:
    """The hitters and the unmatched players for the manifest, in MLBAM ID order.

    Everyone in Savant's batting file for the season it fills is a hitter, a pitcher
    left out by rule, or an unmatched player. Nobody is dropped silently.
    """
    names = exports.player_names(SAVANT_SEASON)
    hitters: list[_LinkedHitter] = []
    unmatched: list[UnmatchedPlayer] = []
    no_birth_year: list[str] = []
    for mlbam_id, line in sorted(exports.batting_lines(SAVANT_SEASON).items()):
        registered = identities.registered(mlbam_id)
        if registered is None:
            unmatched.append(UnmatchedPlayer(mlbam_id=mlbam_id, name=names[mlbam_id],
                                             reason="not_in_register"))
            continue
        person = identities.lahman_person(registered)
        if person is None:
            # Lahman hasn't published a season for them yet.
            lahman_id = None
            name = f"{registered['name_first']} {registered['name_last']}"
            seasons = [line]
            birth_year = registered["birth_year"]
        else:
            lahman_id = person["playerID"]
            if lahman_id in pitchers:
                continue
            name = _name(person)
            seasons = [*(lines[lahman_id] for lines in lahman_lines.values()
                         if lahman_id in lines and lines[lahman_id].pa > 0), line]
            birth_year = person["birthYear"]
        if not birth_year:
            no_birth_year.append(f"{name} (MLBAM {mlbam_id})")
            continue
        hitters.append(_LinkedHitter(mlbam_id=mlbam_id, lahman_id=lahman_id, name=name,
                                     birth_year=int(birth_year),
                                     lines={season.season: season for season in seasons}))
    if no_birth_year:
        raise ValueError("lahman/People.csv or the Chadwick register has no birth year for "
                         "these hitters, so Marcel can't age them: "
                         + ", ".join(no_birth_year))
    return hitters, unmatched


@dataclass(frozen=True)
class _LatestSeason:
    """What the latest season gives every hitter: the league context their projection is
    restated against, what Projected WAR (approx.) is worked out with, every fielder's outs
    at each position, for their position, every runner's team and every hitter's Statcast
    metrics. The last three are by MLBAM ID."""

    context: LeagueContext
    war_inputs: WarInputs
    fielding_outs: dict[int, dict[Position, int]]
    teams: dict[int, str]
    statcast: dict[int, StatcastSeason]


def _latest_season(totals: SeasonLine, context: LeagueContext,
                   exports: savant.SavantExports) -> _LatestSeason:
    """The latest season, from its league totals and context and Savant's files for it.
    The factor catchers' framing before ABS is scaled by comes from Savant's fielding
    files for every season Marcel projects from."""
    fielding_outs = exports.fielding_outs(SAVANT_SEASON)
    catchers_outs = sum(outs["C"] for outs in fielding_outs.values())
    if not catchers_outs:
        raise ValueError(
            f"savant/fielding-run-value-{SAVANT_SEASON}.csv has no outs at catcher, so the "
            "league's innings can't be counted for Projected WAR (approx.). Download it "
            "again with scripts/download-savant.sh, for fielders at all positions."
        )
    return _LatestSeason(context=context,
                         war_inputs=war.inputs(totals, catchers_outs=catchers_outs,
                                               pre_abs_framing_factor=_pre_abs_framing_factor(
                                                   exports)),
                         fielding_outs=fielding_outs,
                         teams=exports.teams(SAVANT_SEASON),
                         statcast=exports.statcast_lines(SAVANT_SEASON))


def _pre_abs_framing_factor(exports: savant.SavantExports) -> float:
    """The framing factor, from every catcher's framing in each season Marcel projects
    from."""
    def framing(seasons: tuple[int, ...]) -> list[float]:
        return [runs for season in seasons
                for runs in exports.catchers_framing_runs(season).values()]
    return war.pre_abs_framing_factor(before_abs=framing(PRE_ABS_SEASONS),
                                      since_abs=framing(ABS_SEASONS))


@dataclass(frozen=True)
class _RunValues:
    """Savant's fielding and baserunning run values, in runs above average, in each season
    Marcel projects from, by season and MLBAM ID."""

    # Each fielder's Fielding Run Value, over their outs in the field.
    fielding: dict[int, dict[int, war.SeasonRuns]]
    # Each runner's baserunning run value.
    baserunning: dict[int, dict[int, float]]

    @classmethod
    def read(cls, exports: savant.SavantExports, pre_abs_framing_factor: float) -> "_RunValues":
        """The run values from Savant's files. Outs got while pitching don't count.

        A catcher's framing in a season before ABS counts for `pre_abs_framing_factor` of
        its runs, and since ABS, in full."""
        fielding = {}
        for season in MARCEL_SEASONS:
            factor = pre_abs_framing_factor if season in PRE_ABS_SEASONS else 1
            runs = exports.fielding_runs(season)
            framing = exports.catchers_framing_runs(season)
            fielding[season] = {
                mlbam_id: war.SeasonRuns(
                    war.with_framing_scaled(runs[mlbam_id], framing.get(mlbam_id, 0), factor),
                    sum(outs.values()))
                for mlbam_id, outs in exports.fielding_outs(season).items()}
        return cls(fielding=fielding,
                   baserunning={season: exports.baserunning_runs(season)
                                for season in MARCEL_SEASONS})

    def per_full_season(self, linked: _LinkedHitter, position: Position,
                        war_inputs: WarInputs) -> war.RunsPerFullSeason:
        """A full season of the hitter's baserunning and fielding at `position`.

        A season a hitter has no fielding row for counts as no outs, and a season they
        have no baserunning row for counts as no runs over their PA in it. Baserunning in a
        season with no PA, such as a pinch runner's, counts with no PA.
        """
        return war.RunsPerFullSeason(
            baserunning=war.baserunning_per_full_season(
                [war.SeasonRuns(self.baserunning[season].get(linked.mlbam_id, 0.0),
                                linked.lines[season].pa if season in linked.lines else 0)
                 for season in MARCEL_SEASONS], war_inputs),
            fielding=war.fielding_per_full_season(
                position, [self.fielding[season].get(linked.mlbam_id, war.SeasonRuns(0.0, 0))
                           for season in MARCEL_SEASONS], war_inputs),
        )


def _contracts(linked: Sequence[_LinkedHitter], rows: dict[int, ContractRow],
               identities: _Identities) -> dict[int, Contract]:
    """The contract each `linked` hitter with a contract row carries, by MLBAM ID, except one who
    signed overseas, who carries none. `rows` holds the rows by MLBAM ID. Estimated team control
    is worked out from the register's year of their first MLB game. It fails if the register has
    none for a hitter whose row needs it."""
    contracts = {}
    no_debut = []
    for hitter in linked:
        if (row := rows.get(hitter.mlbam_id)) is None or row.signed_overseas:
            continue
        # Every linked hitter is in the register.
        debut = identities.registered(hitter.mlbam_id)["mlb_played_first"]
        if isinstance(row.contract, EstimatedTeamControl) and not debut:
            no_debut.append(f"{hitter.name} (MLBAM {hitter.mlbam_id})")
            continue
        contracts[hitter.mlbam_id] = snapshot_contract(row, int(debut) if debut else None)
    if no_debut:
        raise ValueError("The Chadwick register has no MLB debut year for these hitters, whose "
                         "contract rows estimate their team control from it: "
                         + ", ".join(no_debut))
    return contracts


def _hitter(linked: _LinkedHitter, league: dict[int, SeasonLine],
            weights: dict[int, WobaWeights], latest: _LatestSeason,
            run_values: _RunValues, contract: Contract | None,
            trade_report: TradeReport | None = None) -> Hitter:
    """The hitter as the snapshot holds them: their position and team, the seasons it
    covers, their projection, and the `contract` they carry, if they have a contract row.

    `league` holds each season's league totals, for Marcel, `weights` each season's wOBA
    weights, and `run_values` each season's fielding and baserunning.
    """
    projection = marcel.project(list(linked.lines.values()), league,
                                birth_year=linked.birth_year,
                                first=FIRST_PROJECTED, last=LAST_PROJECTED)
    # A hitter who never took the field has no row in the fielding file.
    position = war.primary_position(latest.fielding_outs.get(linked.mlbam_id, {}),
                                    linked.lines[SAVANT_SEASON].g)
    per_full_season = run_values.per_full_season(linked, position, latest.war_inputs)
    statcast = latest.statcast.get(linked.mlbam_id)
    return Hitter(
        mlbam_id=linked.mlbam_id, lahman_id=linked.lahman_id, name=linked.name,
        position=position, team=latest.teams.get(linked.mlbam_id),
        seasons=[{**line.model_dump(), "woba": linear_weights.woba(line, weights[season]),
                  "source": _source(season)}
                 for season, line in linked.lines.items() if season in SNAPSHOT_SEASONS],
        # Marcel restates every projection against the latest season's league.
        projection=Projection(
            reliability=projection.reliability,
            baserunning_runs_per_full_season=per_full_season.baserunning,
            fielding_runs_per_full_season=per_full_season.fielding,
            seasons=[ProjectedSeason(
                         **line.model_dump(),
                         woba=linear_weights.woba(line, latest.context.weights),
                         **war.projected(line, position, latest.context, latest.war_inputs,
                                         per_full_season)._asdict())
                     for line in projection.seasons]),
        contract=contract,
        trade_report=trade_report,
        statcast=statcast,
        upside_flags=upside_flags.flags(statcast, linked.lines[SAVANT_SEASON].pa)
                     if statcast else [],
    )


def _source(season: int) -> Source:
    """Where the season's lines come from."""
    return "savant" if season == SAVANT_SEASON else "lahman"


def _name(person: dict[str, str]) -> str:
    """A Lahman person's name, as "First Last"."""
    return f"{person['nameFirst']} {person['nameLast']}"


class _SourceReader:
    """Reads the source CSVs, keeping a SHA-256 of each file for the manifest.

    The checksum is taken from the same bytes that are parsed, so it describes exactly
    what went into the snapshot.
    """

    def __init__(self, root: Path):
        self._root = root
        self._sha256: dict[str, str] = {}

    def read(self, name: str) -> list[dict[str, str]]:
        """The rows of `name`, a path under the sources directory."""
        _, rows = self.read_table(name)
        return rows

    def read_table(self, name: str) -> tuple[list[str], list[dict[str, str]]]:
        """The header and rows of `name`, a path under the sources directory."""
        data = (self._root / name).read_bytes()
        self._sha256[name] = hashlib.sha256(data).hexdigest()
        # Lahman's and Savant's files may start with a byte order mark; utf-8-sig drops it.
        reader = csv.DictReader(io.StringIO(data.decode("utf-8-sig"), newline=""))
        rows = list(reader)
        return list(reader.fieldnames or []), rows

    def read_all(self, pattern: str) -> list[dict[str, str]]:
        """The rows of every file matching `pattern`, in file name order. At least one must."""
        paths = sorted(self._root.glob(pattern))
        if not paths:
            raise FileNotFoundError(f"No source files match {pattern} in {self._root}")
        return [row for path in paths
                for row in self.read(path.relative_to(self._root).as_posix())]

    def sha256(self) -> dict[str, str]:
        """A checksum of every file read so far, by path, sorted so diffs stay clean."""
        return dict(sorted(self._sha256.items()))


def _pitching_seasons(appearances: Rows) -> set[tuple[str, int]]:
    """Each (player, season) in which the player's games pitched were at least half their
    games, all teams combined. A hitter who pitched in a blowout isn't one.

    Lahman leaves some early seasons' games blank, and a blank counts as none.
    """
    games: Counter[tuple[str, int]] = Counter()
    games_pitched: Counter[tuple[str, int]] = Counter()
    for row in appearances:
        key = (row["playerID"], int(row["yearID"]))
        games[key] += int(row["G_all"] or 0)
        games_pitched[key] += int(row["G_p"] or 0)
    return {key for key, total in games.items() if total and 2 * games_pitched[key] >= total}


def _pitchers(appearances: Rows, pitching_seasons: set[tuple[str, int]]) -> set[str]:
    """Players who pitched, by that rule, in the latest season Lahman has for them.

    Two-way players and players with no Appearances row stay hitters.
    """
    latest: dict[str, int] = {}
    for row in appearances:
        latest[row["playerID"]] = max(latest.get(row["playerID"], 0), int(row["yearID"]))
    return {player_id for player_id, season in latest.items()
            if (player_id, season) in pitching_seasons}


def _season_lines(batting: Rows, season: int) -> dict[str, SeasonLine]:
    """One line per player for the season, adding up stints with different teams."""
    totals_by_player: dict[str, Counter[str]] = {}
    for row in batting:
        totals = totals_by_player.setdefault(row["playerID"], Counter())
        for field, column in _LAHMAN_COLUMN_BY_FIELD.items():
            totals[field] += int(row[column])
    return {
        player_id: SeasonLine.from_counts(
            season, {field: totals[field] for field in _LAHMAN_COLUMN_BY_FIELD}
        )
        for player_id, totals in totals_by_player.items()
    }


_LAHMAN_COLUMN_BY_FIELD = {
    "g": "G", "ab": "AB", "r": "R", "h": "H", "doubles": "2B", "triples": "3B",
    "hr": "HR", "rbi": "RBI", "sb": "SB", "cs": "CS", "bb": "BB", "so": "SO",
    "ibb": "IBB", "hbp": "HBP", "sh": "SH", "sf": "SF", "gidp": "GIDP",
}
