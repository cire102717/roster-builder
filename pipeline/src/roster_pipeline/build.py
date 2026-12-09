"""Builds the snapshot and its provenance manifest from the source files."""

import csv
import hashlib
import io
import json
from collections import Counter
from datetime import datetime
from pathlib import Path

from roster_pipeline.models import (
    Hitter,
    Manifest,
    SeasonLine,
    Snapshot,
    UnmatchedPlayer,
    UnmatchedReason,
    snapshot_schema,
)


def build(sources_dir: Path, out_dir: Path, *, built_at: datetime,
          pipeline_sha: str) -> Manifest:
    """Builds the snapshot, its schema and the provenance manifest into `out_dir`, and
    returns the manifest.

    `built_at` and `pipeline_sha` are the build time and the pipeline's git commit,
    which the manifest records. The caller supplies them so the build stays repeatable.
    """
    sources = _SourceReader(sources_dir)
    people = {row["playerID"]: row for row in sources.read("lahman/People.csv")}
    mlbam_by_bbref = _mlbam_by_bbref(sources.read_all("chadwick/people-*.csv"))
    batting = sources.read("lahman/Batting.csv")
    season = max(int(row["yearID"]) for row in batting)
    # Only this season's rows are parsed, so blanks in early seasons can't matter.
    lines = _season_lines([row for row in batting if int(row["yearID"]) == season], season)
    pitchers = _pitchers(sources.read("lahman/Appearances.csv"), season)
    season_hitters = [(player_id, line) for player_id, line in sorted(lines.items())
                      if line.pa > 0 and player_id not in pitchers]
    nameless = [player_id for player_id, _ in season_hitters if player_id not in people]
    if nameless:
        raise ValueError(f"lahman/Batting.csv has {season} batters with no row in "
                         f"lahman/People.csv: {', '.join(nameless)}")
    # Every hitter goes into the snapshot or, if they can't be linked, the manifest's
    # unmatched list. Nobody is dropped silently.
    hitters: list[Hitter] = []
    unmatched: list[UnmatchedPlayer] = []
    for player_id, line in season_hitters:
        person = people[player_id]
        name = f"{person['nameFirst']} {person['nameLast']}"
        match _mlbam_id(person["bbrefID"], mlbam_by_bbref):
            case int(mlbam_id):
                hitters.append(Hitter(lahman_id=player_id, mlbam_id=mlbam_id, name=name,
                                      seasons=[line]))
            case reason:
                unmatched.append(UnmatchedPlayer(lahman_id=player_id, name=name, reason=reason))
    snapshot = Snapshot(built_at=built_at, season=season, hitters=hitters)
    manifest = Manifest(
        built_at=built_at,
        pipeline_sha=pipeline_sha,
        snapshot_schema_version=snapshot.schema_version,
        source_sha256=sources.sha256(),
        unmatched=unmatched,
    )
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "snapshot.json").write_text(snapshot.model_dump_json(indent=2) + "\n")
    (out_dir / "snapshot.schema.json").write_text(
        json.dumps(snapshot_schema(), indent=2) + "\n"
    )
    (out_dir / "manifest.json").write_text(manifest.model_dump_json(indent=2) + "\n")
    return manifest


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
        data = (self._root / name).read_bytes()
        self._sha256[name] = hashlib.sha256(data).hexdigest()
        # Lahman's files may start with a byte order mark; utf-8-sig drops it.
        return list(csv.DictReader(io.StringIO(data.decode("utf-8-sig"), newline="")))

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


def _mlbam_by_bbref(register: list[dict[str, str]]) -> dict[str, str]:
    """The register's MLBAM ID for each Baseball-Reference ID, blank where it has none.

    The link goes through the Baseball-Reference ID because Lahman's own playerID isn't
    always the same. Most register rows have no Baseball-Reference ID, so blanks are
    left out rather than all landing on one key.
    """
    return {row["key_bbref"]: row["key_mlbam"] for row in register if row["key_bbref"]}


def _mlbam_id(bbref_id: str, mlbam_by_bbref: dict[str, str]) -> int | UnmatchedReason:
    """A hitter's MLBAM ID, or the reason the register can't give one."""
    if not bbref_id:
        return "no_bbref_id"
    mlbam_id = mlbam_by_bbref.get(bbref_id)
    if mlbam_id is None:
        return "not_in_register"
    if not mlbam_id:
        return "no_mlbam_id"
    return int(mlbam_id)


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
