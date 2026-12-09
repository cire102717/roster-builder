"""Writes small Lahman source files for pipeline tests.

Column headers match the Lahman Baseball Database 2025 release. Any column a
test doesn't set is written as 0 (stats) or left blank (biographical text).
"""

import csv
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


class LahmanSources:
    """Collects rows, then writes them as `<root>/lahman/*.csv`."""

    def __init__(self, root: Path, *, byte_order_mark: bool = False):
        self.root = root
        self.byte_order_mark = byte_order_mark
        self._people: list[dict] = []
        self._batting: list[dict] = []
        self._appearances: list[dict] = []

    def person(self, player_id: str, first: str, last: str) -> "LahmanSources":
        self._people.append({"playerID": player_id, "nameFirst": first, "nameLast": last})
        return self

    def batting(self, player_id: str, year: int, *, stint: int = 1, team: str = "WAS",
                **stats: int) -> "LahmanSources":
        row = {"playerID": player_id, "yearID": year, "stint": stint, "teamID": team,
               "lgID": "NL"}
        row.update({_batting_column(k): v for k, v in stats.items()})
        self._batting.append(row)
        return self

    def appearance(self, player_id: str, year: int, *, team: str = "WAS",
                   **games: int) -> "LahmanSources":
        row = {"playerID": player_id, "yearID": year, "teamID": team, "lgID": "NL"}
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
        return self.root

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
