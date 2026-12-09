"""Writes small source files for pipeline tests: Lahman, and the Chadwick register.

Column headers match the Lahman Baseball Database 2025 release and the Chadwick
register's `people-*.csv` files. Any column a test doesn't set is written as 0
(stats) or left blank (text).

Every person is in the register by default, under their Lahman ID as their
Baseball-Reference ID and with an MLBAM ID of their own, so a test only spells
out the identity details it's about.
"""

import csv
import hashlib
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


class _Auto:
    def __repr__(self) -> str:
        return "AUTO"


AUTO = _Auto()


class SourceFiles:
    """Collects rows, then writes them as `<root>/lahman/*.csv` and `<root>/chadwick/*.csv`."""

    def __init__(self, root: Path, *, byte_order_mark: bool = False):
        self.root = root
        self.byte_order_mark = byte_order_mark
        self._people: list[dict] = []
        self._batting: list[dict] = []
        self._appearances: list[dict] = []
        self._register: list[dict] = []

    def person(self, player_id: str, first: str, last: str, *, bbref_id: str | None = None,
               mlbam_id: int | None | _Auto = AUTO, registered: bool = True) -> "SourceFiles":
        """A Lahman person, and their register row unless `registered=False`.

        `bbref_id` defaults to the Lahman ID. `mlbam_id=None` leaves the register
        row's MLBAM ID blank, as it is for players who never reached MLB.
        """
        bbref_id = player_id if bbref_id is None else bbref_id
        self._people.append({"playerID": player_id, "nameFirst": first, "nameLast": last,
                             "bbrefID": bbref_id})
        if registered:
            if mlbam_id is AUTO:
                mlbam_id = 600001 + len(self._register)
            self._register.append({"key_bbref": bbref_id, "key_mlbam": mlbam_id or "",
                                   "name_first": first, "name_last": last})
        return self

    def minor_leaguer(self, first: str, last: str, *, mlbam_id: int) -> "SourceFiles":
        """A register row with no Baseball-Reference ID, as for most minor leaguers."""
        self._register.append({"key_bbref": "", "key_mlbam": mlbam_id, "name_first": first,
                               "name_last": last})
        return self

    def batting(self, player_id: str, year: int, *, stint: int = 1, team: str = "WAS",
                **stats: int) -> "SourceFiles":
        row = {"playerID": player_id, "yearID": year, "stint": stint, "teamID": team,
               "lgID": "NL"}
        row.update({_batting_column(k): v for k, v in stats.items()})
        self._batting.append(row)
        return self

    def appearance(self, player_id: str, year: int, *, team: str = "WAS",
                   **games: int) -> "SourceFiles":
        row = {"yearID": year, "teamID": team, "lgID": "NL", "playerID": player_id}
        row.update(games)
        self._appearances.append(row)
        return self

    def write(self) -> Path:
        lahman = self.root / "lahman"
        lahman.mkdir(parents=True, exist_ok=True)
        self._write(lahman / "People.csv", PEOPLE_COLUMNS, self._people, default="")
        self._write(lahman / "Batting.csv", BATTING_COLUMNS, self._batting, default=0)
        self._write(lahman / "Appearances.csv", APPEARANCES_COLUMNS, self._appearances,
                    default=0)
        self._write_register()
        return self.root

    def _write_register(self) -> None:
        """Splits the register by the first hex digit of each person's key, as Chadwick does."""
        chadwick = self.root / "chadwick"
        chadwick.mkdir(parents=True, exist_ok=True)
        shards: dict[str, list[dict]] = {}
        for row in self._register:
            key = hashlib.sha256(row["key_bbref"].encode()).hexdigest()[:8]
            shards.setdefault(key[0], []).append({"key_person": key, **row})
        for digit, rows in sorted(shards.items()):
            self._write(chadwick / f"people-{digit}.csv", REGISTER_COLUMNS, rows, default="")

    def _write(self, path: Path, columns: list[str], rows: list[dict], default) -> None:
        encoding = "utf-8-sig" if self.byte_order_mark else "utf-8"
        with path.open("w", newline="", encoding=encoding) as f:
            writer = csv.DictWriter(f, fieldnames=columns)
            writer.writeheader()
            for row in rows:
                unknown = set(row) - set(columns)
                if unknown:
                    raise ValueError(f"{path.name}: unknown columns {sorted(unknown)}")
                writer.writerow({c: row.get(c, default) for c in columns})


def _batting_column(name: str) -> str:
    """Lets tests write `doubles=`/`triples=` for Lahman's `2B`/`3B` columns."""
    return {"doubles": "2B", "triples": "3B"}.get(name, name)
