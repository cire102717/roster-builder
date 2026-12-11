"""The diff summary for a refresh's `data:` PR: what changed between the committed snapshot
and the refreshed one (ADR-0005)."""

import json
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

from roster_pipeline import backtest
from roster_pipeline.models import Backtest


@dataclass(frozen=True)
class BuiltSnapshot:
    """A snapshot and its provenance manifest, as the build wrote them."""

    snapshot: dict
    manifest: dict

    @classmethod
    def read(cls, data_dir: Path) -> "BuiltSnapshot":
        return cls(snapshot=json.loads((data_dir / "snapshot.json").read_text()),
                   manifest=json.loads((data_dir / "manifest.json").read_text()))


def diff_summary(committed: BuiltSnapshot, refreshed: BuiltSnapshot) -> str:
    """The refresh PR's description, in Markdown."""
    before = _hitters(committed)
    after = _hitters(refreshed)
    added = [after[mlbam_id] for mlbam_id in sorted(after.keys() - before.keys())]
    removed = [before[mlbam_id] for mlbam_id in sorted(before.keys() - after.keys())]
    lines = [
        "### Hitters",
        "",
        f"{_counted(len(after), 'hitter')}, {_moved(len(before), len(after))}: "
        f"{_count(added)} added and {_count(removed)} removed.",
        "",
    ]
    for label, hitters in [("Added", added), ("Removed", removed)]:
        lines += _hitter_list(label, hitters)
    lines += _projection_changes(before, after, refreshed.snapshot["season"] + 1)
    lines += _unmatched(len(committed.manifest["unmatched"]),
                        len(refreshed.manifest["unmatched"]))
    lines += _backtest(Backtest.model_validate(committed.snapshot["backtest"]),
                       Backtest.model_validate(refreshed.snapshot["backtest"]))
    lines += _manifest_highlights(committed.manifest, refreshed.manifest)
    return "\n".join(lines)


def _backtest(before: Backtest, after: Backtest) -> list[str]:
    history = backtest.seasons_before(after.season)
    rows = [("Hitters scored", before.hitters_scored, after.hitters_scored)]
    errors = [("Marcel", before.marcel, after.marcel),
              ("Marcel as published", before.marcel_as_published, after.marcel_as_published),
              *((name, was, now) for (name, was), now
                in zip(backtest.baselines(before).items(), backtest.baselines(after).values()))]
    rows += [(f"Error: {name}", backtest.format_error(was), backtest.format_error(now))
             for name, was, now in errors]
    return [
        "### Backtest",
        "",
        f"{after.season} projected from {history[0]}–{history[-1] % 100:02} and scored "
        "against what happened. CI fails a snapshot unless Marcel's error is lower than "
        "both baselines'.",
        "",
        *_table(rows),
        "",
    ]


def _table(rows: list[tuple[str, object, object]]) -> list[str]:
    """Values a reviewer compares, committed against refreshed."""
    return ["| | Committed | Refreshed |", "| --- | --- | --- |",
            *(f"| {label} | {was} | {now} |" for label, was, now in rows)]


def _manifest_highlights(before: dict, after: dict) -> list[str]:
    return [
        "### Manifest highlights",
        "",
        f"Built {_built_at(after)} from pipeline commit {after['pipeline_sha'][:7]}, "
        f"against the committed snapshot built {_built_at(before)}.",
        "",
        _source_files(before["source_sha256"], after["source_sha256"]),
        "",
        *_table(_manifest_rows(before, after)),
        "",
    ]


def _manifest_rows(before: dict, after: dict) -> list[tuple[str, object, object]]:
    """The manifest's values a reviewer compares, committed against refreshed."""
    rows = [("Schema version", before["snapshot_schema_version"],
             after["snapshot_schema_version"])]
    was, now = (_overlap_seasons(manifest) for manifest in (before, after))
    tolerance = after["overlap_check"]["tolerance"]
    for season in sorted(was.keys() | now.keys()):
        compared, differences = was.get(season, {}), now.get(season, {})
        label = f"Overlap check, {season}"
        rows += [
            (f"{label}: players compared", compared.get("players_compared", "—"),
             differences.get("players_compared", "—")),
            (f"{label}: differences within the tolerance of {tolerance}",
             len(compared["differences"]) if compared else "—",
             len(differences["differences"]) if differences else "—"),
        ]
    return rows


def _overlap_seasons(manifest: dict) -> dict[int, dict]:
    return {season["season"]: season for season in manifest["overlap_check"]["seasons"]}


def _source_files(before: dict[str, str], after: dict[str, str]) -> str:
    """Which source files changed, by their checksums, and which the build read for the
    first time or no longer reads."""
    changed = [path for path in before.keys() & after.keys() if before[path] != after[path]]
    groups = [("Source files changed", changed), ("New", after.keys() - before.keys()),
              ("No longer read", before.keys() - after.keys())]
    sentences = [f"{label}: {', '.join(f'`{path}`' for path in sorted(paths))}."
                 for label, paths in groups if paths]
    return " ".join(sentences) or "No source file changed."


def _built_at(manifest: dict) -> str:
    return f"{datetime.fromisoformat(manifest['built_at']):%Y-%m-%d %H:%M} UTC"


def _unmatched(before: int, after: int) -> list[str]:
    return ["### Unmatched players", "",
            f"{_counted(after, 'unmatched player')}, {_moved(before, after)}. Each is left "
            "out of the snapshot and listed in the manifest with the reason.", ""]


def _projection_changes(before: dict[int, dict], after: dict[int, dict],
                        season: int) -> list[str]:
    """The hitters in both snapshots whose first projected season moved, by how far their
    Projected WAR (approx.) moved, then their wOBA."""
    moved = []
    for mlbam_id in sorted(before.keys() & after.keys()):
        was, now = (_first_projected(hitters[mlbam_id]) for hitters in (before, after))
        war, woba = round(now["war"] - was["war"], 1), round(now["woba"] - was["woba"], 3)
        if war or woba:
            moved.append((-abs(war), -abs(woba), after[mlbam_id], was, now, war))
    moved.sort(key=lambda change: change[:2])
    if not moved:
        return ["### Biggest projection changes", "",
                f"No hitter's {season} projection moved.", ""]
    intro = f"{season} Projected WAR (approx.), the board's default sort, for "
    if len(moved) > MOST_CHANGES_LISTED:
        intro += (f"the {MOST_CHANGES_LISTED} hitters in both snapshots whose projection "
                  f"moved most. {len(moved)} moved.")
    else:
        intro += "hitters in both snapshots."
    return [
        "### Biggest projection changes",
        "",
        intro,
        "",
        "| Hitter | Projected WAR (approx.) | Change | wOBA |",
        "| --- | --- | --- | --- |",
        *(f"| {_hitter(hitter)} | {was['war']:.1f} → {now['war']:.1f} | {_signed(war)} "
          f"| {_woba(was['woba'])} → {_woba(now['woba'])} |"
          for *_, hitter, was, now, war in moved[:MOST_CHANGES_LISTED]),
        "",
    ]


MOST_CHANGES_LISTED = 10


def _first_projected(hitter: dict) -> dict:
    return hitter["projection"]["seasons"][0]


def _signed(runs_or_wins: float) -> str:
    """+1.3, 0.0 or −0.8, with a true minus sign."""
    if not runs_or_wins:
        return "0.0"
    return f"{runs_or_wins:+.1f}".replace("-", "−")


def _woba(woba: float) -> str:
    """A wOBA as the board shows it: .320."""
    return f"{woba:.3f}".removeprefix("0")


# A longer list of hitters added or removed is folded away, so the rest stays in view.
LONGEST_UNFOLDED = 10


def _hitter_list(label: str, hitters: list[dict]) -> list[str]:
    if not hitters:
        return []
    bullets = [f"- {_hitter(hitter)}" for hitter in hitters]
    if len(hitters) <= LONGEST_UNFOLDED:
        return [f"{label}:", *bullets, ""]
    return [f"<details><summary>{label}: {_counted(len(hitters), 'hitter')}</summary>", "",
            *bullets, "", "</details>", ""]


def _hitters(built: BuiltSnapshot) -> dict[int, dict]:
    return {hitter["mlbam_id"]: hitter for hitter in built.snapshot["hitters"]}


def _hitter(hitter: dict) -> str:
    return f"{hitter['name']} (MLBAM {hitter['mlbam_id']})"


def _counted(n: int, noun: str) -> str:
    return f"{n} {noun}" if n == 1 else f"{n} {noun}s"


def _moved(before: int, after: int) -> str:
    if after == before:
        return "as before"
    was = before or "none"
    return f"up from {was}" if after > before else f"down from {was}"


def _count(hitters: list) -> str:
    return str(len(hitters)) if hitters else "none"
