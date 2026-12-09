"""Builds the snapshot and its provenance manifest from the source files."""

import csv
import hashlib
import io
import json
from collections import Counter
from datetime import datetime
from pathlib import Path

from roster_pipeline import overlap, savant
from roster_pipeline.models import (
    Hitter,
    Manifest,
    OverlapCheck,
    SeasonLine,
    Snapshot,
    UnmatchedPlayer,
    snapshot_schema,
)


# The season Savant fills, because Lahman hasn't published it yet. The snapshot
# covers it and the seasons before it that Lahman has published.
SAVANT_SEASON = 2026
LAHMAN_SEASONS = (2024, 2025)


def build(sources_dir: Path, out_dir: Path, *, built_at: datetime,
          pipeline_sha: str) -> Manifest:
    """Builds the snapshot, its schema and the provenance manifest into `out_dir`, and
    returns the manifest.

    `built_at` and `pipeline_sha` are the build time and the pipeline's git commit,
    which the manifest records. The caller supplies them so the build stays repeatable.
    """
    sources = _SourceReader(sources_dir)
    people = {row["playerID"]: row for row in sources.read("lahman/People.csv")}
    people_by_bbref = {row["bbrefID"]: row for row in people.values() if row["bbrefID"]}
    register = sources.read_all("chadwick/people-*.csv")
    register_by_mlbam = {int(row["key_mlbam"]): row for row in register if row["key_mlbam"]}
    # Most register rows have no Baseball-Reference ID, so blanks are left out rather
    # than all landing on one key.
    register_by_bbref = {row["key_bbref"]: row for row in register if row["key_bbref"]}
    batting = sources.read("lahman/Batting.csv")
    if any(int(row["yearID"]) == SAVANT_SEASON for row in batting):
        # Lahman wins for every season it covers, so switching would change the season's
        # lines. That's a refresh with a comparison report, never a plain rebuild.
        raise ValueError(
            f"lahman/Batting.csv now has {SAVANT_SEASON}, the season Savant fills. "
            "Switching it to Lahman is a refresh with a comparison report: see "
            "pipeline/README.md."
        )
    # Only these seasons' rows are parsed, so blanks in early seasons can't matter.
    lahman_lines = {
        season: _season_lines([row for row in batting if int(row["yearID"]) == season], season)
        for season in LAHMAN_SEASONS
    }
    nameless = sorted({player_id for lines in lahman_lines.values()
                       for player_id, line in lines.items()
                       if line.pa > 0 and player_id not in people})
    if nameless:
        raise ValueError("lahman/Batting.csv has batters with no row in "
                         f"lahman/People.csv: {', '.join(nameless)}")
    pitchers = _pitchers(sources.read("lahman/Appearances.csv"))
    savant_exports = savant.load(sources.read_table)
    mismatches = []
    overlap_seasons = []
    for season in LAHMAN_SEASONS:
        lahman_by_mlbam: dict[int, SeasonLine] = {}
        names: dict[int, str] = {}
        for player_id, line in lahman_lines[season].items():
            person = people[player_id]
            registered = register_by_bbref.get(person["bbrefID"]) if person["bbrefID"] else None
            if line.pa > 0 and registered and registered["key_mlbam"]:
                lahman_by_mlbam[int(registered["key_mlbam"])] = line
                names[int(registered["key_mlbam"])] = f"{person['nameFirst']} {person['nameLast']}"
        season_batting = savant_exports.batting[season]
        for row in season_batting:
            names.setdefault(int(row["player_id"]), _first_last(row["last_name, first_name"]))
        result, season_mismatches = overlap.compare(season, lahman_by_mlbam,
                                                    _savant_lines(season_batting), names)
        overlap_seasons.append(result)
        mismatches += season_mismatches
    if mismatches:
        raise ValueError(
            f"The overlap check failed: Lahman and Savant differ by more than "
            f"{overlap.TOLERANCE} for these players.\n"
            + "\n".join(f"  {mismatch}" for mismatch in mismatches)
        )
    savant_batting = savant_exports.batting[SAVANT_SEASON]
    savant_lines = _savant_lines(savant_batting)
    savant_names = {int(row["player_id"]): _first_last(row["last_name, first_name"])
                    for row in savant_batting}
    # Every 2026 batter goes into the snapshot or, if they can't be linked, the
    # manifest's unmatched list. Nobody is dropped silently.
    hitters: list[Hitter] = []
    unmatched: list[UnmatchedPlayer] = []
    for mlbam_id, line in sorted(savant_lines.items()):
        registered = register_by_mlbam.get(mlbam_id)
        if registered is None:
            unmatched.append(UnmatchedPlayer(mlbam_id=mlbam_id, name=savant_names[mlbam_id],
                                             reason="not_in_register"))
            continue
        person = people_by_bbref.get(registered["key_bbref"])
        if person is None:
            # A newcomer: Lahman hasn't published a season for them yet.
            hitters.append(Hitter(
                mlbam_id=mlbam_id, lahman_id=None,
                name=f"{registered['name_first']} {registered['name_last']}",
                seasons=[line],
            ))
            continue
        player_id = person["playerID"]
        if player_id in pitchers:
            continue
        earlier = [lines[player_id] for lines in lahman_lines.values()
                   if player_id in lines and lines[player_id].pa > 0]
        hitters.append(Hitter(mlbam_id=mlbam_id, lahman_id=player_id,
                              name=f"{person['nameFirst']} {person['nameLast']}",
                              seasons=[*earlier, line]))
    snapshot = Snapshot(built_at=built_at, season=SAVANT_SEASON, hitters=hitters)
    manifest = Manifest(
        built_at=built_at,
        pipeline_sha=pipeline_sha,
        snapshot_schema_version=snapshot.schema_version,
        source_sha256=sources.sha256(),
        unmatched=unmatched,
        overlap_check=OverlapCheck(tolerance=overlap.TOLERANCE, seasons=overlap_seasons),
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


def _first_last(last_first: str) -> str:
    """Savant's "Last, First" as "First Last"."""
    last, _, first = last_first.partition(", ")
    return f"{first} {last}" if first else last


def _pitchers(appearances: list[dict[str, str]]) -> set[str]:
    """Players whose games pitched are at least half their games, all teams combined, in
    the latest of the Lahman seasons the snapshot covers that has them.

    Two-way players, hitters who pitched in a blowout, and players with no Appearances
    row in those seasons stay hitters.
    """
    games: Counter[tuple[str, int]] = Counter()
    games_pitched: Counter[tuple[str, int]] = Counter()
    latest: dict[str, int] = {}
    for row in appearances:
        season = int(row["yearID"])
        if season in LAHMAN_SEASONS:
            key = (row["playerID"], season)
            games[key] += int(row["G_all"])
            games_pitched[key] += int(row["G_p"])
            latest[row["playerID"]] = max(latest.get(row["playerID"], season), season)
    return {player_id for player_id, season in latest.items()
            if games[player_id, season]
            and 2 * games_pitched[player_id, season] >= games[player_id, season]}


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


def _savant_lines(batting: list[dict[str, str]]) -> dict[int, SeasonLine]:
    """Each Savant batting row as a season line, by MLBAM ID.

    PA is counted as it is for Lahman, so it leaves out catcher's interference,
    which Savant's own PA includes.
    """
    lines = {}
    for row in batting:
        stats = {field: int(row[column]) for field, column in _SAVANT_COLUMN_BY_FIELD.items()}
        lines[int(row["player_id"])] = SeasonLine(
            season=int(row["year"]),
            pa=stats["ab"] + stats["bb"] + stats["hbp"] + stats["sh"] + stats["sf"],
            **stats,
        )
    return lines


_SAVANT_COLUMN_BY_FIELD = {
    "g": "b_game", "ab": "ab", "r": "r_run", "h": "hit", "doubles": "double",
    "triples": "triple", "hr": "home_run", "rbi": "b_rbi", "sb": "r_total_stolen_base",
    "cs": "r_total_caught_stealing", "bb": "walk", "so": "strikeout",
    "ibb": "b_intent_walk", "hbp": "b_hit_by_pitch", "sh": "b_sac_bunt", "sf": "b_sac_fly",
    "gidp": "b_gnd_into_dp",
}

_LAHMAN_COLUMN_BY_FIELD = {
    "g": "G", "ab": "AB", "r": "R", "h": "H", "doubles": "2B", "triples": "3B",
    "hr": "HR", "rbi": "RBI", "sb": "SB", "cs": "CS", "bb": "BB", "so": "SO",
    "ibb": "IBB", "hbp": "HBP", "sh": "SH", "sf": "SF", "gidp": "GIDP",
}
