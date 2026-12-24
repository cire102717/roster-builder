"""Seam 1: offline ~15-hitter Brief eval harness (`brief_eval.py`) and `eval-briefs` CLI."""

import json
from pathlib import Path
import subprocess
import sys

from jsonschema import Draft202012Validator

from roster_pipeline.brief_client import RecordedModelClient
from roster_pipeline.brief_eval import format_eval_report, run_eval, select_eval_targets
from roster_pipeline.brief_models import BlockedBrief, Briefs, PublishedBrief, briefs_schema
from roster_pipeline.clubs import read_clubs, read_pool
from roster_pipeline.models import Snapshot

DATA = Path(__file__).resolve().parents[2] / "data"


def test_select_eval_targets_picks_15_distinct_targets_with_reasons_for_each_club():
    snapshot = Snapshot.model_validate_json((DATA / "snapshot.json").read_text())
    clubs = read_clubs(DATA / "clubs")
    assert clubs

    for club in clubs:
        pool = read_pool(DATA, club.abbreviation)
        targets = select_eval_targets(snapshot, club, pool)
        assert len(targets) == 15
        ids = [t.mlbam_id for t in targets]
        assert len(set(ids)) == 15
        assert set(ids) <= set(pool.targets)
        assert all(t.reason.strip() for t in targets)


def test_run_eval_on_recorded_wsh_fixture_reports_passed_retried_and_blocked():
    snapshot = Snapshot.model_validate_json((DATA / "snapshot.json").read_text())
    clubs = read_clubs(DATA / "clubs")
    wsh = next(c for c in clubs if c.abbreviation == "WSH")
    other_names = [c.name for c in clubs if c.abbreviation != "WSH"]
    pool = read_pool(DATA, "WSH")
    client = RecordedModelClient.from_file(DATA / "fixtures" / "eval-recorded-wsh.json")

    report = run_eval(snapshot, wsh, pool, client, other_club_names=other_names)

    assert len(report.outcomes) == 15
    assert report.stats.passed_first_try == 13
    assert report.stats.retried == 1
    assert report.stats.published == 14
    assert report.stats.blocked == 1
    assert report.stats.input_tokens > 0
    assert report.stats.output_tokens > 0

    blocked = [o.brief for o in report.outcomes if isinstance(o.brief, BlockedBrief)]
    assert len(blocked) == 1
    assert blocked[0].failure_reasons == ["ungrounded_number"]

    retried = [
        o.brief
        for o in report.outcomes
        if isinstance(o.brief, PublishedBrief) and o.brief.attempts == 2
    ]
    assert len(retried) == 1

    # Wrapping the report in a Briefs file validates cleanly against data/briefs.schema.json.
    briefs_file = report.to_briefs_file(snapshot_built_at=snapshot.built_at)
    parsed = json.loads(briefs_file.model_dump_json())
    errors = [e.message for e in Draft202012Validator(briefs_schema()).iter_errors(parsed)]
    assert errors == []

    text = format_eval_report(report)
    assert "13 passed, 1 retried, 1 blocked" in text
    assert "BLOCKED [ungrounded_number]" in text
    assert "RETRIED" in text


def test_recorded_wsh_fixture_lists_exact_selected_targets_and_reasons():
    snapshot = Snapshot.model_validate_json((DATA / "snapshot.json").read_text())
    wsh = next(c for c in read_clubs(DATA / "clubs") if c.abbreviation == "WSH")
    pool = read_pool(DATA, "WSH")
    selected = select_eval_targets(snapshot, wsh, pool)
    recorded = json.loads((DATA / "fixtures" / "eval-recorded-wsh.json").read_text())

    assert recorded["targets"] == [
        {"mlbam_id": t.mlbam_id, "name": t.name, "position": t.position, "reason": t.reason}
        for t in selected
    ]


def test_eval_briefs_cli_runs_offline_and_lists_hitters_with_reasons():
    listed = subprocess.run(
        [sys.executable, "-c",
         "import sys; sys.argv=['eval-briefs', '--club', 'WSH', '--list']; "
         "from roster_pipeline.cli import eval_briefs; eval_briefs()"],
        check=True,
        capture_output=True,
        text=True,
    )
    assert "Eval hitters for WSH (15 targets):" in listed.stdout
    assert "Ketel Marte" in listed.stdout
    assert "Brandon Lowe" in listed.stdout

    executed = subprocess.run(
        [sys.executable, "-c",
         "import sys; sys.argv=['eval-briefs', '--club', 'WSH']; "
         "from roster_pipeline.cli import eval_briefs; eval_briefs()"],
        check=True,
        capture_output=True,
        text=True,
    )
    assert "Summary: 13 passed, 1 retried, 1 blocked (14/15 published" in executed.stdout
