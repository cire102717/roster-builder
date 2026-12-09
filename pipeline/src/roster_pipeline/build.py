"""Builds the snapshot from the source files."""

import csv
import json
from collections import Counter
from pathlib import Path

from roster_pipeline.models import Hitter, SeasonLine, Snapshot, snapshot_schema


def build(sources_dir: Path, out_dir: Path) -> None:
    lahman = sources_dir / "lahman"
    names = {
        row["playerID"]: f"{row['nameFirst']} {row['nameLast']}"
        for row in _read(lahman / "People.csv")
    }
    batting = _read(lahman / "Batting.csv")
    season = max(int(row["yearID"]) for row in batting)
    # Only this season's rows are parsed, so blanks in early seasons can't matter.
    lines = _season_lines([row for row in batting if int(row["yearID"]) == season], season)
    pitchers = _pitchers(_read(lahman / "Appearances.csv"), season)
    hitters = [
        Hitter(lahman_id=player_id, name=names[player_id], seasons=[line])
        for player_id, line in sorted(lines.items())
        if line.pa > 0 and player_id not in pitchers
    ]
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "snapshot.json").write_text(
        Snapshot(season=season, hitters=hitters).model_dump_json(indent=2) + "\n"
    )
    (out_dir / "snapshot.schema.json").write_text(
        json.dumps(snapshot_schema(), indent=2) + "\n"
    )


def _read(path: Path) -> list[dict[str, str]]:
    with path.open(newline="", encoding="utf-8-sig") as f:
        return list(csv.DictReader(f))


def _pitchers(appearances: list[dict[str, str]], season: int) -> set[str]:
    """Players whose games pitched are at least half their games that season, all teams combined.

    Two-way players, hitters who pitched in a blowout, and players with no Appearances
    row that season stay hitters.
    """
    games: Counter[str] = Counter()
    games_pitched: Counter[str] = Counter()
    for row in appearances:
        if int(row["yearID"]) == season:
            games[row["playerID"]] += int(row["G_all"])
            games_pitched[row["playerID"]] += int(row["G_p"])
    return {player_id for player_id, played in games.items()
            if played and 2 * games_pitched[player_id] >= played}


def _season_lines(batting: list[dict[str, str]], season: int) -> dict[str, SeasonLine]:
    """One line per player for the season, adding up stints with different teams."""
    totals_by_player: dict[str, Counter[str]] = {}
    for row in batting:
        totals = totals_by_player.setdefault(row["playerID"], Counter())
        for field, column in _LAHMAN_COLUMN_BY_FIELD.items():
            totals[field] += int(row[column])
    return {
        player_id: SeasonLine(
            season=season,
            pa=totals["ab"] + totals["bb"] + totals["hbp"] + totals["sh"] + totals["sf"],
            **{field: totals[field] for field in _LAHMAN_COLUMN_BY_FIELD},
        )
        for player_id, totals in totals_by_player.items()
    }


_LAHMAN_COLUMN_BY_FIELD = {
    "g": "G", "ab": "AB", "r": "R", "h": "H", "doubles": "2B", "triples": "3B",
    "hr": "HR", "rbi": "RBI", "sb": "SB", "cs": "CS", "bb": "BB", "so": "SO",
    "ibb": "IBB", "hbp": "HBP", "sh": "SH", "sf": "SF", "gidp": "GIDP",
}
