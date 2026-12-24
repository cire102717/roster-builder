"""The Baseball Savant exports, as `scripts/download-savant.sh` downloads them, and the
checks that each file is the one the wizard asked for."""

from collections.abc import Callable, Sequence
from dataclasses import dataclass

from roster_pipeline.models import Position, SeasonLine

# Each export's columns, exactly as Savant writes them. A file with any other columns
# isn't the download the wizard asked for.
COLUMNS = {
    "batting": frozenset({
        "last_name, first_name", "player_id", "year", "ab", "pa", "hit", "double",
        "triple", "home_run", "strikeout", "walk", "b_rbi", "r_total_caught_stealing",
        "r_total_stolen_base", "b_catcher_interf", "b_game", "b_gnd_into_dp",
        "b_hit_by_pitch", "b_intent_walk", "b_sac_bunt", "b_sac_fly", "r_run",
    }),
    "fielding-run-value": frozenset({
        "name", "id", "total_runs", "inf_of_runs", "range_runs", "arm_runs", "dp_runs",
        "fielding_runs_prevented_on_rec1b", "catching_runs", "framing_runs",
        "throwing_runs", "blocking_runs", "abs_runs", "outs_total", "outs_2", "outs_3",
        "outs_4", "outs_5", "outs_6", "outs_7", "outs_8", "outs_9",
    }),
    "baserunning-run-value": frozenset({
        "player_id", "entity_name", "team_name", "start_year", "end_year",
        "runner_runs_tot", "runner_runs_XB", "runner_runs_SBX", "N_runner_moved",
        "runner_runs_XB_swipe", "runner_runs_XB_snipe", "runner_runs_XB_freeze",
        "N_runner_moved_XB", "runner_runs_SB2", "runner_runs_SB3",
        "simple_stolen_on_running_act_SB2", "simple_stolen_on_running_act_SB3",
        "N_runner_moved_SBX",
    }),
    "statcast": frozenset({
        "last_name, first_name", "player_id", "year", "woba", "xwoba", "xba", "xslg",
        "exit_velocity_avg", "launch_angle_avg", "sweet_spot_percent",
        "barrel_batted_rate", "hard_hit_percent", "groundballs_percent",
        "flyballs_percent", "pull_percent", "k_percent", "bb_percent", "whiff_percent",
        "oz_swing_percent", "avg_swing_speed", "squared_up_swing",
    }),
}

# The columns that give each row's season. A baserunning row covers a range of
# seasons, which must start and end in the file's season.
_SEASON_COLUMNS = {
    "batting": ("year",),
    "baserunning-run-value": ("start_year", "end_year"),
    "statcast": ("year",),
}

# The batting column for each season line field. PA is worked out instead.
_COLUMN_BY_FIELD = {
    "g": "b_game", "ab": "ab", "r": "r_run", "h": "hit", "doubles": "double",
    "triples": "triple", "hr": "home_run", "rbi": "b_rbi", "sb": "r_total_stolen_base",
    "cs": "r_total_caught_stealing", "bb": "walk", "so": "strikeout",
    "ibb": "b_intent_walk", "hbp": "b_hit_by_pitch", "sh": "b_sac_bunt", "sf": "b_sac_fly",
    "gidp": "b_gnd_into_dp",
}

# The fielding column for each position's outs, in the scorer's order: outs_2 is the
# catcher's. outs_total also counts outs got while pitching, which no column here does.
_OUTS_COLUMN_BY_POSITION: dict[Position, str] = {
    "C": "outs_2", "1B": "outs_3", "2B": "outs_4", "3B": "outs_5", "SS": "outs_6",
    "LF": "outs_7", "CF": "outs_8", "RF": "outs_9",
}

# The Statcast column for each metric. The metrics have names of their own because raw
# column names may not ship (ADR-0005).
_COLUMN_BY_METRIC = {
    "savant_woba": "woba", "savant_xwoba": "xwoba", "expected_avg": "xba",
    "expected_slg": "xslg", "exit_velocity": "exit_velocity_avg",
    "launch_angle": "launch_angle_avg", "sweet_spot_pct": "sweet_spot_percent",
    "barrel_pct": "barrel_batted_rate", "hard_hit_pct": "hard_hit_percent",
    "gb_pct": "groundballs_percent", "fb_pct": "flyballs_percent",
    "pull_pct": "pull_percent", "k_pct": "k_percent", "bb_pct": "bb_percent",
    "whiff_pct": "whiff_percent", "chase_pct": "oz_swing_percent",
    "swing_speed": "avg_swing_speed", "squared_up_pct": "squared_up_swing",
}

Rows = list[dict[str, str]]


@dataclass(frozen=True)
class StatcastLine:
    """A hitter's Statcast metrics for one season. None is a metric Savant left blank,
    which isn't zero. Percentages run from 0 to 100, speeds are in mph and the launch
    angle is in degrees."""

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
    swing_speed: float | None
    squared_up_pct: float | None


@dataclass(frozen=True)
class SavantExports:
    """Each export's rows, by season."""

    batting: dict[int, Rows]
    fielding_run_value: dict[int, Rows]
    baserunning_run_value: dict[int, Rows]
    statcast: dict[int, Rows]

    def batting_lines(self, season: int) -> dict[int, SeasonLine]:
        """The season's batting lines, by MLBAM ID.

        PA is counted as it is for Lahman, so it leaves out catcher's interference,
        which Savant's own PA includes.
        """
        return {
            int(row["player_id"]): SeasonLine.from_counts(
                season, {field: int(row[column]) for field, column in _COLUMN_BY_FIELD.items()}
            )
            for row in self.batting[season]
        }

    def fielding_outs(self, season: int) -> dict[int, dict[Position, int]]:
        """The outs each fielder in the season's fielding file got at each position, in
        the scorer's order, by MLBAM ID."""
        return {int(row["id"]): {position: int(row[column])
                                 for position, column in _OUTS_COLUMN_BY_POSITION.items()}
                for row in self.fielding_run_value[season]}

    def fielding_runs(self, season: int) -> dict[int, float]:
        """Each fielder's Fielding Run Value in the season, in runs above average at their
        positions, by MLBAM ID. Savant leaves it blank for a few fielders with only a
        handful of outs, and a blank counts as none."""
        return {int(row["id"]): float(row["total_runs"] or 0)
                for row in self.fielding_run_value[season]}

    def catchers_framing_runs(self, season: int) -> dict[int, float]:
        """Each catcher's framing runs in the season, which their Fielding Run Value
        includes, by MLBAM ID. A catcher is a fielder with outs at catcher, and a blank
        counts as none. In the real files, Savant gives framing to exactly those fielders."""
        return {int(row["id"]): float(row["framing_runs"] or 0)
                for row in self.fielding_run_value[season]
                if int(row[_OUTS_COLUMN_BY_POSITION["C"]])}

    def baserunning_runs(self, season: int) -> dict[int, float]:
        """Each runner's baserunning run value in the season, in runs above average, by
        MLBAM ID: extra bases taken and steals."""
        return {int(row["player_id"]): float(row["runner_runs_tot"])
                for row in self.baserunning_run_value[season]}

    def teams(self, season: int) -> dict[int, str]:
        """The team each runner in the season's baserunning file is listed under, by
        Savant's abbreviation, such as LAD, by MLBAM ID. Savant lists a runner traded
        during the season under the last team they batted for."""
        return {int(row["player_id"]): row["team_name"]
                for row in self.baserunning_run_value[season]}

    def statcast_lines(self, season: int) -> dict[int, StatcastLine]:
        """The season's Statcast metrics, by MLBAM ID."""
        return {
            int(row["player_id"]): StatcastLine(**{
                metric: float(row[column]) if row[column] else None
                for metric, column in _COLUMN_BY_METRIC.items()
            })
            for row in self.statcast[season]
        }

    def player_names(self, season: int) -> dict[int, str]:
        """The name of everyone in the season's batting file, by MLBAM ID."""
        return {int(row["player_id"]): _first_last(row["last_name, first_name"])
                for row in self.batting[season]}


def load(read_table: Callable[[str], tuple[list[str], Rows]],
         seasons: Sequence[int]) -> SavantExports:
    """Reads every export for each of `seasons`, as the wizard downloads them, through
    `read_table`, which takes a path under the sources directory and returns the
    file's header and rows.

    Every problem found is reported in one error, so one more run of the wizard can
    fix them all.
    """
    rows: dict[str, dict[int, Rows]] = {export: {} for export in COLUMNS}
    problems: list[str] = []
    for export, columns in COLUMNS.items():
        for season in seasons:
            name = f"savant/{export}-{season}.csv"
            try:
                header, rows[export][season] = read_table(name)
            except FileNotFoundError:
                problems.append(f"{name} is missing.")
                continue
            missing = columns - set(header)
            unexpected = set(header) - columns
            if missing:
                problems.append(f"{name} is missing columns: {', '.join(sorted(missing))}.")
            if unexpected:
                problems.append(f"{name} has columns the wizard didn't ask for: "
                                f"{', '.join(sorted(unexpected))}.")
            if missing or unexpected:
                continue
            if season_columns := _SEASON_COLUMNS.get(export):
                found = {int(row[column]) for row in rows[export][season]
                         for column in season_columns}
                if found - {season}:
                    problems.append(f"{name} is for {_season_list(found)}, not {season}.")
    if not problems:
        problems += _fielding_season_problems(rows["fielding-run-value"], rows["batting"])
    if problems:
        raise ValueError(
            "The Savant files need downloading again with scripts/download-savant.sh:\n"
            + "\n".join(f"  {problem}" for problem in problems)
        )
    return SavantExports(
        batting=rows["batting"],
        fielding_run_value=rows["fielding-run-value"],
        baserunning_run_value=rows["baserunning-run-value"],
        statcast=rows["statcast"],
    )


def _season_list(seasons: set[int]) -> str:
    return ", ".join(str(season) for season in sorted(seasons))


def _first_last(last_first: str) -> str:
    """Savant's "Last, First" as "First Last"."""
    last, _, first = last_first.partition(", ")
    return f"{first} {last}" if first else last


def _fielding_season_problems(fielding: dict[int, Rows], batting: dict[int, Rows]) -> list[str]:
    """Fielding Run Value files have no season column, so each file's season is judged by
    its players: no other season's batting file may list more of them.

    In real files, about 95% of a season's fielders batted that season, and at most 80%
    batted in either of the others.
    """
    batted_in = {season: {int(row["player_id"]) for row in rows}
                 for season, rows in batting.items()}
    problems = []
    for season, rows in fielding.items():
        fielders = {int(row["id"]) for row in rows}
        batted = {other: len(fielders & batted_in[other]) for other in batted_in}
        likeliest = max(batted, key=lambda other: (batted[other], other == season))
        if likeliest != season:
            problems.append(f"savant/fielding-run-value-{season}.csv has more players who "
                            f"batted in {likeliest} than in {season}, so it looks like the "
                            f"{likeliest} file.")
    return problems
