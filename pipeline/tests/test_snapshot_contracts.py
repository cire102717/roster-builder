"""Seam 1: contract rows and sample source files in, through a build for two fake clubs: each club's
pool and the snapshot's contracts out, or a build that stops."""

import json
import re
from datetime import UTC, datetime
from pathlib import Path

import pytest
from roster_pipeline.build import build, build_pools

from fake_club import FAKE_CLUB, SECOND_CLUB
from source_files import SourceFiles

# The fake clubs' abbreviations, as a hitter's team writes them.
CLUB = FAKE_CLUB.abbreviation
SECOND = SECOND_CLUB.abbreviation
# A team that's neither club.
OTHER = "SEA"

# The hitters of two_clubs, by name: their MLBAM IDs.
WES, DEE, STU, SID, CY, CAL, FAY, FOX = range(1, 9)


def two_clubs(root: Path, *, fox_debut: int | str = 2024) -> SourceFiles:
    """Eight regulars. Both clubs need a DH: each has a weak one, Wes Weak and Dee Weak, and Stu
    Strong and Sid Strong, on another team, are both clubs' targets. Only the second club needs a
    catcher: its Cy Weak is weak, and the first club's Cal Strong is its target. Only the first
    club needs a first baseman: its Fay Weak is weak, and the second club's Fox Strong is its
    target. The register gives Fox Strong's MLB debut as `fox_debut`, blank if it's ""."""
    weak = dict(G=120, AB=400, H=80, HR=2, BB=20)
    strong = dict(G=155, AB=560, H=180, HR=45, BB=90)
    sources = SourceFiles(root)
    for mlbam_id, first, last, lines, position, team in [
        (WES, "Wes", "Weak", weak, "DH", CLUB),
        (DEE, "Dee", "Weak", weak, "DH", SECOND),
        (STU, "Stu", "Strong", strong, "DH", OTHER),
        (SID, "Sid", "Strong", strong, "DH", OTHER),
        (CY, "Cy", "Weak", weak, "C", SECOND),
        (CAL, "Cal", "Strong", strong, "C", CLUB),
        (FAY, "Fay", "Weak", weak, "1B", CLUB),
        (FOX, "Fox", "Strong", strong, "1B", SECOND),
    ]:
        player_id = f"{first.lower()}{last.lower()}01"
        sources.person(player_id, first, last, mlbam_id=mlbam_id,
                       mlb_debut=fox_debut if mlbam_id == FOX else "").savant_batting(
            player_id, 2026, **lines).played_for(player_id, 2026, team)
        if position == "DH":
            sources.never_fielded(player_id, 2026)
        else:
            sources.fielding(player_id, 2026, {position: 3000})
    return sources


def report(slug: str) -> dict:
    """A news report a row cites."""
    return {"title": f"Report {slug}", "publisher": "The Daily Example",
            "url": f"https://news.example.com/{slug}", "published": "2026-12-01"}


def free_agent(mlbam_id: int, name: str) -> dict:
    return {"mlbam_id": mlbam_id, "name": name, "team": None,
            "contract": {"kind": "free agent", "sources": [report(f"{mlbam_id}-free-agent")]}}


def team_control(mlbam_id: int, name: str, team: str, last_season: int = 2029) -> dict:
    return {"mlbam_id": mlbam_id, "name": name,
            "team": {"abbreviation": team, "sources": [report(f"{mlbam_id}-roster")]},
            "contract": {"kind": "team control", "last_season": last_season,
                         "sources": [report(f"{mlbam_id}-control")]}}


def guaranteed(mlbam_id: int, name: str, team: str) -> dict:
    """$20 million for 2027 and 2028, with a club option on 2029."""
    return {"mlbam_id": mlbam_id, "name": name,
            "team": {"abbreviation": team, "sources": [report(f"{mlbam_id}-signs")]},
            "contract": {
                "kind": "guaranteed contract",
                "salaries": [{"season": 2027, "dollars": 20_000_000},
                             {"season": 2028, "dollars": 20_000_000}],
                "options": [{"season": 2029, "kind": "club", "price": 22_000_000,
                             "buyout": 1_000_000}],
                "opt_outs_after": [],
                "sources": [report(f"{mlbam_id}-signs")],
            }}


def every_targets_row() -> list[dict]:
    """A row for each of two_clubs' targets, by MLBAM ID."""
    return [free_agent(STU, "Stu Strong"), guaranteed(SID, "Sid Strong", OTHER),
            team_control(CAL, "Cal Strong", CLUB), team_control(FOX, "Fox Strong", SECOND)]


def build_for_two_clubs(sources: SourceFiles, out_dir: Path, rows: list[dict], *,
                        trade_reports: list[dict] | None = None) -> dict:
    """Builds `sources` into `out_dir` for both fake clubs, with `rows` as the contract rows and
    optional `trade_reports`, and returns the snapshot it wrote."""
    build(sources.write(), out_dir, clubs=[FAKE_CLUB, SECOND_CLUB], rows_json=json.dumps(rows),
          trade_reports_json=json.dumps(trade_reports or []),
          built_at=datetime(2026, 12, 9, tzinfo=UTC), pipeline_sha="0" * 40)
    return json.loads((out_dir / "snapshot.json").read_text())


def contracts(snapshot: dict) -> dict[int, dict | None]:
    """Each hitter's contract in `snapshot`, by MLBAM ID."""
    return {hitter["mlbam_id"]: hitter["contract"] for hitter in snapshot["hitters"]}


def trade_reports_of(snapshot: dict) -> dict[int, dict | None]:
    """Each hitter's trade report in `snapshot`, by MLBAM ID."""
    return {hitter["mlbam_id"]: hitter["trade_report"] for hitter in snapshot["hitters"]}


def test_the_snapshot_carries_each_targets_contract_and_no_one_elses(tmp_path):
    rows = every_targets_row()

    snapshot = build_for_two_clubs(two_clubs(tmp_path / "raw"), tmp_path / "out", rows)

    as_carried = {row["mlbam_id"]: {"team": row["team"], "terms": row["contract"]} for row in rows}
    assert contracts(snapshot) == {WES: None, DEE: None, CY: None, FAY: None, **as_carried}


def test_a_row_for_a_hitter_who_isnt_any_clubs_target_stops_the_build_before_it_writes_anything(
        tmp_path):
    out_dir = tmp_path / "out"
    rows = sorted([*every_targets_row(), team_control(WES, "Wes Weak", CLUB)],
                  key=lambda row: row["mlbam_id"])

    with pytest.raises(ValueError, match=re.escape("Row 1, Wes Weak (1): they aren't any club's "
                                                   "target.")):
        build_for_two_clubs(two_clubs(tmp_path / "raw"), out_dir, rows)

    assert not out_dir.exists()


def test_a_target_of_either_club_with_no_row_stops_the_build_before_it_writes_anything(tmp_path):
    # Cal Strong is only the second club's target, and Fox Strong only the first's.
    out_dir = tmp_path / "out"
    rows = [row for row in every_targets_row() if row["mlbam_id"] not in (CAL, FOX)]

    with pytest.raises(ValueError) as stopped:
        build_for_two_clubs(two_clubs(tmp_path / "raw"), out_dir, rows)

    assert str(stopped.value).splitlines()[1:] == [
        f"  Cal Strong (6) is a target of {SECOND}, but has no contract row.",
        f"  Fox Strong (8) is a target of {CLUB}, but has no contract row.",
    ]
    assert not out_dir.exists()


def test_a_malformed_row_stops_the_build_with_every_problem_the_contract_check_lists(tmp_path):
    # As CI's check does: each problem names its row, and the rows after it are still checked.
    out_dir = tmp_path / "out"
    stu, sid, cal, fox = every_targets_row()
    rows = [{**stu, "nickname": "Stu"}, sid, {**cal, "name": "Cal Wrong"}, fox]

    with pytest.raises(ValueError) as stopped:
        build_for_two_clubs(two_clubs(tmp_path / "raw"), out_dir, rows)

    assert str(stopped.value).splitlines() == [
        "The contract check found problems with contracts.json:",
        "  Row 1, Stu Strong (3): nickname: Extra inputs are not permitted.",
        "  Row 3, Cal Wrong (6): the snapshot's hitter with this MLBAM ID is Cal Strong.",
    ]
    assert not out_dir.exists()


def test_a_row_that_puts_a_hitter_on_a_club_takes_them_out_of_that_clubs_pool_and_no_other(
        tmp_path):
    # Stu Strong, both clubs' target by his 2026 team, was on the first club by the lockout.
    out_dir = tmp_path / "out"
    rows = [team_control(STU, "Stu Strong", CLUB) if row["mlbam_id"] == STU else row
            for row in every_targets_row()]

    build_for_two_clubs(two_clubs(tmp_path / "raw"), out_dir, rows)

    assert {club: json.loads((out_dir / "clubs" / club / "pool.json").read_text())["targets"]
            for club in (CLUB, SECOND)} == {CLUB: [SID, FOX], SECOND: [STU, SID, CAL]}


def test_building_the_pools_alone_takes_a_hitter_a_row_puts_on_a_club_out_of_its_pool(tmp_path):
    # As the build does, from the committed snapshot and the rows in the data directory.
    data_dir = tmp_path / "data"
    rows = [team_control(STU, "Stu Strong", CLUB) if row["mlbam_id"] == STU else row
            for row in every_targets_row()]
    build_for_two_clubs(two_clubs(tmp_path / "raw"), data_dir, rows)
    (data_dir / "contracts.json").write_text(json.dumps(rows))
    for club in (FAKE_CLUB, SECOND_CLUB):
        (data_dir / "clubs" / club.abbreviation / "pool.json").unlink()
        (data_dir / "clubs" / club.abbreviation / "club.json").write_text(club.model_dump_json())

    pools = build_pools(data_dir)

    assert {club: club_pool.targets for club, club_pool in pools.items()} == {
        CLUB: [SID, FOX], SECOND: [STU, SID, CAL]}


def estimated(mlbam_id: int, name: str, team: str) -> dict:
    """A row for a hitter whose team control no report states: it cites only their team."""
    return {"mlbam_id": mlbam_id, "name": name,
            "team": {"abbreviation": team, "sources": [report(f"{mlbam_id}-roster")]},
            "contract": {"kind": "estimated team control"}}


def test_estimated_team_control_ends_six_seasons_after_the_hitters_debut_year(tmp_path):
    # ADR-0002: the register's debut year plus six, which the snapshot records with it.
    rows = [estimated(FOX, "Fox Strong", SECOND) if row["mlbam_id"] == FOX else row
            for row in every_targets_row()]

    snapshot = build_for_two_clubs(two_clubs(tmp_path / "raw", fox_debut=2024), tmp_path / "out",
                                   rows)

    assert contracts(snapshot)[FOX]["terms"] == {
        "kind": "estimated team control", "debut": 2024, "last_season": 2030}


def test_estimated_team_control_for_a_hitter_the_register_gives_no_debut_stops_the_build(
        tmp_path):
    out_dir = tmp_path / "out"
    rows = [estimated(FOX, "Fox Strong", SECOND) if row["mlbam_id"] == FOX else row
            for row in every_targets_row()]

    with pytest.raises(ValueError, match=re.escape(
            "The Chadwick register has no MLB debut year for these hitters, whose contract rows "
            "estimate their team control from it: Fox Strong (MLBAM 8)")):
        build_for_two_clubs(two_clubs(tmp_path / "raw", fox_debut=""), out_dir, rows)

    assert not out_dir.exists()


def trade_report_row(mlbam_id: int, name: str, *, slug: str = "talks") -> dict:
    return {
        "mlbam_id": mlbam_id,
        "name": name,
        "summary": "Their team has reportedly listened on trade offers before the lockout.",
        "sources": [report(slug)],
    }


def test_the_snapshot_carries_each_targets_trade_report_and_none_for_everyone_else(tmp_path):
    rows = every_targets_row()
    reports = [trade_report_row(SID, "Sid Strong", slug="sid-talks"),
               trade_report_row(FOX, "Fox Strong", slug="fox-talks")]

    snapshot = build_for_two_clubs(two_clubs(tmp_path / "raw"), tmp_path / "out", rows,
                                   trade_reports=reports)

    expected = {row["mlbam_id"]: {"summary": row["summary"], "sources": row["sources"]}
                for row in reports}
    assert trade_reports_of(snapshot) == {
        WES: None, DEE: None, STU: None, CY: None, CAL: None, FAY: None, **expected,
    }


def test_a_trade_report_for_a_free_agent_stops_the_build_before_it_writes_anything(tmp_path):
    out_dir = tmp_path / "out"
    rows = every_targets_row()
    # Stu Strong is a free agent in every_targets_row.
    reports = [trade_report_row(STU, "Stu Strong")]

    with pytest.raises(ValueError, match=re.escape(
            "Row 1, Stu Strong (3): a free agent has no team to trade them.")):
        build_for_two_clubs(two_clubs(tmp_path / "raw"), out_dir, rows, trade_reports=reports)

    assert not out_dir.exists()
