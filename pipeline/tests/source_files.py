"""Writes small source files for pipeline tests: Lahman, the Chadwick register and the
Baseball Savant exports.

Column headers match the Lahman Baseball Database 2025 release, the Chadwick
register's `people-*.csv` files, and the Savant exports the wizard downloads
(`scripts/download-savant.sh`). Any column a test doesn't set is written as 0
(stats) or left blank (text).

Every person is in the register by default, under their Lahman ID as their
Baseball-Reference ID and with an MLBAM ID of their own, so a test only spells
out the identity details it's about. Everyone is born in 1998 unless a test says
otherwise, so they're 29 in 2027, the age at which Marcel's age adjustment is none.

Lahman covers 2022–25, the seasons the snapshot takes from it. Savant covers 2024–26, as
the wizard downloads it. Its 2024 and 2025 batting lines
copy Lahman's for every linked player with at least 10 PA, Savant's minimum, so the
overlap check passes unless a test gives a player a Savant line of their own. Each
season's fielding, baserunning and Statcast files list everyone in that season's Savant
batting file, with no outs in the field, no runs and every Statcast metric 0 unless a test
gives them some. Everyone in a
baserunning file played for SEA unless a test says otherwise.

Each season also has the rest of the league, so that Base Runs can be fitted to a
real league: MLB's 2025 totals, without pitchers, and its 2025 outs in the field, all at catcher.
They're one Lahman player's 2022–25 lines, with 2024 and 2025 copied to Savant, and a second
player's 2026 Savant line. The second
pitched in his latest Lahman season, so he isn't a hitter, but he counts toward 2026's
league like everyone in Savant's file. Neither is in the snapshot. Tests that need to
know every line in the league turn them off with `rest_of_league=False`.
"""

import csv
import hashlib
from collections import Counter
from pathlib import Path

PEOPLE_COLUMNS = [
    "ID", "playerID", "birthYear", "birthMonth", "birthDay", "birthCity",
    "birthCountry", "birthState", "deathYear", "deathMonth", "deathDay",
    "deathCountry", "deathState", "deathCity", "nameFirst", "nameLast",
    "nameGiven", "weight", "height", "bats", "throws", "debut", "bbrefID",
    "finalGame", "retroID",
]
BATTING_COLUMNS = [
    "playerID", "yearID", "stint", "teamID", "lgID", "G", "AB", "R", "H",
    "2B", "3B", "HR", "RBI", "SB", "CS", "BB", "SO", "IBB", "HBP", "SH", "SF",
    "GIDP",
]
APPEARANCES_COLUMNS = [
    "yearID", "teamID", "lgID", "playerID", "G_all", "GS", "G_batting",
    "G_defense", "G_p", "G_c", "G_1b", "G_2b", "G_3b", "G_ss", "G_lf", "G_cf",
    "G_rf", "G_of", "G_dh", "G_ph", "G_pr",
]
REGISTER_COLUMNS = [
    "key_person", "key_uuid", "key_mlbam", "key_retro", "key_bbref",
    "key_bbref_minors", "key_fangraphs", "key_npb", "key_sr_nfl", "key_sr_nba",
    "key_sr_nhl", "key_wikidata", "name_last", "name_first", "name_given",
    "name_suffix", "name_matrilineal", "name_nick", "birth_year", "birth_month",
    "birth_day", "death_year", "death_month", "death_day", "pro_played_first",
    "pro_played_last", "mlb_played_first", "mlb_played_last", "col_played_first",
    "col_played_last", "pro_managed_first", "pro_managed_last", "mlb_managed_first",
    "mlb_managed_last", "col_managed_first", "col_managed_last", "pro_umpired_first",
    "pro_umpired_last", "mlb_umpired_first", "mlb_umpired_last",
]
SAVANT_BATTING_COLUMNS = [
    "last_name, first_name", "player_id", "year", "ab", "pa", "hit", "double", "triple",
    "home_run", "strikeout", "walk", "b_rbi", "r_total_caught_stealing",
    "r_total_stolen_base", "b_catcher_interf", "b_game", "b_gnd_into_dp",
    "b_hit_by_pitch", "b_intent_walk", "b_sac_bunt", "b_sac_fly", "r_run",
]
FIELDING_RUN_VALUE_COLUMNS = [
    "name", "id", "total_runs", "inf_of_runs", "range_runs", "arm_runs", "dp_runs",
    "fielding_runs_prevented_on_rec1b", "catching_runs", "framing_runs",
    "throwing_runs", "blocking_runs", "abs_runs", "outs_total", "outs_2", "outs_3",
    "outs_4", "outs_5", "outs_6", "outs_7", "outs_8", "outs_9",
]
BASERUNNING_RUN_VALUE_COLUMNS = [
    "player_id", "entity_name", "team_name", "start_year", "end_year",
    "runner_runs_tot", "runner_runs_XB", "runner_runs_SBX", "N_runner_moved",
    "runner_runs_XB_swipe", "runner_runs_XB_snipe", "runner_runs_XB_freeze",
    "N_runner_moved_XB", "runner_runs_SB2", "runner_runs_SB3",
    "simple_stolen_on_running_act_SB2", "simple_stolen_on_running_act_SB3",
    "N_runner_moved_SBX",
]
STATCAST_COLUMNS = [
    "last_name, first_name", "player_id", "year", "woba", "xwoba", "xba", "xslg",
    "exit_velocity_avg", "launch_angle_avg", "sweet_spot_percent", "barrel_batted_rate",
    "hard_hit_percent", "groundballs_percent", "flyballs_percent", "pull_percent",
    "k_percent", "bb_percent", "whiff_percent", "oz_swing_percent", "avg_swing_speed",
    "squared_up_swing",
]
LAHMAN_SEASONS = (2022, 2023, 2024, 2025)
SAVANT_SEASONS = (2024, 2025, 2026)
# Seasons Lahman has published, which Savant's lines copy by default.
COPIED_SEASONS = (2024, 2025)
SAVANT_MINIMUM_PA = 10
BIRTH_YEAR = 1998
# MLB's 2025 totals, without pitchers, from Lahman. G is a season's team games.
REST_OF_LEAGUE = {
    "G": 4860, "AB": 163657, "R": 21613, "H": 40137, "2B": 7745, "3B": 628, "HR": 5650,
    "RBI": 20739, "SB": 3440, "CS": 989, "BB": 15379, "SO": 40640, "IBB": 556, "HBP": 1928,
    "SH": 560, "SF": 1307, "GIDP": 3122,
}
# MLB's 2025 outs in the field, Lahman's IPouts, which the rest of the league's catchers
# got. Savant's catchers' outs add up to the same.
REST_OF_LEAGUE_CATCHERS_OUTS = 129225

# The fielding file's outs column for each position, by the scorer's number for it.
_OUTS_COLUMN_BY_POSITION = {
    "C": "outs_2", "1B": "outs_3", "2B": "outs_4", "3B": "outs_5", "SS": "outs_6",
    "LF": "outs_7", "CF": "outs_8", "RF": "outs_9",
}

# Savant's batting column for each stat a test can set, by its Lahman name. CI,
# catcher's interference, is Savant's alone: Lahman doesn't count it.
_SAVANT_COLUMN_BY_STAT = {
    "G": "b_game", "AB": "ab", "R": "r_run", "H": "hit", "2B": "double", "3B": "triple",
    "HR": "home_run", "RBI": "b_rbi", "SB": "r_total_stolen_base",
    "CS": "r_total_caught_stealing", "BB": "walk", "SO": "strikeout",
    "IBB": "b_intent_walk", "HBP": "b_hit_by_pitch", "SH": "b_sac_bunt",
    "SF": "b_sac_fly", "GIDP": "b_gnd_into_dp", "CI": "b_catcher_interf",
}


class _Auto:
    def __repr__(self) -> str:
        return "AUTO"


AUTO = _Auto()


class SourceFiles:
    """Collects rows, then writes them as `<root>/lahman/*.csv`, `<root>/chadwick/*.csv`
    and `<root>/savant/*.csv`."""

    def __init__(self, root: Path, *, byte_order_mark: bool = False,
                 rest_of_league: bool = True):
        self.root = root
        self.byte_order_mark = byte_order_mark
        self._rest_of_league = rest_of_league
        self._rest_of_league_added = False
        self._people: list[dict] = []
        self._batting: list[dict] = []
        self._appearances: list[dict] = []
        self._register: list[dict] = []
        # Savant batting lines a test spelled out, by (player, season).
        self._savant_batting: dict[tuple[str | int, int], dict] = {}
        # Fielding rows a test spelled out, by (player, season): None for no row at all.
        self._fielding: dict[tuple[str | int, int], dict | None] = {}
        # Baserunning run values a test spelled out, by (player, season): None for no row.
        self._baserunning: dict[tuple[str | int, int], float | None] = {}
        # The team a test gave a runner in a season's baserunning file, by (player, season).
        self._teams: dict[tuple[str | int, int], str] = {}
        # Statcast metrics a test spelled out, by (player, season), by Savant's column.
        self._statcast: dict[tuple[str | int, int], dict[str, float | None]] = {}

    def person(self, player_id: str, first: str, last: str, *, bbref_id: str | None = None,
               mlbam_id: int | None | _Auto = AUTO, registered: bool = True,
               birth_year: int | str = BIRTH_YEAR, mlb_debut: int | str = "") -> "SourceFiles":
        """A Lahman person, and their register row unless `registered=False`.

        `bbref_id` defaults to the Lahman ID. `mlbam_id=None` leaves the register
        row's MLBAM ID blank, as it is for players who never reached MLB.
        `birth_year=""` leaves it blank. `mlb_debut` is the register's year of their first MLB
        game, blank unless given.
        """
        bbref_id = player_id if bbref_id is None else bbref_id
        self._people.append({"playerID": player_id, "nameFirst": first, "nameLast": last,
                             "bbrefID": bbref_id, "birthYear": birth_year})
        if registered:
            self._registered(first, last, bbref_id=bbref_id, mlbam_id=mlbam_id,
                             birth_year=birth_year, mlb_debut=mlb_debut)
        return self

    def not_in_lahman(self, first: str, last: str, *, mlbam_id: int,
                      bbref_id: str | None = None,
                      birth_year: int | str = BIRTH_YEAR) -> "SourceFiles":
        """A register row for someone Lahman doesn't have yet, such as a 2026 debut.

        Their Baseball-Reference ID is made up from their name unless given;
        `bbref_id=""` leaves it blank.
        """
        if bbref_id is None:
            bbref_id = f"{last[:5]}{first[:2]}01".lower()
        self._registered(first, last, bbref_id=bbref_id, mlbam_id=mlbam_id,
                         birth_year=birth_year)
        return self

    def minor_leaguer(self, first: str, last: str, *, mlbam_id: int) -> "SourceFiles":
        """A register row with no Baseball-Reference ID, as for most minor leaguers."""
        self._registered(first, last, bbref_id="", mlbam_id=mlbam_id, birth_year=BIRTH_YEAR)
        return self

    def batting(self, player_id: str, year: int, *, stint: int = 1, team: str = "WAS",
                **stats: int) -> "SourceFiles":
        row = {"playerID": player_id, "yearID": year, "stint": stint, "teamID": team,
               "lgID": "NL"}
        row.update({_lahman_column(k): v for k, v in stats.items()})
        self._batting.append(row)
        return self

    def appearance(self, player_id: str, year: int, *, team: str = "WAS",
                   **games: int) -> "SourceFiles":
        row = {"yearID": year, "teamID": team, "lgID": "NL", "playerID": player_id}
        row.update(games)
        self._appearances.append(row)
        return self

    def savant_batting(self, player: str | int, year: int, *, name: str | None = None,
                       **stats: int) -> "SourceFiles":
        """A Savant batting line. `player` is a Lahman ID or, for someone Lahman doesn't
        have, an MLBAM ID.

        Stats take Lahman's names, plus CI for catcher's interference. PA is worked
        out the way Savant counts it, catcher's interference included, unless given.
        `name` is Savant's "Last, First"; it defaults to the register's name.
        """
        self._savant_batting[(player, year)] = {"name": name, **stats}
        return self

    def fielding(self, player: str | int, year: int, outs: dict[str, int], *,
                 pitched: int = 0, runs: float | None = 0,
                 framing: float | None = None) -> "SourceFiles":
        """The player's Fielding Run Value row: their outs at each position, by its
        abbreviation, such as {"SS": 3000}, and their Fielding Run Value, `runs`, or a
        blank. `pitched` is outs they got while pitching, which Savant counts in
        outs_total but at no position. `framing` is the framing runs their Fielding Run
        Value includes, which Savant leaves blank for everyone who didn't catch, and so
        does this unless it's given."""
        self._fielding[(player, year)] = {
            "total_runs": "" if runs is None else runs,
            "framing_runs": "" if framing is None else framing,
            "outs_total": sum(outs.values()) + pitched,
            **{_OUTS_COLUMN_BY_POSITION[position]: n for position, n in outs.items()},
        }
        return self

    def never_fielded(self, player: str | int, year: int) -> "SourceFiles":
        """Leaves the player out of the season's fielding file, as Savant does for a
        hitter who never took the field."""
        self._fielding[(player, year)] = None
        return self

    def baserunning(self, player: str | int, year: int, runs: float) -> "SourceFiles":
        """The player's baserunning run value for the season, `runs`."""
        self._baserunning[(player, year)] = runs
        return self

    def played_for(self, player: str | int, year: int, team: str) -> "SourceFiles":
        """The team the season's baserunning file lists the player under, by Savant's
        abbreviation, such as "LAD"."""
        self._teams[(player, year)] = team
        return self

    def never_ran(self, player: str | int, year: int) -> "SourceFiles":
        """Leaves the player out of the season's baserunning file, as Savant does for a
        hitter who never had a chance to run."""
        self._baserunning[(player, year)] = None
        return self

    def statcast(self, player: str | int, year: int,
                 **metrics: float | None) -> "SourceFiles":
        """The player's Statcast metrics for the season, by Savant's column names. None is
        a blank, as Savant leaves a metric it couldn't measure."""
        self._statcast[(player, year)] = metrics
        return self

    def write(self) -> Path:
        if self._rest_of_league and not self._rest_of_league_added:
            self._add_rest_of_league()
        lahman = self.root / "lahman"
        lahman.mkdir(parents=True, exist_ok=True)
        self._write(lahman / "People.csv", PEOPLE_COLUMNS, self._people, default="")
        self._write(lahman / "Batting.csv", BATTING_COLUMNS, self._batting, default=0)
        self._write(lahman / "Appearances.csv", APPEARANCES_COLUMNS, self._appearances,
                    default=0)
        self._write_register()
        self._write_savant()
        return self.root

    def _add_rest_of_league(self) -> None:
        """The rest of the league's lines, added after the test's own people so that they
        don't change anyone's MLBAM ID."""
        self._rest_of_league_added = True
        self.person("league01", "Rest of", "League", mlbam_id=599001)
        for year in LAHMAN_SEASONS:
            self.batting("league01", year, **REST_OF_LEAGUE)
        for year in COPIED_SEASONS:
            self.fielding("league01", year, {"C": REST_OF_LEAGUE_CATCHERS_OUTS})
        self.person("league02", "Rest of", "League", mlbam_id=599002)
        self.appearance("league02", 2025, G_all=60, G_p=60)
        self.savant_batting("league02", 2026, **REST_OF_LEAGUE)
        self.fielding("league02", 2026, {"C": REST_OF_LEAGUE_CATCHERS_OUTS})

    def _registered(self, first: str, last: str, *, bbref_id: str,
                    mlbam_id: int | None | _Auto, birth_year: int | str,
                    mlb_debut: int | str = "") -> None:
        if mlbam_id is AUTO:
            mlbam_id = 600001 + len(self._register)
        self._register.append({"key_bbref": bbref_id, "key_mlbam": mlbam_id or "",
                               "name_first": first, "name_last": last,
                               "birth_year": birth_year, "mlb_played_first": mlb_debut})

    def _write_register(self) -> None:
        """Splits the register by the first hex digit of each person's key, as Chadwick does."""
        chadwick = self.root / "chadwick"
        chadwick.mkdir(parents=True, exist_ok=True)
        shards: dict[str, list[dict]] = {}
        for row in self._register:
            key = hashlib.sha256(f"{row['key_bbref']}{row['key_mlbam']}".encode()).hexdigest()[:8]
            shards.setdefault(key[0], []).append({"key_person": key, **row})
        for digit, rows in sorted(shards.items()):
            self._write(chadwick / f"people-{digit}.csv", REGISTER_COLUMNS, rows, default="")

    def _write_savant(self) -> None:
        savant = self.root / "savant"
        savant.mkdir(parents=True, exist_ok=True)
        for year in SAVANT_SEASONS:
            batting = self._savant_lines(year)
            self._write(savant / f"batting-{year}.csv", SAVANT_BATTING_COLUMNS, batting,
                        default=0, byte_order_mark=True)
            self._write(savant / f"fielding-run-value-{year}.csv", FIELDING_RUN_VALUE_COLUMNS,
                        self._fielding_rows(year, batting), default=0, byte_order_mark=True)
            self._write(savant / f"baserunning-run-value-{year}.csv",
                        BASERUNNING_RUN_VALUE_COLUMNS, self._baserunning_rows(year, batting),
                        default=0, byte_order_mark=True)
            self._write(savant / f"statcast-{year}.csv", STATCAST_COLUMNS,
                        self._statcast_rows(year, batting), default=0, byte_order_mark=True)

    def _statcast_rows(self, year: int, batting: list[dict]) -> list[dict]:
        """The season's Statcast rows: one for everyone in its batting file, with every
        metric 0 unless a test spelled it out."""
        spelled_out = self._in_season(self._statcast, year)
        if stray := set(spelled_out) - {line["player_id"] for line in batting}:
            raise ValueError(f"Statcast rows for players with no {year} batting line: {stray}")
        return [{"last_name, first_name": line["last_name, first_name"],
                 "player_id": line["player_id"], "year": year,
                 **{column: "" if value is None else value
                    for column, value in spelled_out.get(line["player_id"], {}).items()}}
                for line in batting]

    def _fielding_rows(self, year: int, batting: list[dict]) -> list[dict]:
        """The season's fielding rows: one for everyone in its batting file, with no outs
        unless a test spelled them out."""
        spelled_out = self._in_season(self._fielding, year)
        if stray := set(spelled_out) - {line["player_id"] for line in batting}:
            raise ValueError(f"Fielding rows for players with no {year} batting line: {stray}")
        rows = []
        for line in batting:
            row = spelled_out.get(line["player_id"], {})
            if row is not None:
                rows.append({"name": line["last_name, first_name"], "id": line["player_id"],
                             **row})
        return rows

    def _baserunning_rows(self, year: int, batting: list[dict]) -> list[dict]:
        """The season's baserunning rows: one for everyone in its batting file, with no
        runs unless a test spelled them out."""
        spelled_out = self._in_season(self._baserunning, year)
        teams = self._in_season(self._teams, year)
        batted = {line["player_id"] for line in batting}
        if stray := (set(spelled_out) | set(teams)) - batted:
            raise ValueError(f"Baserunning rows for players with no {year} batting line: "
                             f"{stray}")
        return [{"player_id": line["player_id"], "entity_name": line["last_name, first_name"],
                 "team_name": teams.get(line["player_id"], "SEA"), "start_year": year,
                 "end_year": year, "runner_runs_tot": spelled_out.get(line["player_id"], 0)}
                for line in batting if spelled_out.get(line["player_id"], 0) is not None]

    def _in_season[T](self, spelled_out: dict[tuple[str | int, int], T],
                      year: int) -> dict[int, T]:
        """`spelled_out`'s values for `year`, by MLBAM ID rather than by (player, season)."""
        return {player if isinstance(player, int) else self._mlbam_id(player): value
                for (player, season), value in spelled_out.items() if season == year}

    def _savant_lines(self, year: int) -> list[dict]:
        """The season's Savant batting rows: the lines tests spelled out, and in seasons
        Lahman covers, a copy of every other linked Lahman player with 10 or more PA."""
        lines = {player: stats for (player, season), stats in self._savant_batting.items()
                 if season == year}
        if year in COPIED_SEASONS:
            for player_id, totals in self._lahman_totals(year).items():
                pa = sum(totals[s] for s in ("AB", "BB", "HBP", "SH", "SF"))
                if player_id not in lines and pa >= SAVANT_MINIMUM_PA:
                    if self._mlbam_id(player_id) is not None:
                        lines[player_id] = dict(totals)
        return [self._savant_row(player, year, stats) for player, stats in lines.items()]

    def _lahman_totals(self, year: int) -> dict[str, Counter]:
        totals: dict[str, Counter] = {}
        for row in self._batting:
            if row["yearID"] == year:
                player_totals = totals.setdefault(row["playerID"], Counter())
                for stat in _SAVANT_COLUMN_BY_STAT:
                    player_totals[stat] += int(row.get(stat) or 0)
        return totals

    def _savant_row(self, player: str | int, year: int, stats: dict) -> dict:
        stats = dict(stats)
        name = stats.pop("name", None)
        mlbam_id = player if isinstance(player, int) else self._mlbam_id(player)
        if mlbam_id is None:
            raise ValueError(f"{player} has no MLBAM ID, so Savant can't list them")
        if name is None:
            [registered] = [r for r in self._register if r["key_mlbam"] == mlbam_id]
            name = f"{registered['name_last']}, {registered['name_first']}"
        pa = stats.pop("PA", None)
        if pa is None:
            pa = sum(stats.get(s, 0) for s in ("AB", "BB", "HBP", "SH", "SF", "CI"))
        row = {"last_name, first_name": name, "player_id": mlbam_id, "year": year, "pa": pa}
        row.update({_SAVANT_COLUMN_BY_STAT[_lahman_column(k)]: v for k, v in stats.items()})
        return row

    def _mlbam_id(self, player_id: str) -> int | None:
        """The MLBAM ID the register gives a Lahman person, if it links them."""
        [person] = [p for p in self._people if p["playerID"] == player_id] or [None]
        if person is None or not person["bbrefID"]:
            return None
        ids = [r["key_mlbam"] for r in self._register if r["key_bbref"] == person["bbrefID"]]
        return ids[0] or None if ids else None

    def _write(self, path: Path, columns: list[str], rows: list[dict], default, *,
               byte_order_mark: bool | None = None) -> None:
        if byte_order_mark is None:
            byte_order_mark = self.byte_order_mark
        encoding = "utf-8-sig" if byte_order_mark else "utf-8"
        with path.open("w", newline="", encoding=encoding) as f:
            writer = csv.DictWriter(f, fieldnames=columns)
            writer.writeheader()
            for row in rows:
                unknown = set(row) - set(columns)
                if unknown:
                    raise ValueError(f"{path.name}: unknown columns {sorted(unknown)}")
                writer.writerow({c: row.get(c, default) for c in columns})


def rewrite_csv(path: Path, change) -> None:
    """Rewrites a written source file, passing its header and rows through `change`,
    which returns the new header and rows. For tests about a wrong download."""
    with path.open(newline="", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        header, rows = list(reader.fieldnames or []), list(reader)
    header, rows = change(header, rows)
    with path.open("w", newline="", encoding="utf-8-sig") as f:
        writer = csv.DictWriter(f, fieldnames=header, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)


def _lahman_column(name: str) -> str:
    """Lets tests write `doubles=`/`triples=` for Lahman's `2B`/`3B` columns."""
    return {"doubles": "2B", "triples": "3B"}.get(name, name)
