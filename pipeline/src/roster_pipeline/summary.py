"""The diff summary for a refresh's `data:` PR: what changed between the committed snapshot
and each club's pool and the refreshed ones (ADR-0005)."""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

from roster_pipeline import backtest
from roster_pipeline.build import MANIFEST_FILE, SNAPSHOT_FILE
from roster_pipeline.clubs import read_pool
from roster_pipeline.models import (
    Backtest,
    ClubProfile,
    Hitter,
    Manifest,
    Pool,
    PositionalNeed,
    ProjectedSeason,
    Snapshot,
    UpsideFlagRule,
)

# A longer list of hitters added or removed is folded away, so the rest stays in view.
LONGEST_UNFOLDED = 10
# A reviewer reads the biggest projection changes for what moved the board most. Past this
# many, the summary says how many more moved.
MOST_CHANGES_LISTED = 10


@dataclass(frozen=True)
class BuiltSnapshot:
    """A snapshot, its provenance manifest and each club's pool, as the build wrote them."""

    snapshot: Snapshot
    manifest: Manifest
    # Each club's pool, by the club's name.
    pools: dict[str, Pool]

    @classmethod
    def read(cls, data_dir: Path, clubs: Sequence[ClubProfile]) -> "BuiltSnapshot":
        """The snapshot and the manifest in `data_dir`, and the pool of each of `clubs`, in
        their order."""
        return cls(Snapshot.model_validate_json((data_dir / SNAPSHOT_FILE).read_text()),
                   Manifest.model_validate_json((data_dir / MANIFEST_FILE).read_text()),
                   {club.name: read_pool(data_dir, club.abbreviation) for club in clubs})


def diff_summary(committed: BuiltSnapshot, refreshed: BuiltSnapshot) -> str:
    """The refresh PR's diff summary, in Markdown: hitters added and removed, the biggest
    projection changes, each club's positional needs and the targets added to and removed from
    its pool, the upside flags gained and lost, unmatched players, the backtest and the manifest's
    highlights."""
    before, after = _hitters(committed.snapshot), _hitters(refreshed.snapshot)
    rows = _Rows(with_rows={hitter.mlbam_id
                            for snapshot in (committed.snapshot, refreshed.snapshot)
                            for hitter in snapshot.hitters if hitter.contract},
                 targets={mlbam_id for pool in refreshed.pools.values()
                          for mlbam_id in pool.targets})
    lines = [
        *_hitters_section(before, after),
        *_projection_changes(before, after, refreshed.snapshot.season + 1),
        *(line for name, pool in refreshed.pools.items()
          for line in _pool(name, committed.pools[name], pool, before, after,
                            refreshed.snapshot.season, rows)),
        *_upside_flags(before, after),
        *_unmatched(len(committed.manifest.unmatched), len(refreshed.manifest.unmatched)),
        *_backtest(committed.snapshot.backtest, refreshed.snapshot.backtest),
        *_manifest_highlights(committed.manifest, refreshed.manifest),
    ]
    return "\n".join(lines)


def _hitters_section(before: dict[int, Hitter], after: dict[int, Hitter]) -> list[str]:
    return ["### Hitters", "", *_added_and_removed(before, after, "hitter")]


def _added_and_removed(before: dict[int, Hitter], after: dict[int, Hitter], noun: str) -> list[str]:
    """How many hitters there are now, against before, and each one added and removed, by
    MLBAM ID. Each is a `noun`."""
    added = [after[mlbam_id] for mlbam_id in sorted(after.keys() - before.keys())]
    removed = [before[mlbam_id] for mlbam_id in sorted(before.keys() - after.keys())]
    return [
        f"{_counted(len(after), noun)}, {_moved(len(before), len(after))}: "
        f"{len(added) or 'none'} added and {len(removed) or 'none'} removed.",
        "",
        *_hitter_list("Added", added),
        *_hitter_list("Removed", removed),
    ]


def _hitter_list(label: str, hitters: list[Hitter]) -> list[str]:
    return _list(label, [_hitter(hitter) for hitter in hitters], "hitter")


def _list(label: str, items: list[str], noun: str) -> list[str]:
    """The items as bullets, folded away when there are many. Each is a `noun`."""
    if not items:
        return []
    bullets = [f"- {item}" for item in items]
    if len(items) <= LONGEST_UNFOLDED:
        return [f"{label}:", *bullets, ""]
    return [f"<details><summary>{label}: {_counted(len(items), noun)}</summary>", "",
            *bullets, "", "</details>", ""]


@dataclass(frozen=True)
class _Rows:
    """The committed and refreshed snapshots' contract rows against every club's refreshed pool:
    the hitters with rows, and every club's targets, by MLBAM ID."""

    with_rows: set[int]
    targets: set[int]

    def to_add(self, refreshed: Pool) -> list[int]:
        """The club's refreshed targets with no row."""
        return [mlbam_id for mlbam_id in refreshed.targets if mlbam_id not in self.with_rows]

    def to_remove(self, committed: Pool) -> list[int]:
        """The rows of the club's committed targets who are no club's target now."""
        return [mlbam_id for mlbam_id in committed.targets
                if mlbam_id in self.with_rows and mlbam_id not in self.targets]


def _pool(club_name: str, committed: Pool, refreshed: Pool, before: dict[int, Hitter],
          after: dict[int, Hitter], season: int, rows: _Rows) -> list[str]:
    """The club's section: its needs, committed against refreshed, the targets added and
    removed, and the contract `rows` to add and remove. A target is named from the hitters
    `before` or `after` the refresh, by MLBAM ID, whichever snapshot their pool is from.
    `season` is the refreshed snapshot's."""
    was = {need.position: need for need in committed.positional_needs}
    now = {need.position: need for need in refreshed.positional_needs}
    positions = [*now, *(position for position in was if position not in now)]
    return [
        f"### {club_name}: positional needs and the pool",
        "",
        f"{_counted(len(now), 'positional need')}, {_moved(len(was), len(now))}. Each is the "
        f"club's best {season + 1} Projected WAR (approx.) there, against the regulars' median:",
        "",
        *_table([(position, _need(was.get(position)), _need(now.get(position)))
                 for position in positions]),
        "",
        *_added_and_removed({mlbam_id: before[mlbam_id] for mlbam_id in committed.targets},
                            {mlbam_id: after[mlbam_id] for mlbam_id in refreshed.targets},
                            "target"),
        *_rows_to_add_and_remove([after[mlbam_id] for mlbam_id in rows.to_add(refreshed)],
                                 [before[mlbam_id] for mlbam_id in rows.to_remove(committed)]),
    ]


def _rows_to_add_and_remove(to_add: list[Hitter], to_remove: list[Hitter]) -> list[str]:
    """The club's contract rows to add, for its targets with none, and to remove, for the
    hitters who left its pool and are no club's target now."""
    if not to_add and not to_remove:
        return ["No contract rows to add or remove.", ""]
    return [*_hitter_list("Contract rows to add", to_add),
            *_hitter_list("Contract rows to remove, as no club's target", to_remove)]


def _need(need: PositionalNeed | None) -> str:
    if need is None:
        return "not a need"
    # A median can fall halfway between two tenths, so it shows a second decimal when it has one.
    median = f"{need.regulars_median:.2f}".removesuffix("0")
    return f"{need.club_best:.1f} against {median}"


@dataclass(frozen=True)
class _ProjectionChange:
    """How far a hitter's first projected season moved."""

    hitter: Hitter
    was: ProjectedSeason
    now: ProjectedSeason

    @property
    def war(self) -> float:
        return round(self.now.war - self.was.war, 1)

    @property
    def woba(self) -> float:
        return round(self.now.woba - self.was.woba, 3)

    @property
    def biggest_first(self) -> tuple[float, float, int]:
        """By how far Projected WAR (approx.) moved, then wOBA, then MLBAM ID."""
        return -abs(self.war), -abs(self.woba), self.hitter.mlbam_id


def _projection_changes(before: dict[int, Hitter], after: dict[int, Hitter],
                        season: int) -> list[str]:
    """The hitters in both snapshots whose first projected season moved."""
    changes = [_ProjectionChange(after[mlbam_id], before[mlbam_id].projection.seasons[0],
                                 after[mlbam_id].projection.seasons[0])
               for mlbam_id in before.keys() & after.keys()]
    moved = sorted((change for change in changes if change.war or change.woba),
                   key=lambda change: change.biggest_first)
    heading = ["### Biggest projection changes", ""]
    if not moved:
        return [*heading, f"No hitter's {season} projection moved.", ""]
    intro = f"{season} Projected WAR (approx.), the board's default sort, for "
    if len(moved) > MOST_CHANGES_LISTED:
        intro += (f"the {MOST_CHANGES_LISTED} hitters in both snapshots whose projection "
                  f"moved most. {len(moved)} moved.")
    else:
        intro += "hitters in both snapshots."
    return [
        *heading,
        intro,
        "",
        "| Hitter | Projected WAR (approx.) | Change | wOBA |",
        "| --- | --- | --- | --- |",
        *(f"| {_hitter(change.hitter)} | {change.was.war:.1f} → {change.now.war:.1f} "
          f"| {_signed(change.war)} | {_woba(change.was.woba)} → {_woba(change.now.woba)} |"
          for change in moved[:MOST_CHANGES_LISTED]),
        "",
    ]


_RULE_NAMES: dict[UpsideFlagRule, str] = {
    "xwoba_ahead_of_woba": "xwOBA ahead of wOBA",
    "hard_contact_on_the_ground": "hard contact on the ground",
}


def _upside_flags(before: dict[int, Hitter], after: dict[int, Hitter]) -> list[str]:
    """How many hitters carry an upside flag, and each flag gained and lost."""
    def carried(hitters: dict[int, Hitter]) -> set[tuple[int, UpsideFlagRule]]:
        return {(mlbam_id, flag.rule) for mlbam_id, hitter in hitters.items()
                for flag in hitter.upside_flags}

    def named(flags: set[tuple[int, UpsideFlagRule]], hitters: dict[int, Hitter]) -> list[str]:
        return [f"{_hitter(hitters[mlbam_id])}: {_RULE_NAMES[rule]}"
                for mlbam_id, rule in sorted(flags)]

    was, now = carried(before), carried(after)
    hitters_was, hitters_now = (len({mlbam_id for mlbam_id, _ in flags}) for flags in (was, now))
    return [
        "### Upside flags",
        "",
        f"{_counted(hitters_now, 'flagged hitter')}, {_moved(hitters_was, hitters_now)}: "
        f"{len(now - was) or 'none'} gained and {len(was - now) or 'none'} lost.",
        "",
        *_list("Gained", named(now - was, after), "flag"),
        *_list("Lost", named(was - now, before), "flag"),
    ]


def _unmatched(before: int, after: int) -> list[str]:
    return ["### Unmatched players", "",
            f"{_counted(after, 'unmatched player')}, {_moved(before, after)}. Each is left "
            "out of the snapshot and listed in the manifest with the reason.", ""]


def _backtest(before: Backtest, after: Backtest) -> list[str]:
    history = backtest.seasons_before(after.season)
    errors = [("Marcel", before.marcel, after.marcel),
              ("Marcel as published", before.marcel_as_published, after.marcel_as_published),
              *((name, was, now) for (name, was), now
                in zip(backtest.baselines(before).items(), backtest.baselines(after).values()))]
    return [
        "### Backtest",
        "",
        f"{after.season} projected from {history[0]}–{history[-1] % 100:02} and scored "
        "against what happened. CI fails a snapshot unless Marcel's error is lower than "
        "both baselines'.",
        "",
        *_table([("Hitters scored", before.hitters_scored, after.hitters_scored),
                 *((f"Error: {name}", backtest.format_error(was), backtest.format_error(now))
                   for name, was, now in errors)]),
        "",
    ]


def _manifest_highlights(before: Manifest, after: Manifest) -> list[str]:
    return [
        "### Manifest highlights",
        "",
        f"Built {_built_at(after.built_at)} from pipeline commit {after.pipeline_sha[:7]}, "
        f"against the committed snapshot built {_built_at(before.built_at)}.",
        "",
        _source_files(before.source_sha256, after.source_sha256),
        "",
        *_table([("Schema version", before.snapshot_schema_version,
                  after.snapshot_schema_version),
                 *_overlap_rows(before, after)]),
        "",
    ]


def _source_files(before: dict[str, str], after: dict[str, str]) -> str:
    """Which source files changed, by their checksums, and which the build read for the
    first time or no longer reads."""
    changed = [path for path in before.keys() & after.keys() if before[path] != after[path]]
    groups = [("Source files changed", changed), ("New", after.keys() - before.keys()),
              ("No longer read", before.keys() - after.keys())]
    sentences = [f"{label}: {', '.join(f'`{path}`' for path in sorted(paths))}."
                 for label, paths in groups if paths]
    return " ".join(sentences) or "No source file changed."


def _overlap_rows(before: Manifest, after: Manifest) -> list[tuple[str, object, object]]:
    """Each season's overlap check, committed against refreshed. A season only one of them
    compared shows a dash for the other."""
    committed, refreshed = ({season.season: season for season in manifest.overlap_check.seasons}
                            for manifest in (before, after))
    rows = []
    for season in sorted(committed.keys() | refreshed.keys()):
        was, now = committed.get(season), refreshed.get(season)
        rows += [
            (f"Overlap check, {season}: players compared",
             *(checked.players_compared if checked else "—" for checked in (was, now))),
            (f"Overlap check, {season}: differences within the tolerance of "
             f"{after.overlap_check.tolerance}",
             *(len(checked.differences) if checked else "—" for checked in (was, now))),
        ]
    return rows


def _table(rows: list[tuple[str, object, object]]) -> list[str]:
    """Values a reviewer compares, committed against refreshed."""
    return ["| | Committed | Refreshed |", "| --- | --- | --- |",
            *(f"| {label} | {was} | {now} |" for label, was, now in rows)]


def _hitters(snapshot: Snapshot) -> dict[int, Hitter]:
    return {hitter.mlbam_id: hitter for hitter in snapshot.hitters}


def _hitter(hitter: Hitter) -> str:
    """A hitter by name and MLBAM ID, since two hitters can share a name."""
    return f"{hitter.name} (MLBAM {hitter.mlbam_id})"


def _built_at(built_at: datetime) -> str:
    return f"{built_at:%Y-%m-%d %H:%M} UTC"


def _counted(n: int, noun: str) -> str:
    return f"{n} {noun}" if n == 1 else f"{n} {noun}s"


def _moved(before: int, after: int) -> str:
    if after == before:
        return "as before"
    was = before or "none"
    return f"up from {was}" if after > before else f"down from {was}"


def _signed(wins: float) -> str:
    """+1.3, 0.0 or −0.8, with a true minus sign."""
    if not wins:
        return "0.0"
    return f"{wins:+.1f}".replace("-", "−")


def _woba(woba: float) -> str:
    """A wOBA as the board shows it: .320."""
    return f"{woba:.3f}".removeprefix("0")
