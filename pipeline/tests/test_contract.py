"""Seam 2: the committed snapshot, its schema and its provenance manifest, each committed club's
profile and pool and their schemas, and the committed contract rows and theirs."""

import json
import re
from datetime import UTC, datetime
from pathlib import Path

from jsonschema import Draft202012Validator
from roster_pipeline import Manifest, Snapshot, build, snapshot_schema
from roster_pipeline.backtest import gate
from roster_pipeline.brief_models import BlockedBrief, Briefs, PublishedBrief, briefs_schema
from roster_pipeline.plan_models import BlockedPlan, ClubPlans, PublishedPlan, plans_schema
from roster_pipeline.plan_workflow import eval_plans
from roster_pipeline.citation_check import BriefDraft, DraftClaim, DraftFocusArea, check_citations
from roster_pipeline.clubs import POOL_FILE, PROFILE_FILE, plans_file, read_clubs, read_pool
from roster_pipeline.contracts import contract_row_problems, snapshot_contract
from roster_pipeline.facts import build_fact_sheet
from roster_pipeline.models import (Backtest, BacktestLeftOut, ContractRow, ContractRows, Pool,
                                    TeamControlEstimate, TradeReportRow, TradeReportRows,
                                    club_profile_schema, contract_rows_schema, pool_schema,
                                    trade_report_rows_schema)
from roster_pipeline.pool import club_pool
from roster_pipeline.trade_reports import (TRADE_REPORTS_FILE, snapshot_trade_report,
                                           trade_report_problems)

from source_files import SourceFiles

DATA = Path(__file__).resolve().parents[2] / "data"
CLUBS = DATA / "clubs"


def committed_rows() -> list[ContractRow]:
    """The committed contract rows."""
    return ContractRows.model_validate_json((DATA / "contracts.json").read_text()).root


def committed_trade_reports() -> list[TradeReportRow]:
    """The committed trade-report rows."""
    return TradeReportRows.model_validate_json((DATA / TRADE_REPORTS_FILE).read_text()).root


def committed_pools() -> dict[str, Pool]:
    """Each committed club's pool, by its abbreviation."""
    return {club.abbreviation: read_pool(DATA, club.abbreviation) for club in read_clubs(CLUBS)}


def test_the_committed_snapshot_validates_against_the_committed_schema():
    snapshot = json.loads((DATA / "snapshot.json").read_text())
    schema = json.loads((DATA / "snapshot.schema.json").read_text())

    errors = [e.message for e in Draft202012Validator(schema).iter_errors(snapshot)]

    assert errors == []


def test_the_committed_schema_matches_what_the_models_generate():
    committed = json.loads((DATA / "snapshot.schema.json").read_text())

    assert committed == snapshot_schema()


def test_each_committed_club_profile_validates_against_the_committed_club_schema():
    schema = json.loads((DATA / "club.schema.json").read_text())
    profiles = {folder.name: json.loads((folder / PROFILE_FILE).read_text())
                for folder in sorted(CLUBS.iterdir()) if folder.is_dir()}

    errors = [f"{folder}: {e.message}" for folder, profile in profiles.items()
              for e in Draft202012Validator(schema).iter_errors(profile)]

    assert profiles
    assert errors == []


def test_each_committed_clubs_abbreviation_is_its_folders_name_and_a_team_in_the_committed_snapshot():
    # A typo would otherwise give the club a best of 0.0 at every position, as if it had no
    # hitters. read_clubs fails on a profile whose abbreviation isn't its folder's name.
    snapshot = Snapshot.model_validate_json((DATA / "snapshot.json").read_text())
    teams = {hitter.team for hitter in snapshot.hitters}

    clubs = read_clubs(CLUBS)

    assert clubs
    assert [club.abbreviation for club in clubs if club.abbreviation not in teams] == []


def test_the_committed_club_schema_matches_what_the_models_generate():
    committed = json.loads((DATA / "club.schema.json").read_text())

    assert committed == club_profile_schema()


def test_each_committed_clubs_pool_validates_against_the_committed_pool_schema():
    schema = json.loads((DATA / "pool.schema.json").read_text())
    pools = {folder.name: json.loads((folder / POOL_FILE).read_text())
             for folder in sorted(CLUBS.iterdir()) if folder.is_dir()}

    errors = [f"{folder}: {e.message}" for folder, pool in pools.items()
              for e in Draft202012Validator(schema).iter_errors(pool)]

    assert pools
    assert errors == []


def test_the_committed_pool_schema_matches_what_the_models_generate():
    committed = json.loads((DATA / "pool.schema.json").read_text())

    assert committed == pool_schema()


def test_each_committed_clubs_pool_is_what_the_pool_rules_give_from_the_committed_snapshot():
    # A pool is derived from the snapshot and the rows' teams (ADR-0005), so a stale or
    # hand-edited one fails. `uv run build-pools` rebuilds every club's pool from the committed
    # snapshot and rows.
    snapshot = Snapshot.model_validate_json((DATA / "snapshot.json").read_text())
    pools = committed_pools()

    stale = [club.abbreviation for club in read_clubs(CLUBS)
             if pools[club.abbreviation] != club_pool(snapshot, club, committed_rows())]

    assert stale == []


def test_the_committed_contract_rows_validate_against_the_committed_contract_rows_schema():
    rows = json.loads((DATA / "contracts.json").read_text())
    schema = json.loads((DATA / "contracts.schema.json").read_text())

    errors = [e.message for e in Draft202012Validator(schema).iter_errors(rows)]

    assert errors == []


def test_the_committed_contract_rows_schema_matches_what_the_models_generate():
    committed = json.loads((DATA / "contracts.schema.json").read_text())

    assert committed == contract_rows_schema()


def test_the_committed_contract_rows_pass_the_contract_check_against_the_committed_snapshot():
    # CI's contract check (ADR-0002, ADR-0009): every row is well formed, cites its sources and
    # is for some club's target, and every club's target has a row.
    snapshot = Snapshot.model_validate_json((DATA / "snapshot.json").read_text())

    assert contract_row_problems((DATA / "contracts.json").read_text(), snapshot.hitters,
                                 committed_pools()) == []


def test_the_committed_snapshot_carries_the_contract_each_committed_row_gives():
    # The snapshot carries each target's contract, so a row edited without rebuilding the snapshot
    # fails. `uv run build-snapshot` rebuilds it. Estimated team control is worked out from the
    # debut year the snapshot records with it, which the register gave the build. A hitter who
    # signed overseas carries none.
    snapshot = Snapshot.model_validate_json((DATA / "snapshot.json").read_text())
    carried = {hitter.mlbam_id: hitter.contract for hitter in snapshot.hitters if hitter.contract}
    debuts = {mlbam_id: contract.terms.debut for mlbam_id, contract in carried.items()
              if isinstance(contract.terms, TeamControlEstimate)}

    assert carried == {row.mlbam_id: snapshot_contract(row, debuts.get(row.mlbam_id))
                       for row in committed_rows() if not row.signed_overseas}


def test_the_committed_contract_rows_are_listed_by_mlbam_id():
    # Like the snapshot's hitters, so each PR of rows shows a clean diff.
    ids = [row["mlbam_id"] for row in json.loads((DATA / "contracts.json").read_text())]

    assert ids == sorted(ids)


def test_the_committed_trade_reports_validate_against_the_committed_schema():
    reports = json.loads((DATA / TRADE_REPORTS_FILE).read_text())
    schema = json.loads((DATA / "trade-reports.schema.json").read_text())

    errors = [e.message for e in Draft202012Validator(schema).iter_errors(reports)]

    assert errors == []


def test_the_committed_trade_reports_schema_matches_what_the_models_generate():
    committed = json.loads((DATA / "trade-reports.schema.json").read_text())

    assert committed == trade_report_rows_schema()


def test_the_committed_trade_reports_pass_the_trade_report_check_against_the_committed_snapshot():
    snapshot = Snapshot.model_validate_json((DATA / "snapshot.json").read_text())

    assert trade_report_problems(
        (DATA / TRADE_REPORTS_FILE).read_text(),
        snapshot.hitters,
        committed_pools(),
        season=snapshot.season,
    ) == []


def test_the_committed_snapshot_carries_the_trade_report_each_committed_row_gives():
    snapshot = Snapshot.model_validate_json((DATA / "snapshot.json").read_text())
    carried = {hitter.mlbam_id: hitter.trade_report for hitter in snapshot.hitters
               if hitter.trade_report}

    assert carried == {row.mlbam_id: snapshot_trade_report(row)
                       for row in committed_trade_reports()}


def test_the_committed_trade_reports_are_listed_by_mlbam_id():
    ids = [row["mlbam_id"] for row in json.loads((DATA / TRADE_REPORTS_FILE).read_text())]

    assert ids == sorted(ids)


def test_the_committed_briefs_schema_matches_what_the_models_generate():
    committed = json.loads((DATA / "briefs.schema.json").read_text())

    assert committed == briefs_schema()


def test_the_committed_plans_schema_matches_what_the_models_generate():
    committed = json.loads((DATA / "plans.schema.json").read_text())

    assert committed == plans_schema()


def test_the_sample_plans_fixture_validates_and_passes_offline_eval_plans():
    raw = (DATA / "fixtures" / "sample-plans.json").read_text()
    parsed = json.loads(raw)
    schema = json.loads((DATA / "plans.schema.json").read_text())

    errors = [e.message for e in Draft202012Validator(schema).iter_errors(parsed)]
    assert errors == []

    plans = ClubPlans.model_validate_json(raw)
    published = [p for p in plans.plans if isinstance(p, PublishedPlan)]
    blocked = [p for p in plans.plans if isinstance(p, BlockedPlan)]
    assert len(published) == 1
    assert len(blocked) == 1
    assert blocked[0].trace.final_text == ""

    snapshot = Snapshot.model_validate_json((DATA / "snapshot.json").read_text())
    clubs = read_clubs(CLUBS)
    club = next(c for c in clubs if c.abbreviation == plans.club)
    other_clubs = [c for c in clubs if c.abbreviation != plans.club]
    pool = read_pool(DATA, club.abbreviation)

    assert eval_plans(plans, snapshot=snapshot, club=club, pool=pool, other_clubs=other_clubs) == []

    # Canary: tampering with the published plan's remaining payroll room fails offline eval_plans.
    tampered_pub = published[0].model_copy(
        update={
            "plan": published[0].plan.model_copy(
                update={
                    "remaining_payroll_room_dollars": (
                        published[0].plan.remaining_payroll_room_dollars + 50_000
                    )
                }
            )
        }
    )
    tampered = plans.model_copy(update={"plans": [tampered_pub, blocked[0]]})
    problems = eval_plans(tampered, snapshot=snapshot, club=club, pool=pool, other_clubs=other_clubs)
    assert any("plan_payroll_math" in problem for problem in problems)


def test_any_committed_club_plans_validate_and_pass_offline_eval_plans():
    snapshot = Snapshot.model_validate_json((DATA / "snapshot.json").read_text())
    schema = json.loads((DATA / "plans.schema.json").read_text())
    clubs = read_clubs(CLUBS)
    for club in clubs:
        path = plans_file(DATA, club.abbreviation)
        if not path.exists():
            continue
        raw = path.read_text()
        errors = [e.message for e in Draft202012Validator(schema).iter_errors(json.loads(raw))]
        assert errors == [], f"{club.abbreviation}: {errors}"
        plans = ClubPlans.model_validate_json(raw)
        other_clubs = [other for other in clubs if other.abbreviation != club.abbreviation]
        pool = read_pool(DATA, club.abbreviation)
        assert eval_plans(
            plans, snapshot=snapshot, club=club, pool=pool, other_clubs=other_clubs
        ) == []


def test_the_sample_briefs_fixture_validates_and_includes_published_and_blocked_briefs():
    raw = (DATA / "fixtures" / "sample-briefs.json").read_text()
    parsed = json.loads(raw)
    schema = json.loads((DATA / "briefs.schema.json").read_text())

    errors = [e.message for e in Draft202012Validator(schema).iter_errors(parsed)]
    assert errors == []

    briefs = Briefs.model_validate_json(raw)
    published = [b for b in briefs.briefs if isinstance(b, PublishedBrief)]
    blocked = [b for b in briefs.briefs if isinstance(b, BlockedBrief)]
    assert len(published) == 1
    assert len(blocked) == 1

    # Verify the published sample Brief passes the citation check against the committed snapshot.
    snapshot = Snapshot.model_validate_json((DATA / "snapshot.json").read_text())
    clubs = read_clubs(CLUBS)
    club = next(c for c in clubs if c.abbreviation == briefs.club)
    other_names = [c.name for c in clubs if c.abbreviation != briefs.club]
    pool = read_pool(DATA, club.abbreviation)
    pub = published[0]
    sheet = build_fact_sheet(snapshot, club, pool, pub.mlbam_id)
    draft = BriefDraft(
        summary=DraftClaim(text=pub.summary.text, fact_ids=pub.summary.fact_ids),
        case_for=[DraftClaim(text=c.text, fact_ids=c.fact_ids) for c in pub.case_for],
        case_against=[DraftClaim(text=c.text, fact_ids=c.fact_ids) for c in pub.case_against],
        development_focus_areas=[
            DraftFocusArea(area=a.area, text=a.text, fact_ids=a.fact_ids)
            for a in pub.development_focus_areas
        ],
    )
    result = check_citations(draft, sheet, other_club_names=other_names)
    assert result.ok, result.messages


def test_the_pipelines_code_names_no_committed_club():
    # A club's profile is the only place it's defined, so the same pipeline serves any club.
    # Each club's name and abbreviation come from its profile.
    source = Path(__file__).resolve().parents[1] / "src"
    mentions = [mention for club in read_clubs(CLUBS) for mention in (club.name, club.abbreviation)]

    naming = [f"{path.relative_to(source)}: {mention}"
              for path in sorted(source.rglob("*.py")) for mention in mentions if mention in path.read_text()]

    assert naming == []


def test_the_committed_manifest_is_a_valid_manifest():
    Manifest.model_validate_json((DATA / "manifest.json").read_text())


def test_the_committed_manifest_describes_the_committed_snapshot():
    snapshot = json.loads((DATA / "snapshot.json").read_text())
    manifest = json.loads((DATA / "manifest.json").read_text())

    assert (manifest["snapshot_schema_version"], manifest["built_at"]) == (
        snapshot["schema_version"], snapshot["built_at"],
    )


def test_the_committed_snapshot_was_built_from_committed_pipeline_code():
    # A -dirty commit can't be traced: the code that built the snapshot was never committed.
    manifest = json.loads((DATA / "manifest.json").read_text())

    assert re.fullmatch(r"[0-9a-f]{40}", manifest["pipeline_sha"]), manifest["pipeline_sha"]


def test_marcel_beats_both_baselines_in_the_committed_backtest():
    # CI's backtest gate (ADR-0004): a projection regression can't ship.
    snapshot = Snapshot.model_validate_json((DATA / "snapshot.json").read_text())

    assert gate(snapshot.backtest) == []


def test_the_gate_trips_on_a_doctored_sample_where_marcel_loses_to_both_baselines(tmp_path):
    # Every hitter's 2026 line repeats their 2025 line, in a league that's the same in
    # both seasons, so repeating 2025 is exactly right. Marcel, which pulls every hitter
    # toward the league average, can't be.
    sources = SourceFiles(tmp_path / "raw")
    for player_id, stats in [
        ("slugger01", dict(G=140, AB=470, R=70, H=118, doubles=26, triples=1, HR=28, BB=68,
                           SO=130, HBP=6, SF=5)),
        ("slapper01", dict(G=135, AB=435, R=56, H=107, doubles=18, triples=5, HR=8, BB=35,
                           SO=75, HBP=4, SH=2, SF=2)),
    ]:
        (sources.person(player_id, "Test", player_id)
         .batting(player_id, 2025, **stats)
         .savant_batting(player_id, 2026, **stats))
    snapshot, _ = build(sources.write(), tmp_path / "out", clubs=[], rows_json="[]",
                        built_at=datetime(2026, 12, 10, tzinfo=UTC), pipeline_sha="0" * 40)

    assert (snapshot.backtest.last_season_repeated,
            snapshot.backtest.three_season_average) == (0, 0)
    # Marcel's error is whatever it comes to: the gate names both baselines it lost to.
    failures = [re.fullmatch(r"Marcel's error, \.0\d{3}, isn't lower than (.+)'s, \.0000\.",
                             failure) for failure in gate(snapshot.backtest)]
    assert [failure and failure[1] for failure in failures] == [
        "2025 repeated", "the 2023–25 average",
    ]


def test_the_gate_trips_when_marcel_only_ties_a_baseline():
    tied = Backtest(season=2026, min_pa=250, hitters_scored=292,
                    left_out=BacktestLeftOut(no_seasons_before=23, no_last_season=2),
                    marcel=0.0296, marcel_as_published=0.0296, last_season_repeated=0.0296,
                    three_season_average=0.0424)

    assert gate(tied) == ["Marcel's error, .0296, isn't lower than 2025 repeated's, .0296."]


def test_the_gate_trips_when_the_backtest_scored_no_hitters():
    assert gate(None) == ["The backtest scored no hitters, so Marcel hasn't been tested."]
