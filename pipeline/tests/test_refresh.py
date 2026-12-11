"""Seam 1, the refresh: the committed snapshot and sample source files in; the diff summary
and the `data:` PR out, or a refresh that stops before opening one."""

import copy
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

import pytest
from roster_pipeline import build
from roster_pipeline.refresh import DATA_FILES, CiRun, RefreshStopped, refresh
from roster_pipeline.summary import BuiltSnapshot, diff_summary

from source_files import SourceFiles

# The clock and the pipeline's git commit are system edges, so tests fix them.
COMMITTED_AT = datetime(2026, 12, 9, 17, 30, 5, tzinfo=UTC)
REFRESHED_AT = datetime(2026, 12, 11, 9, 15, 0, tzinfo=UTC)
PIPELINE_SHA = "0123456789abcdef0123456789abcdef01234567"


def built(sources: SourceFiles, data_dir: Path, *,
          built_at: datetime = COMMITTED_AT) -> BuiltSnapshot:
    build(sources.write(), data_dir, built_at=built_at, pipeline_sha=PIPELINE_SHA)
    return BuiltSnapshot.read(data_dir)


def one_hitter(root: Path) -> SourceFiles:
    """One hitter with a 2025 Lahman line and a 2026 Savant line."""
    return (
        SourceFiles(root)
        .person("tester01", "Alex", "Tester")
        .batting("tester01", 2025, G=150, AB=540, H=140, HR=20, BB=61)
        .appearance("tester01", 2025, G_all=150)
        .savant_batting("tester01", 2026, G=145, AB=520, H=135, HR=18, BB=58)
    )


def hitters(root: Path, names: list[str]) -> SourceFiles:
    """A hitter for each name, with the same 2025 and 2026 lines. Their MLBAM IDs are
    600001, 600002 and so on, in order."""
    sources = SourceFiles(root)
    for n, name in enumerate(names, start=1):
        first, last = name.split(" ")
        player_id = f"hitter{n:02}"
        (sources.person(player_id, first, last)
         .batting(player_id, 2025, G=150, AB=540, H=140, HR=20, BB=61)
         .appearance(player_id, 2025, G_all=150)
         .savant_batting(player_id, 2026, G=145, AB=520, H=135, HR=18, BB=58))
    return sources


def projecting(built_snapshot: BuiltSnapshot,
               first_season: dict[int, tuple[float, float]]) -> BuiltSnapshot:
    """The snapshot with each listed hitter's first projected season set to the
    Projected WAR (approx.) and wOBA given for them, by MLBAM ID."""
    snapshot = copy.deepcopy(built_snapshot.snapshot)
    for hitter in snapshot["hitters"]:
        if hitter["mlbam_id"] in first_season:
            season = hitter["projection"]["seasons"][0]
            season["war"], season["woba"] = first_season[hitter["mlbam_id"]]
    return BuiltSnapshot(snapshot=snapshot, manifest=built_snapshot.manifest)


def scoring(built_snapshot: BuiltSnapshot, **backtest) -> BuiltSnapshot:
    """The snapshot with its backtest's results set to those given."""
    snapshot = copy.deepcopy(built_snapshot.snapshot)
    snapshot["backtest"].update(backtest)
    return BuiltSnapshot(snapshot=snapshot, manifest=built_snapshot.manifest)


@dataclass
class PullRequest:
    branch: str
    title: str
    body: str


class FakeRepo:
    """git and GitHub, the refresh's system edges: records what was pushed and opened."""

    def __init__(self, *, ci_passes: bool = True):
        self.ci_passes = ci_passes
        self.pushed: list[str] = []
        self.dropped: list[str] = []
        self.pull_requests: list[PullRequest] = []

    def check_ready(self) -> None:
        pass

    def push_branch(self, branch: str, paths: list[Path], message: str) -> None:
        self.pushed.append(branch)

    def run_ci(self, branch: str) -> CiRun:
        return CiRun(passed=self.ci_passes,
                     url="https://github.com/owner/repo/actions/runs/1")

    def drop_branch(self, branch: str) -> None:
        self.dropped.append(branch)

    def open_pull_request(self, branch: str, title: str, body: str) -> str:
        self.pull_requests.append(PullRequest(branch, title, body))
        return "https://github.com/owner/repo/pull/50"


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
    refreshed = projecting(sample, {600001: (3.4, .341), 600002: (3.2, .344),
                                    600003: (1.0, .305), 600004: (3.0, .330)})

    # Di Defense's projection didn't move, so she isn't listed.
    assert section(diff_summary(committed, refreshed), "Biggest projection changes") == [
        "2027 Projected WAR (approx.), the board's default sort, for hitters in both "
        "snapshots.",
        "| Hitter | Projected WAR (approx.) | Change | wOBA |",
        "| --- | --- | --- | --- |",
        "| Alex Tester (MLBAM 600001) | 2.1 → 3.4 | +1.3 | .320 → .341 |",
        "| Bea Basher (MLBAM 600002) | 4.0 → 3.2 | −0.8 | .350 → .344 |",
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
    committed = BuiltSnapshot(sample.snapshot, {**sample.manifest, "source_sha256": {
        "lahman/Batting.csv": "1" * 64, "savant/batting-2026.csv": "2" * 64,
        "savant/batting-2025.csv": "3" * 64,
    }})
    refreshed = BuiltSnapshot(sample.snapshot, {**sample.manifest, "source_sha256": {
        "lahman/Batting.csv": "4" * 64, "lahman/Fielding.csv": "5" * 64,
        "savant/batting-2025.csv": "3" * 64,
    }})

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
        "| Schema version | 9 | 9 |",
        "| Overlap check, 2024: players compared | 1 | 1 |",
        "| Overlap check, 2024: differences within the tolerance of 1 | 0 | 0 |",
        "| Overlap check, 2025: players compared | 2 | 2 |",
        "| Overlap check, 2025: differences within the tolerance of 1 | 0 | 1 |",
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

    url = refresh(sources, data_dir, repo, built_at=REFRESHED_AT, pipeline_sha=PIPELINE_SHA)

    assert url == "https://github.com/owner/repo/pull/50"
    [pull_request] = repo.pull_requests
    assert (pull_request.branch, pull_request.title) == (
        "data/refresh-2026-12-11-0915", "data: refresh the snapshot, built 2026-12-11",
    )
    assert repo.pushed == [pull_request.branch]
    body = pull_request.body.splitlines()
    assert body[0] == ("Refreshed with `uv run refresh-snapshot`. CI passed on this commit "
                       "before the PR opened: https://github.com/owner/repo/actions/runs/1")
    # The diff summary, against the committed snapshot, and the manifest highlights.
    assert "2 hitters, up from 1: 1 added and none removed." in body
    assert ("Built 2026-12-11 09:15 UTC from pipeline commit 0123456, against the committed "
            "snapshot built 2026-12-09 17:30 UTC.") in body


def test_a_refresh_that_fails_ci_opens_no_pr_and_deletes_its_branch(tmp_path):
    data_dir = tmp_path / "data"
    built(one_hitter(tmp_path / "raw-committed"), data_dir)
    sources = (one_hitter(tmp_path / "raw")
               .savant_batting("tester01", 2026, G=146, AB=524, H=136, HR=19, BB=58)).write()
    repo = FakeRepo(ci_passes=False)

    with pytest.raises(RefreshStopped, match=r"CI failed on data/refresh-2026-12-11-0915, so "
                                             r"no PR was opened: https://github\.com/owner/"
                                             r"repo/actions/runs/1"):
        refresh(sources, data_dir, repo, built_at=REFRESHED_AT, pipeline_sha=PIPELINE_SHA)

    assert repo.pull_requests == []
    assert repo.dropped == ["data/refresh-2026-12-11-0915"]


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
    committed = {name: (data_dir / name).read_text() for name in DATA_FILES}
    repo = FakeRepo()

    with pytest.raises(RefreshStopped, match=rf"The build stopped(.|\n)*{stopped_by}"):
        refresh(break_sources(one_hitter(tmp_path / "raw")), data_dir, repo,
                built_at=REFRESHED_AT, pipeline_sha=PIPELINE_SHA)

    assert (repo.pushed, repo.pull_requests) == ([], [])
    assert {name: (data_dir / name).read_text() for name in DATA_FILES} == committed


def test_a_refresh_that_changes_nothing_but_the_build_time_stops_and_keeps_the_committed_files(
        tmp_path):
    data_dir = tmp_path / "data"
    built(one_hitter(tmp_path / "raw-committed"), data_dir)
    committed = {name: (data_dir / name).read_text() for name in DATA_FILES}
    repo = FakeRepo()

    with pytest.raises(RefreshStopped, match=r"The refreshed snapshot is the same as the "
                                             r"committed one, so there's nothing to refresh\."):
        refresh(one_hitter(tmp_path / "raw").write(), data_dir, repo,
                built_at=REFRESHED_AT, pipeline_sha="f" * 40)

    assert (repo.pushed, repo.pull_requests) == ([], [])
    assert {name: (data_dir / name).read_text() for name in DATA_FILES} == committed
