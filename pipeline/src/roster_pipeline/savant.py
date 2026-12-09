"""The Baseball Savant exports, as `scripts/download-savant.sh` downloads them, and the
checks that each file is the one the wizard asked for."""

from collections.abc import Callable
from dataclasses import dataclass

# The seasons the wizard downloads every export for.
SAVANT_SEASONS = (2024, 2025, 2026)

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
}

# The columns that give each row's season. A baserunning row covers a range of
# seasons, which must start and end in the file's season.
_SEASON_COLUMNS = {
    "batting": ("year",),
    "baserunning-run-value": ("start_year", "end_year"),
}

Rows = list[dict[str, str]]


@dataclass(frozen=True)
class SavantExports:
    """Each export's rows, by season."""

    batting: dict[int, Rows]
    fielding_run_value: dict[int, Rows]
    baserunning_run_value: dict[int, Rows]


def load(read_table: Callable[[str], tuple[list[str], Rows]]) -> SavantExports:
    """Reads every export the wizard downloads, through `read_table`, which takes a path
    under the sources directory and returns the file's header and rows.

    Every problem found is reported in one error, so one more run of the wizard can
    fix them all.
    """
    rows: dict[str, dict[int, Rows]] = {export: {} for export in COLUMNS}
    problems: list[str] = []
    for export, columns in COLUMNS.items():
        for season in SAVANT_SEASONS:
            name = f"savant/{export}-{season}.csv"
            try:
                header, rows[export][season] = read_table(name)
            except FileNotFoundError:
                problems.append(f"{name} is missing.")
                continue
            if missing := columns - set(header):
                problems.append(f"{name} is missing columns: {', '.join(sorted(missing))}.")
                continue
            if unexpected := set(header) - columns:
                problems.append(f"{name} has columns the wizard didn't ask for: "
                                f"{', '.join(sorted(unexpected))}.")
                continue
            if season_columns := _SEASON_COLUMNS.get(export):
                found = {int(row[column]) for row in rows[export][season]
                         for column in season_columns}
                if found - {season}:
                    problems.append(f"{name} is for {_seasons(found)}, not {season}.")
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
    )


def _seasons(seasons: set[int]) -> str:
    return ", ".join(str(season) for season in sorted(seasons))


def _fielding_season_problems(fielding: dict[int, Rows], batting: dict[int, Rows]) -> list[str]:
    """Fielding Run Value files have no season column, so each file's season is judged by
    its players: no other season may have more of them among its batters.

    In real files, about 95% of a season's fielders batted that season, and at most 80%
    batted in either of the others.
    """
    batters = {season: {int(row["player_id"]) for row in rows}
               for season, rows in batting.items()}
    problems = []
    for season, rows in fielding.items():
        fielders = {int(row["id"]) for row in rows}
        batted = {other: len(fielders & batters[other]) for other in batters}
        likeliest = max(batted, key=lambda other: (batted[other], other == season))
        if likeliest != season:
            problems.append(f"savant/fielding-run-value-{season}.csv has more {likeliest} "
                            f"batters than {season} ones, so it looks like the {likeliest} "
                            "file.")
    return problems
