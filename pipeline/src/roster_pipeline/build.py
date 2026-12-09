"""Builds the snapshot from the source files."""

import csv
import json
from pathlib import Path

from roster_pipeline.models import Hitter, SeasonLine, Snapshot, snapshot_schema


def build(sources_dir: Path, out_dir: Path) -> None:
    lahman = sources_dir / "lahman"
    names = {
        row["playerID"]: f"{row['nameFirst']} {row['nameLast']}"
        for row in _read(lahman / "People.csv")
    }
    batting = _read(lahman / "Batting.csv")
    latest_season = max(int(row["yearID"]) for row in batting)
    # Only the latest season's rows are parsed, so blanks in early seasons can't matter.
    latest_batting = [row for row in batting if int(row["yearID"]) == latest_season]
    pitchers = _pitchers(_read(lahman / "Appearances.csv"), latest_season)
    hitters = sorted(
        (
            Hitter(lahman_id=player_id, name=names[player_id], seasons=[line])
            for player_id, line in _season_lines(latest_batting)
            if line.pa > 0 and player_id not in pitchers
        ),
        key=lambda hitter: hitter.lahman_id,
    )
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "snapshot.json").write_text(
        Snapshot(season=latest_season, hitters=hitters).model_dump_json(indent=2) + "\n"
    )
    (out_dir / "snapshot.schema.json").write_text(
        json.dumps(snapshot_schema(), indent=2) + "\n"
    )


def _read(path: Path) -> list[dict[str, str]]:
    with path.open(newline="", encoding="utf-8-sig") as f:
        return list(csv.DictReader(f))


def _pitchers(appearances: list[dict[str, str]], season: int) -> set[str]:
    """Players who pitched in at least half of their games that season, all teams combined.

    Two-way players and position players who pitched in a blowout stay hitters.
    """
    games: dict[str, list[int]] = {}
    for row in appearances:
        if int(row["yearID"]) != season:
            continue
        total = games.setdefault(row["playerID"], [0, 0])
        total[0] += int(row["G_all"])
        total[1] += int(row["G_p"])
    return {player_id for player_id, (all_games, pitched) in games.items()
            if all_games and 2 * pitched >= all_games}


def _season_lines(batting: list[dict[str, str]]) -> list[tuple[str, SeasonLine]]:
    """One line per player and season, adding up stints with different teams."""
    totals: dict[tuple[str, int], dict[str, int]] = {}
    for row in batting:
        key = (row["playerID"], int(row["yearID"]))
        stint = {stat: int(row[column]) for stat, column in _BATTING_COLUMNS.items()}
        total = totals.setdefault(key, dict.fromkeys(_BATTING_COLUMNS, 0))
        for stat, value in stint.items():
            total[stat] += value
    return [
        (player_id, SeasonLine(
            season=season,
            pa=stat["ab"] + stat["bb"] + stat["hbp"] + stat["sh"] + stat["sf"],
            **stat,
        ))
        for (player_id, season), stat in totals.items()
    ]


_BATTING_COLUMNS = {
    "g": "G", "ab": "AB", "r": "R", "h": "H", "doubles": "2B", "triples": "3B",
    "hr": "HR", "rbi": "RBI", "sb": "SB", "cs": "CS", "bb": "BB", "so": "SO",
    "ibb": "IBB", "hbp": "HBP", "sh": "SH", "sf": "SF", "gidp": "GIDP",
}
