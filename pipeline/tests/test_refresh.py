"""Seam 1, the refresh: the committed snapshot and sample source files in; the diff summary
and the `data:` PR out, or a refresh that stops before opening one."""

import json
from collections.abc import Sequence
from dataclasses import dataclass, replace
from datetime import UTC, datetime
from pathlib import Path

import pytest
from roster_pipeline import build
from roster_pipeline.build import WRITTEN_FILES
from roster_pipeline.models import ClubProfile, Contract, Pool, PositionalNeed
from roster_pipeline.refresh import CiRun, RefreshStopped, refresh
from roster_pipeline.summary import BuiltSnapshot, diff_summary

from fake_club import FAKE_CLUB, SECOND_CLUB
from source_files import SourceFiles

# The clock and the pipeline's git commit are system edges, so tests fix them.
COMMITTED_AT = datetime(2026, 12, 9, 17, 30, 5, tzinfo=UTC)
REFRESHED_AT = datetime(2026, 12, 11, 9, 15, 0, tzinfo=UTC)
PIPELINE_SHA = "0123456789abcdef0123456789abcdef01234567"
# The branch a refresh at REFRESHED_AT pushes.
REFRESH_BRANCH = "data/refresh-2026-12-11-091500"
# The clubs of two_clubs' sample files.
CLUBS = [FAKE_CLUB, SECOND_CLUB]


def built(sources: SourceFiles, data_dir: Path, *, clubs: Sequence[ClubProfile] = (),
          rows_json: str = "[]", trade_reports_json: str = "[]",
          built_at: datetime = COMMITTED_AT) -> BuiltSnapshot:
    """The build of `sources` into `data_dir`, for `clubs`, with `rows_json` and
    `trade_reports_json`, which a refresh reads from `data_dir` too. Unless a test is about the
    clubs' pools, it's for none: the rest of the summary is the same for every club."""
    data_dir.mkdir(parents=True, exist_ok=True)
    (data_dir / "contracts.json").write_text(rows_json)
    (data_dir / "trade-reports.json").write_text(trade_reports_json)
    build(sources.write(), data_dir, clubs=clubs, rows_json=rows_json,
          trade_reports_json=trade_reports_json, built_at=built_at, pipeline_sha=PIPELINE_SHA)
    return BuiltSnapshot.read(data_dir, clubs)


def hitters(root: Path, names: list[str]) -> SourceFiles:
    """A hitter for each name, with the same 2025 Lahman and 2026 Savant lines. Each one's
    Lahman ID is their last name and 01, and their MLBAM IDs are 600001, 600002 and so on,
    in order."""
    sources = SourceFiles(root)
    for name in names:
        first, last = name.split(" ")
        player_id = f"{last.lower()}01"
        (sources.person(player_id, first, last)
         .batting(player_id, 2025, G=150, AB=540, H=140, HR=20, BB=61)
         .appearance(player_id, 2025, G_all=150)
         .savant_batting(player_id, 2026, G=145, AB=520, H=135, HR=18, BB=58))
    return sources


def one_hitter(root: Path) -> SourceFiles:
    """Alex Tester, Lahman ID tester01 and MLBAM ID 600001."""
    return hitters(root, ["Alex Tester"])


def two_clubs(root: Path) -> SourceFiles:
    """Ann Abel, MLBAM ID 600001, who plays for the first fake club, and Ben Baker, 600002, for
    the second. They're DHs with the same lines, so neither club needs a DH."""
    return (hitters(root, ["Ann Abel", "Ben Baker"])
            .played_for("abel01", 2026, FAKE_CLUB.abbreviation)
            .played_for("baker01", 2026, SECOND_CLUB.abbreviation))


def with_ben_slugging(sources: SourceFiles) -> SourceFiles:
    """The sources with Ben Baker's 2026 line far better than Ann Abel's, so the first fake club
    needs a DH, and Ben Baker is its target."""
    return sources.savant_batting("baker01", 2026, G=155, AB=560, H=200, HR=50, BB=100)


def with_a_rookie(sources: SourceFiles) -> SourceFiles:
    """The sources with Rio Rookie, MLBAM ID 800123, added: a 2026 debut, too few PA to be a
    regular, so no club's pool changes."""
    return (sources.not_in_lahman("Rio", "Rookie", mlbam_id=800123)
            .savant_batting(800123, 2026, G=60, AB=200, H=50, BB=15))


def projecting(built_snapshot: BuiltSnapshot,
               first_season: dict[int, tuple[float, float]]) -> BuiltSnapshot:
    """The snapshot with each listed hitter's first projected season set to the
    Projected WAR (approx.) and wOBA given for them, by MLBAM ID."""
    snapshot = built_snapshot.snapshot.model_copy(deep=True)
    for hitter in snapshot.hitters:
        if hitter.mlbam_id in first_season:
            season = hitter.projection.seasons[0]
            season.war, season.woba = first_season[hitter.mlbam_id]
    return replace(built_snapshot, snapshot=snapshot)


def pooling(built_snapshot: BuiltSnapshot,
            pools: dict[str, tuple[list[tuple[str, float, float]], set[int]]]) -> BuiltSnapshot:
    """The build with each club's pool set to the one given, by the club's name: its positional
    needs, each a position, the club's best and the regulars' median, and its targets' MLBAM
    IDs."""
    return replace(built_snapshot, pools={
        name: Pool(positional_needs=[PositionalNeed(position=position, club_best=best,
                                                    regulars_median=median)
                                     for position, best, median in needs],
                   targets=sorted(targets))
        for name, (needs, targets) in pools.items()})


def contracting(built_snapshot: BuiltSnapshot, mlbam_ids: set[int]) -> BuiltSnapshot:
    """The snapshot with each listed hitter, by MLBAM ID, carrying a contract row's contract, as a
    free agent, and no one else."""
    snapshot = built_snapshot.snapshot.model_copy(deep=True)
    for hitter in snapshot.hitters:
        hitter.contract = Contract.model_validate({
            "team": None,
            "terms": {"kind": "free agent",
                      "sources": [{"title": f"{hitter.name} is a free agent",
                                   "publisher": "The Daily Example",
                                   "url": f"https://news.example.com/{hitter.mlbam_id}",
                                   "published": "2026-12-01"}]},
        }) if hitter.mlbam_id in mlbam_ids else None
    return replace(built_snapshot, snapshot=snapshot)


def scoring(built_snapshot: BuiltSnapshot, **backtest) -> BuiltSnapshot:
    """The snapshot with its backtest's results set to those given."""
    snapshot = built_snapshot.snapshot.model_copy(
        update={"backtest": built_snapshot.snapshot.backtest.model_copy(update=backtest)})
    return replace(built_snapshot, snapshot=snapshot)


def reading(built_snapshot: BuiltSnapshot, source_sha256: dict[str, str]) -> BuiltSnapshot:
    """The build, with the manifest recording that it read these source files."""
    return replace(built_snapshot, manifest=built_snapshot.manifest.model_copy(
        update={"source_sha256": source_sha256}))


@dataclass
class PullRequest:
    branch: str
    title: str
    body: str
    draft: bool


class FakeRepo:
    """git and GitHub, the refresh's system edges: records what was pushed, opened and
    deleted, and whether the checkout is back on main. A step in `failing` raises what it
    maps to, as git or gh would."""

    def __init__(self, *, ci_passes: bool = True,
                 failing: dict[str, BaseException] | None = None):
        self.ci_passes = ci_passes
        self.failing = failing or {}
        self.on_main = True
        self.pushed: list[str] = []
        # The files committed to the branch pushed.
        self.committed: list[Path] = []
        self.deleted: list[str] = []
        # The branches CI ran on.
        self.ci_runs: list[str] = []
        self.pull_requests: list[PullRequest] = []

    def check_ready(self) -> None:
        pass

    def push_branch(self, branch: str, paths: list[Path], message: str) -> None:
        self.on_main = False
        self._step("push_branch")
        self.pushed.append(branch)
        self.committed = paths

    def run_ci(self, branch: str) -> CiRun:
        self._step("run_ci")
        self.ci_runs.append(branch)
        return CiRun(passed=self.ci_passes,
                     url="https://github.com/owner/repo/actions/runs/1")

    def open_pull_request(self, branch: str, title: str, body: str, *, draft: bool) -> str:
        self._step("open_pull_request")
        self.pull_requests.append(PullRequest(branch, title, body, draft))
        return "https://github.com/owner/repo/pull/50"

    def delete_branch(self, branch: str) -> None:
        self.deleted.append(branch)

    def switch_to_main(self) -> None:
        self.on_main = True

    def _step(self, name: str) -> None:
        if name in self.failing:
            raise self.failing[name]


def committed_files(data_dir: Path) -> dict[str, str]:
    """The files a build writes, as they are in `data_dir`, each club's pool among them."""
    paths = [*(data_dir / name for name in WRITTEN_FILES), *data_dir.glob("clubs/*/pool.json")]
    return {path.relative_to(data_dir).as_posix(): path.read_text() for path in paths}


def section(summary: str, heading: str) -> list[str]:
    """The non-blank lines under a `### heading`, up to the next heading."""
    lines = summary.splitlines()
    start = lines.index(f"### {heading}") + 1
    end = next((i for i in range(start, len(lines)) if lines[i].startswith("#")), len(lines))
    return [line for line in lines[start:end] if line.strip()]


def test_a_hitter_new_to_the_snapshot_is_listed_as_added(tmp_path):
    committed = built(one_hitter(tmp_path / "raw-committed"), tmp_path / "committed")
    refreshed = built(
        one_hitter(tmp_path / "raw-refreshed")
        .not_in_lahman("Rio", "Rookie", mlbam_id=800123)
        .savant_batting(800123, 2026, G=60, AB=200, H=50, BB=15),
        tmp_path / "refreshed", built_at=REFRESHED_AT,
    )

    assert section(diff_summary(committed, refreshed), "Hitters") == [
        "2 hitters, up from 1: 1 added and none removed.",
        "Added:",
        "- Rio Rookie (MLBAM 800123)",
    ]


def test_the_summary_compares_each_clubs_positional_needs_and_lists_its_targets_added_and_removed(
        tmp_path):
    names = ["Ann Abel", "Ben Baker", "Cal Cobb"]
    # Every target has a row, before the refresh and after it.
    sample = contracting(built(hitters(tmp_path / "raw", names), tmp_path / "data"),
                         {600001, 600002, 600003})
    committed = pooling(sample, {"Bayport Gulls": ([("1B", 0.0, 0.75)], {600001}),
                                 "Riverton Otters": ([("C", 0.8, 2.2)], {600001, 600002})})
    refreshed = pooling(sample, {"Bayport Gulls": ([("1B", 0.0, 0.75)], {600001}),
                                 "Riverton Otters": ([("C", 0.9, 2.2), ("1B", 0.0, 0.75)],
                                                     {600002, 600003})})

    summary = diff_summary(committed, refreshed)

    assert section(summary, "Bayport Gulls: positional needs and the pool") == [
        "1 positional need, as before. Each is the club's best 2027 Projected WAR (approx.) "
        "there, against the regulars' median:",
        "| | Committed | Refreshed |",
        "| --- | --- | --- |",
        "| 1B | 0.0 against 0.75 | 0.0 against 0.75 |",
        "1 target, as before: none added and none removed.",
        "No contract rows to add or remove.",
    ]
    assert section(summary, "Riverton Otters: positional needs and the pool") == [
        "2 positional needs, up from 1. Each is the club's best 2027 Projected WAR (approx.) "
        "there, against the regulars' median:",
        "| | Committed | Refreshed |",
        "| --- | --- | --- |",
        "| C | 0.8 against 2.2 | 0.9 against 2.2 |",
        "| 1B | not a need | 0.0 against 0.75 |",
        "2 targets, as before: 1 added and 1 removed.",
        "Added:",
        "- Cal Cobb (MLBAM 600003)",
        "Removed:",
        "- Ann Abel (MLBAM 600001)",
        "No contract rows to add or remove.",
    ]


def test_each_clubs_section_lists_the_contract_rows_to_add_and_remove(tmp_path):
    # The rows are unchanged. Cal Cobb joins the first club's pool, with no row. Dee Dunn leaves
    # it and is no club's target now, so his row goes. Ann Abel leaves it too, but she's still
    # the second club's target, so her row stays.
    names = ["Ann Abel", "Ben Baker", "Cal Cobb", "Dee Dunn"]
    sample = contracting(built(hitters(tmp_path / "raw", names), tmp_path / "data"),
                         {600001, 600002, 600004})
    committed = pooling(sample, {"Bayport Gulls": ([], {600001}),
                                 "Riverton Otters": ([], {600001, 600002, 600004})})
    refreshed = pooling(sample, {"Bayport Gulls": ([], {600001}),
                                 "Riverton Otters": ([], {600002, 600003})})

    summary = diff_summary(committed, refreshed)

    assert section(summary, "Bayport Gulls: positional needs and the pool")[-1] == (
        "No contract rows to add or remove.")
    assert section(summary, "Riverton Otters: positional needs and the pool")[-4:] == [
        "Contract rows to add:",
        "- Cal Cobb (MLBAM 600003)",
        "Contract rows to remove, as no club's target:",
        "- Dee Dunn (MLBAM 600004)",
    ]


def test_each_clubs_section_lists_a_dropped_hitters_contract_row_to_remove(tmp_path):
    # Cal Cobb was a target of both clubs, with a contract row, and leaves the snapshot on the
    # refresh. The refreshed snapshot no longer carries his contract or name, so the summary
    # reads both from the committed snapshot and lists him to remove for both clubs.
    committed = pooling(
        contracting(
            built(hitters(tmp_path / "raw-committed", ["Ann Abel", "Ben Baker", "Cal Cobb"]),
                  tmp_path / "committed"),
            {600001, 600002, 600003},
        ),
        {"Bayport Gulls": ([], {600001, 600003}), "Riverton Otters": ([], {600002, 600003})},
    )
    refreshed = pooling(
        contracting(
            built(hitters(tmp_path / "raw-refreshed", ["Ann Abel", "Ben Baker"]),
                  tmp_path / "refreshed", built_at=REFRESHED_AT),
            {600001, 600002},
        ),
        {"Bayport Gulls": ([], {600001}), "Riverton Otters": ([], {600002})},
    )

    summary = diff_summary(committed, refreshed)

    for club in ("Bayport Gulls", "Riverton Otters"):
        assert section(summary, f"{club}: positional needs and the pool")[-2:] == [
            "Contract rows to remove, as no club's target:",
            "- Cal Cobb (MLBAM 600003)",
        ]


def test_a_hitter_no_longer_in_the_snapshot_is_listed_as_removed(tmp_path):
    committed = built(
        one_hitter(tmp_path / "raw-committed")
        .not_in_lahman("Rio", "Rookie", mlbam_id=800123)
        .savant_batting(800123, 2026, G=60, AB=200, H=50, BB=15),
        tmp_path / "committed",
    )
    refreshed = built(one_hitter(tmp_path / "raw-refreshed"), tmp_path / "refreshed",
                      built_at=REFRESHED_AT)

    assert section(diff_summary(committed, refreshed), "Hitters") == [
        "1 hitter, down from 2: none added and 1 removed.",
        "Removed:",
        "- Rio Rookie (MLBAM 800123)",
    ]


def test_more_than_ten_hitters_added_are_folded_away(tmp_path):
    # When Lahman's 2026 season arrives, or the season moves on, about a hundred hitters
    # can come and go at once.
    committed = built(one_hitter(tmp_path / "raw-committed"), tmp_path / "committed")
    sources = one_hitter(tmp_path / "raw-refreshed")
    for n in range(1, 12):
        (sources.not_in_lahman("Rookie", f"Number{n:02}", mlbam_id=800100 + n)
         .savant_batting(800100 + n, 2026, G=30, AB=100, H=25, BB=8))
    refreshed = built(sources, tmp_path / "refreshed", built_at=REFRESHED_AT)

    assert section(diff_summary(committed, refreshed), "Hitters") == [
        "12 hitters, up from 1: 11 added and none removed.",
        "<details><summary>Added: 11 hitters</summary>",
        *(f"- Rookie Number{n:02} (MLBAM {800100 + n})" for n in range(1, 12)),
        "</details>",
    ]


def test_the_biggest_changes_in_projected_war_come_first(tmp_path):
    sample = built(hitters(tmp_path / "raw", ["Alex Tester", "Bea Basher", "Cy Contact",
                                              "Di Defense"]), tmp_path / "data")
    committed = projecting(sample, {600001: (2.1, .320), 600002: (4.0, .350),
                                    600003: (1.0, .300), 600004: (3.0, .330)})
    refreshed = projecting(sample, {600001: (3.4, .341), 600002: (3.2, .320),
                                    600003: (1.0, .305), 600004: (3.0, .330)})

    # Bea Basher's wOBA moved more than Alex Tester's, but Alex Tester's Projected WAR
    # (approx.) moved more, so comes first. Di Defense's projection didn't move at all.
    assert section(diff_summary(committed, refreshed), "Biggest projection changes") == [
        "2027 Projected WAR (approx.), the board's default sort, for hitters in both "
        "snapshots.",
        "| Hitter | Projected WAR (approx.) | Change | wOBA |",
        "| --- | --- | --- | --- |",
        "| Alex Tester (MLBAM 600001) | 2.1 → 3.4 | +1.3 | .320 → .341 |",
        "| Bea Basher (MLBAM 600002) | 4.0 → 3.2 | −0.8 | .350 → .320 |",
        "| Cy Contact (MLBAM 600003) | 1.0 → 1.0 | 0.0 | .300 → .305 |",
    ]


def test_only_the_ten_biggest_projection_changes_are_listed(tmp_path):
    names = [f"Hitter Number{n:02}" for n in range(1, 13)]
    sample = built(hitters(tmp_path / "raw", names), tmp_path / "data")
    # Hitter n's Projected WAR (approx.) moves by n tenths of a win.
    committed = projecting(sample, {600000 + n: (2.0, .320) for n in range(1, 13)})
    refreshed = projecting(sample, {600000 + n: (round(2.0 + n / 10, 1), .320)
                                    for n in range(1, 13)})

    rows = section(diff_summary(committed, refreshed), "Biggest projection changes")

    assert rows[0] == ("2027 Projected WAR (approx.), the board's default sort, for the 10 "
                       "hitters in both snapshots whose projection moved most. 12 moved.")
    assert [row.split(" | ")[0] for row in rows[3:]] == [
        f"| Hitter Number{n:02} (MLBAM {600000 + n})" for n in range(12, 2, -1)
    ]


def test_a_refresh_that_moved_no_projection_says_so(tmp_path):
    # Lahman's corrections to a past season's games, say, change no projection.
    committed = built(one_hitter(tmp_path / "raw-committed"), tmp_path / "committed")
    refreshed = built(one_hitter(tmp_path / "raw-refreshed"), tmp_path / "refreshed",
                      built_at=REFRESHED_AT)

    summary = diff_summary(committed, refreshed)

    assert section(summary, "Hitters") == ["1 hitter, as before: none added and none removed."]
    assert section(summary, "Biggest projection changes") == [
        "No hitter's 2027 projection moved.",
    ]


def test_the_summary_counts_unmatched_players(tmp_path):
    committed = built(one_hitter(tmp_path / "raw-committed"), tmp_path / "committed")
    refreshed = built(
        one_hitter(tmp_path / "raw-refreshed")
        .savant_batting(800999, 2026, name="Ghost, Gus", G=120, AB=430, BB=35),
        tmp_path / "refreshed", built_at=REFRESHED_AT,
    )

    assert section(diff_summary(committed, refreshed), "Unmatched players") == [
        "1 unmatched player, up from none. Each is left out of the snapshot and listed in "
        "the manifest with the reason.",
    ]


def test_the_manifest_highlights_name_the_source_files_that_changed(tmp_path):
    committed = built(one_hitter(tmp_path / "raw-committed"), tmp_path / "committed")
    refreshed = built(
        # Alex Tester's 2026 line has a home run more: a later download of the season.
        one_hitter(tmp_path / "raw-refreshed")
        .savant_batting("tester01", 2026, G=146, AB=524, H=136, HR=19, BB=58),
        tmp_path / "refreshed", built_at=REFRESHED_AT,
    )

    highlights = section(diff_summary(committed, refreshed), "Manifest highlights")

    assert highlights[:2] == [
        "Built 2026-12-11 09:15 UTC from pipeline commit 0123456, against the committed "
        "snapshot built 2026-12-09 17:30 UTC.",
        "Source files changed: `savant/batting-2026.csv`.",
    ]


def test_the_manifest_highlights_say_when_no_source_file_changed(tmp_path):
    # As when a pipeline change, not the sources, moves the snapshot.
    committed = built(one_hitter(tmp_path / "raw-committed"), tmp_path / "committed")
    refreshed = built(one_hitter(tmp_path / "raw-refreshed"), tmp_path / "refreshed",
                      built_at=REFRESHED_AT)

    highlights = section(diff_summary(committed, refreshed), "Manifest highlights")

    assert highlights[1] == "No source file changed."


def test_the_manifest_highlights_name_source_files_new_to_the_build_or_no_longer_read(tmp_path):
    # When Lahman publishes 2026 (#34), the build reads Lahman's lines for it and stops
    # reading Savant's.
    sample = built(one_hitter(tmp_path / "raw"), tmp_path / "data")
    committed = reading(sample, {"lahman/Batting.csv": "1" * 64,
                                 "savant/batting-2026.csv": "2" * 64,
                                 "savant/batting-2025.csv": "3" * 64})
    refreshed = reading(sample, {"lahman/Batting.csv": "4" * 64,
                                 "lahman/Fielding.csv": "5" * 64,
                                 "savant/batting-2025.csv": "3" * 64})

    highlights = section(diff_summary(committed, refreshed), "Manifest highlights")

    assert highlights[1] == ("Source files changed: `lahman/Batting.csv`. New: "
                             "`lahman/Fielding.csv`. No longer read: `savant/batting-2026.csv`.")


def test_the_manifest_highlights_compare_the_schema_version_and_the_overlap_check(tmp_path):
    committed = built(one_hitter(tmp_path / "raw-committed"), tmp_path / "committed")
    refreshed = built(
        # Savant gives Alex Tester a 2025 home run more than Lahman: a scoring change.
        one_hitter(tmp_path / "raw-refreshed")
        .savant_batting("tester01", 2025, G=150, AB=540, H=140, HR=21, BB=61),
        tmp_path / "refreshed", built_at=REFRESHED_AT,
    )

    highlights = section(diff_summary(committed, refreshed), "Manifest highlights")

    # Each season compares the rest of the league, and 2025 Alex Tester too.
    assert highlights[2:] == [
        "| | Committed | Refreshed |",
        "| --- | --- | --- |",
        "| Schema version | 16 | 16 |",
        "| Overlap check, 2024: players compared | 1 | 1 |",
        "| Overlap check, 2024: differences within the tolerance of 1 | 0 | 0 |",
        "| Overlap check, 2025: players compared | 2 | 2 |",
        "| Overlap check, 2025: differences within the tolerance of 1 | 0 | 1 |",
    ]


def test_the_summary_lists_the_upside_flags_gained_and_lost(tmp_path):
    def regulars(root: Path) -> SourceFiles:
        return hitters(root, ["Ann Abel", "Ben Baker"])

    committed = built(regulars(tmp_path / "raw-committed")
                      .statcast("abel01", 2026, woba=0.300, xwoba=0.340),
                      tmp_path / "committed")
    refreshed = built(regulars(tmp_path / "raw-refreshed")
                      .statcast("baker01", 2026, hard_hit_percent=50, groundballs_percent=50),
                      tmp_path / "refreshed", built_at=REFRESHED_AT)

    assert section(diff_summary(committed, refreshed), "Upside flags") == [
        "1 flagged hitter, as before: 1 gained and 1 lost.",
        "Gained:",
        "- Ben Baker (MLBAM 600002): hard contact on the ground",
        "Lost:",
        "- Ann Abel (MLBAM 600001): xwOBA ahead of wOBA",
    ]


def test_the_summary_compares_the_backtest(tmp_path):
    sample = built(one_hitter(tmp_path / "raw"), tmp_path / "data")
    committed = scoring(sample, hitters_scored=292, marcel=.0296, marcel_as_published=.0296,
                        last_season_repeated=.0477, three_season_average=.0424)
    refreshed = scoring(sample, hitters_scored=295, marcel=.0301, marcel_as_published=.0302,
                        last_season_repeated=.0477, three_season_average=.0431)

    assert section(diff_summary(committed, refreshed), "Backtest") == [
        "2026 projected from 2023–25 and scored against what happened. CI fails a snapshot "
        "unless Marcel's error is lower than both baselines'.",
        "| | Committed | Refreshed |",
        "| --- | --- | --- |",
        "| Hitters scored | 292 | 295 |",
        "| Error: Marcel | .0296 | .0301 |",
        "| Error: Marcel as published | .0296 | .0302 |",
        "| Error: 2025 repeated | .0477 | .0477 |",
        "| Error: the 2023–25 average | .0424 | .0431 |",
    ]


def test_a_refresh_opens_a_data_pr_with_the_diff_summary(tmp_path):
    data_dir = tmp_path / "data"
    built(one_hitter(tmp_path / "raw-committed"), data_dir)
    sources = (one_hitter(tmp_path / "raw")
               .not_in_lahman("Rio", "Rookie", mlbam_id=800123)
               .savant_batting(800123, 2026, G=60, AB=200, H=50, BB=15)).write()
    repo = FakeRepo()

    url = refresh(sources, data_dir, repo, clubs=[],
                  built_at=REFRESHED_AT, pipeline_sha=PIPELINE_SHA)

    assert url == "https://github.com/owner/repo/pull/50"
    [pull_request] = repo.pull_requests
    assert (pull_request.branch, pull_request.title, pull_request.draft) == (
        REFRESH_BRANCH, "data: refresh the snapshot, built 2026-12-11", False,
    )
    assert (repo.pushed, repo.ci_runs, repo.deleted, repo.on_main) == (
        [REFRESH_BRANCH], [REFRESH_BRANCH], [], True)
    body = pull_request.body.splitlines()
    assert body[0] == ("Refreshed with `uv run refresh-snapshot`. CI passed on this commit "
                       "before the PR opened: https://github.com/owner/repo/actions/runs/1")
    # The diff summary, against the committed snapshot, and the manifest highlights.
    assert "2 hitters, up from 1: 1 added and none removed." in body
    assert ("Built 2026-12-11 09:15 UTC from pipeline commit 0123456, against the committed "
            "snapshot built 2026-12-09 17:30 UTC.") in body


def test_a_refresh_commits_every_clubs_pool_and_summarizes_each(tmp_path):
    data_dir = tmp_path / "data"
    built(two_clubs(tmp_path / "raw-committed"), data_dir, clubs=CLUBS)
    sources = with_ben_slugging(two_clubs(tmp_path / "raw")).write()
    repo = FakeRepo()

    refresh(sources, data_dir, repo, clubs=CLUBS, built_at=REFRESHED_AT,
            pipeline_sha=PIPELINE_SHA)

    assert repo.committed == [*(data_dir / name for name in WRITTEN_FILES),
                              data_dir / "clubs" / "RIV" / "pool.json",
                              data_dir / "clubs" / "BAY" / "pool.json"]
    [pull_request] = repo.pull_requests
    assert section(pull_request.body, "Riverton Otters: positional needs and the pool")[-5:] == [
        "1 target, up from none: 1 added and none removed.",
        "Added:",
        "- Ben Baker (MLBAM 600002)",
        "Contract rows to add:",
        "- Ben Baker (MLBAM 600002)",
    ]
    assert section(pull_request.body, "Bayport Gulls: positional needs and the pool")[-2:] == [
        "0 targets, as before: none added and none removed.",
        "No contract rows to add or remove.",
    ]


def test_a_row_for_a_hitter_who_signed_overseas_agrees_with_the_pools(tmp_path):
    # They're no club's target, and their row is what says so, so the PR isn't a draft.
    data_dir = tmp_path / "data"
    built(one_hitter(tmp_path / "raw-committed"), data_dir)
    [alex] = [hitter for hitter in json.loads((data_dir / "snapshot.json").read_text())["hitters"]
              if hitter["name"] == "Alex Tester"]
    (data_dir / "contracts.json").write_text(json.dumps([
        {"mlbam_id": alex["mlbam_id"], "name": alex["name"], "team": None,
         "contract": {"kind": "signed overseas",
                      "sources": [{"title": "Tester signs in Korea",
                                   "publisher": "The Daily Example",
                                   "url": "https://news.example.com/tester-signs-in-korea",
                                   "published": "2026-12-08"}]}}]))
    sources = (one_hitter(tmp_path / "raw")
               .savant_batting("tester01", 2026, G=146, AB=524, H=136, HR=19, BB=58)).write()
    repo = FakeRepo()

    refresh(sources, data_dir, repo, clubs=[], built_at=REFRESHED_AT, pipeline_sha=PIPELINE_SHA)

    [pull_request] = repo.pull_requests
    assert not pull_request.draft


def test_a_hitter_who_signed_overseas_and_left_the_snapshot_opens_a_draft_pr(tmp_path):
    # The contract check fails on a row for a hitter the snapshot doesn't have, so CI would too.
    data_dir = tmp_path / "data"
    cal = _team_control_row(600005, "Cal Cobb", "TEX")
    cal |= {"team": None, "contract": {"kind": "signed overseas",
                                       "sources": cal["contract"]["sources"]}}
    built(_shared_targets_sources(tmp_path / "raw-committed", include_cal=True), data_dir,
          clubs=CLUBS, rows_json=json.dumps([_team_control_row(600003, "Dee Dunn", "SEA"),
                                             _team_control_row(600004, "Eva East", "SEA"), cal]))
    repo = FakeRepo()

    refresh(_shared_targets_sources(tmp_path / "raw-refreshed", include_cal=False).write(),
            data_dir, repo, clubs=CLUBS, built_at=REFRESHED_AT, pipeline_sha=PIPELINE_SHA)

    [pull_request] = repo.pull_requests
    assert (pull_request.draft, repo.ci_runs) == (True, [])
    # No club's section lists his row, as he was no club's target, but the summary names him.
    assert "Cal Cobb" in pull_request.body


def test_a_refresh_whose_pools_and_rows_disagree_opens_a_draft_pr_without_running_ci(tmp_path):
    # Ben Baker becomes the first fake club's target, with no row yet. CI fails until the rows
    # agree with the pools, and they're drafted on the refresh's own branch (ADR-0009).
    data_dir = tmp_path / "data"
    built(two_clubs(tmp_path / "raw-committed"), data_dir, clubs=CLUBS)
    sources = with_ben_slugging(two_clubs(tmp_path / "raw")).write()
    repo = FakeRepo()

    url = refresh(sources, data_dir, repo, clubs=CLUBS, built_at=REFRESHED_AT,
                  pipeline_sha=PIPELINE_SHA)

    assert url == "https://github.com/owner/repo/pull/50"
    [pull_request] = repo.pull_requests
    assert (pull_request.branch, pull_request.draft) == (REFRESH_BRANCH, True)
    assert (repo.pushed, repo.ci_runs, repo.deleted, repo.on_main) == (
        [REFRESH_BRANCH], [], [], True)
    assert pull_request.body.splitlines()[0] == (
        "Refreshed with `uv run refresh-snapshot`. It's a draft because the clubs' pools and the "
        "contract rows disagree, so CI fails until they agree. Add and remove the rows each "
        "club's section lists on this branch, then rebuild with `uv run build-snapshot`.")


def _team_control_row(mlbam_id: int, name: str, team: str) -> dict:
    """A well-formed contract row for a hitter under team control with `team`."""
    citation = {"title": f"{name} with {team}", "publisher": "The Daily Example",
                "url": f"https://news.example.com/{mlbam_id}", "published": "2026-12-01"}
    return {"mlbam_id": mlbam_id, "name": name,
            "team": {"abbreviation": team, "sources": [citation]},
            "contract": {"kind": "team control", "last_season": 2029, "sources": [citation]}}


def _trade_report_row(mlbam_id: int, name: str) -> dict:
    """A well-formed trade-report row for a target under contract."""
    return {
        "mlbam_id": mlbam_id,
        "name": name,
        "summary": f"{name}'s club has reportedly listened on trade offers.",
        "sources": [{"title": f"{name} trade talks", "publisher": "The Daily Example",
                     "url": f"https://news.example.com/{mlbam_id}-talks",
                     "published": "2026-11-18"}],
    }


def _shared_targets_sources(root: Path, *, include_cal: bool) -> SourceFiles:
    """Ann Abel (RIV) and Ben Baker (BAY) with ordinary lines, plus slugging DHs Dee Dunn (SEA),
    Eva East (SEA) and, when `include_cal`, Cal Cobb (TEX). Both clubs need DH and target every
    slugger; dropping Cal Cobb keeps Dee Dunn and Eva East as targets of both clubs."""
    names = ["Ann Abel", "Ben Baker", "Dee Dunn", "Eva East"]
    if include_cal:
        names.append("Cal Cobb")
    sources = (hitters(root, names)
               .played_for("abel01", 2026, FAKE_CLUB.abbreviation)
               .played_for("baker01", 2026, SECOND_CLUB.abbreviation)
               .played_for("dunn01", 2026, "SEA")
               .played_for("east01", 2026, "SEA")
               .savant_batting("dunn01", 2026, G=155, AB=560, H=200, HR=50, BB=100)
               .savant_batting("east01", 2026, G=155, AB=560, H=200, HR=50, BB=100))
    if include_cal:
        sources = (sources.played_for("cobb01", 2026, "TEX")
                   .savant_batting("cobb01", 2026, G=155, AB=560, H=200, HR=50, BB=100))
    return sources


def test_a_refresh_whose_snapshot_drops_a_hitter_with_a_row_opens_a_draft_pr_listing_it_to_remove(
        tmp_path):
    # Cal Cobb (600005) has a contract row (and a trade report) as a shared target of both clubs,
    # then drops out of the refreshed snapshot while Dee Dunn and Eva East stay targets with
    # matching rows. The refresh opens a draft PR without running CI, listing Cal Cobb to remove
    # for both clubs; build-snapshot (without rows_may_disagree) still stops on his row.
    data_dir = tmp_path / "data"
    rows_json = json.dumps([
        _team_control_row(600003, "Dee Dunn", "SEA"),
        _team_control_row(600004, "Eva East", "SEA"),
        _team_control_row(600005, "Cal Cobb", "TEX"),
    ])
    trade_reports_json = json.dumps([_trade_report_row(600005, "Cal Cobb")])
    built(_shared_targets_sources(tmp_path / "raw-committed", include_cal=True), data_dir,
          clubs=CLUBS, rows_json=rows_json, trade_reports_json=trade_reports_json)
    refreshed_sources = _shared_targets_sources(tmp_path / "raw-refreshed",
                                                include_cal=False).write()
    repo = FakeRepo()

    url = refresh(refreshed_sources, data_dir, repo, clubs=CLUBS, built_at=REFRESHED_AT,
                  pipeline_sha=PIPELINE_SHA)

    assert url == "https://github.com/owner/repo/pull/50"
    [pull_request] = repo.pull_requests
    assert (pull_request.branch, pull_request.draft) == (REFRESH_BRANCH, True)
    assert (repo.pushed, repo.ci_runs, repo.deleted, repo.on_main) == (
        [REFRESH_BRANCH], [], [], True)
    for club in ("Riverton Otters", "Bayport Gulls"):
        assert section(pull_request.body, f"{club}: positional needs and the pool")[-2:] == [
            "Contract rows to remove, as no club's target:",
            "- Cal Cobb (MLBAM 600005)",
        ]

    # build-snapshot and CI still fail on the dropped hitter's contract row.
    with pytest.raises(ValueError, match=r"Row 3, Cal Cobb \(600005\): no hitter in the snapshot "
                                         r"has this MLBAM ID\."):
        build(refreshed_sources, tmp_path / "strict", clubs=CLUBS, rows_json=rows_json,
              trade_reports_json=trade_reports_json, built_at=REFRESHED_AT,
              pipeline_sha=PIPELINE_SHA)


def test_a_refresh_that_fails_ci_opens_no_pr_and_deletes_its_branch(tmp_path):
    data_dir = tmp_path / "data"
    built(two_clubs(tmp_path / "raw-committed"), data_dir, clubs=CLUBS)
    committed = committed_files(data_dir)
    sources = with_a_rookie(two_clubs(tmp_path / "raw")).write()
    repo = FakeRepo(ci_passes=False)

    with pytest.raises(RefreshStopped, match=r"CI failed on data/refresh-2026-12-11-091500, so "
                                             r"no PR was opened: https://github\.com/owner/"
                                             r"repo/actions/runs/1"):
        refresh(sources, data_dir, repo, clubs=CLUBS,
                built_at=REFRESHED_AT, pipeline_sha=PIPELINE_SHA)

    assert repo.pull_requests == []
    assert (repo.deleted, repo.on_main) == ([REFRESH_BRANCH], True)
    assert committed_files(data_dir) == committed


def _overlap_mismatch(sources: SourceFiles) -> Path:
    # Savant gives Alex Tester two 2025 home runs more than Lahman, beyond the tolerance.
    return sources.savant_batting("tester01", 2025, G=150, AB=540, H=140, HR=22,
                                  BB=61).write()


def _savant_file_missing(sources: SourceFiles) -> Path:
    raw = sources.write()
    (raw / "savant" / "fielding-run-value-2026.csv").unlink()
    return raw


@pytest.mark.parametrize("break_sources, stopped_by", [
    (_overlap_mismatch, r"2025 Alex Tester \(MLBAM 600001\): HR is 20 in Lahman, 22 in Savant"),
    (_savant_file_missing, r"savant/fielding-run-value-2026\.csv is missing"),
])
def test_a_build_that_stops_stops_the_refresh_before_anything_is_pushed(
        tmp_path, break_sources, stopped_by):
    data_dir = tmp_path / "data"
    built(one_hitter(tmp_path / "raw-committed"), data_dir)
    committed = committed_files(data_dir)
    repo = FakeRepo()

    with pytest.raises(RefreshStopped, match=rf"The build stopped(.|\n)*{stopped_by}"):
        refresh(break_sources(one_hitter(tmp_path / "raw")), data_dir, repo,
                clubs=[], built_at=REFRESHED_AT, pipeline_sha=PIPELINE_SHA)

    assert (repo.pushed, repo.pull_requests) == ([], [])
    assert committed_files(data_dir) == committed


def test_a_refresh_that_changes_nothing_but_the_build_stops_and_keeps_the_committed_files(
        tmp_path):
    data_dir = tmp_path / "data"
    built(one_hitter(tmp_path / "raw-committed"), data_dir)
    committed = committed_files(data_dir)
    repo = FakeRepo()

    with pytest.raises(RefreshStopped, match=r"The refreshed snapshot and manifest are the "
                                             r"same as the committed ones, so there's nothing "
                                             r"to refresh\."):
        refresh(one_hitter(tmp_path / "raw").write(), data_dir, repo,
                clubs=[], built_at=REFRESHED_AT, pipeline_sha="f" * 40)

    assert (repo.pushed, repo.pull_requests) == ([], [])
    assert committed_files(data_dir) == committed


@pytest.mark.parametrize("failing_step, failure", [
    ("push_branch", RefreshStopped("`git push --quiet --set-upstream` failed:\nno network")),
    ("run_ci", RefreshStopped("`gh workflow run` failed:\nHTTP 422")),
    # Ctrl-C while CI runs.
    ("run_ci", KeyboardInterrupt()),
    ("open_pull_request", RefreshStopped("`gh pr create` failed:\nHTTP 502")),
])
def test_anything_going_wrong_after_the_build_leaves_no_branch_and_the_committed_files(
        tmp_path, failing_step, failure):
    # Otherwise the next refresh finds itself on the data/ branch and won't start.
    data_dir = tmp_path / "data"
    built(two_clubs(tmp_path / "raw-committed"), data_dir, clubs=CLUBS)
    committed = committed_files(data_dir)
    sources = with_a_rookie(two_clubs(tmp_path / "raw")).write()
    repo = FakeRepo(failing={failing_step: failure})

    with pytest.raises(type(failure)):
        refresh(sources, data_dir, repo, clubs=CLUBS,
                built_at=REFRESHED_AT, pipeline_sha=PIPELINE_SHA)

    assert repo.pull_requests == []
    assert (repo.deleted, repo.on_main) == ([REFRESH_BRANCH], True)
    assert committed_files(data_dir) == committed


def test_a_refresh_that_changes_only_the_manifest_still_opens_a_pr(tmp_path):
    # Lahman's release adds someone from 1955: the snapshot is the same, but the committed
    # manifest would no longer trace it to the files it's built from.
    data_dir = tmp_path / "data"
    built(one_hitter(tmp_path / "raw-committed"), data_dir)
    sources = (one_hitter(tmp_path / "raw")
               .person("oldtimer01", "Ollie", "Oldtimer", registered=False)
               .batting("oldtimer01", 1955, G=120, AB=400, H=110)).write()
    repo = FakeRepo()

    refresh(sources, data_dir, repo, clubs=[],
            built_at=REFRESHED_AT, pipeline_sha=PIPELINE_SHA)

    [pull_request] = repo.pull_requests
    body = pull_request.body.splitlines()
    assert "No hitter's 2027 projection moved." in body
    assert "Source files changed: `lahman/Batting.csv`, `lahman/People.csv`." in body
