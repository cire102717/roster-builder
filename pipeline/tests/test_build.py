"""Seam 1: sample source files in, snapshot and provenance manifest out."""

import hashlib
import json
from datetime import UTC, datetime
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator
from roster_pipeline import build

from source_files import SourceFiles


# The clock and the pipeline's git commit are system edges, so tests fix them.
BUILT_AT = datetime(2026, 12, 9, 17, 30, 5, tzinfo=UTC)
PIPELINE_SHA = "0123456789abcdef0123456789abcdef01234567"


def build_snapshot(sources: SourceFiles, out_dir: Path, *, built_at: datetime = BUILT_AT,
                   pipeline_sha: str = PIPELINE_SHA) -> dict:
    build(sources.write(), out_dir, built_at=built_at, pipeline_sha=pipeline_sha)
    return json.loads((out_dir / "snapshot.json").read_text())


def written_manifest(out_dir: Path) -> dict:
    return json.loads((out_dir / "manifest.json").read_text())


def written_schema(out_dir: Path) -> Draft202012Validator:
    return Draft202012Validator(json.loads((out_dir / "snapshot.schema.json").read_text()))


def seasons_by_hitter(snapshot: dict) -> list[tuple[str, list[int]]]:
    return [(h["lahman_id"], [s["season"] for s in h["seasons"]])
            for h in snapshot["hitters"]]


def one_hitter_sources(root: Path, *, byte_order_mark: bool = False) -> SourceFiles:
    return (
        SourceFiles(root, byte_order_mark=byte_order_mark)
        .person("tester01", "Alex", "Tester")
        .batting("tester01", 2025, G=150, AB=540, BB=61)
        .appearance("tester01", 2025, G_all=150)
    )


@pytest.fixture
def one_hitter_build(tmp_path) -> tuple[dict, Draft202012Validator]:
    """A built one-hitter snapshot and the schema written beside it."""
    out_dir = tmp_path / "out"
    snapshot = build_snapshot(one_hitter_sources(tmp_path / "raw"), out_dir)
    return snapshot, written_schema(out_dir)


def test_a_hitters_2025_line_appears_with_name_counting_stats_and_pa(tmp_path):
    sources = (
        SourceFiles(tmp_path / "raw")
        .person("tester01", "Alex", "Tester", mlbam_id=700123)
        .batting("tester01", 2025, G=150, AB=540, R=88, H=151, doubles=31, triples=2,
                 HR=24, RBI=83, SB=9, CS=3, BB=61, SO=118, IBB=4, HBP=7, SH=1, SF=5,
                 GIDP=12)
        .appearance("tester01", 2025, G_all=150)
    )

    snapshot = build_snapshot(sources, tmp_path / "out")

    assert snapshot["hitters"] == [
        {
            "lahman_id": "tester01",
            "mlbam_id": 700123,
            "name": "Alex Tester",
            "seasons": [
                {"season": 2025, "g": 150, "pa": 614, "ab": 540, "r": 88, "h": 151,
                 "doubles": 31, "triples": 2, "hr": 24, "rbi": 83, "sb": 9, "cs": 3,
                 "bb": 61, "so": 118, "ibb": 4, "hbp": 7, "sh": 1, "sf": 5, "gidp": 12},
            ],
        }
    ]


def test_a_hitter_carries_their_mlbam_id_from_the_chadwick_register(tmp_path):
    sources = (
        SourceFiles(tmp_path / "raw")
        .person("tester01", "Alex", "Tester", mlbam_id=700123)
        .batting("tester01", 2025, G=150, AB=540, BB=61)
        .appearance("tester01", 2025, G_all=150)
    )

    snapshot = build_snapshot(sources, tmp_path / "out")

    assert [(h["lahman_id"], h["mlbam_id"]) for h in snapshot["hitters"]] == [
        ("tester01", 700123),
    ]


def test_a_hitter_whose_lahman_id_is_not_their_baseball_reference_id_is_still_linked(tmp_path):
    # Real 2025 data has nine, such as Lahman's acunalu01, who is acunajo01 at
    # Baseball-Reference. The register knows players by the Baseball-Reference ID.
    sources = (
        SourceFiles(tmp_path / "raw")
        .person("acunalu01", "Luisangel", "Acuna", bbref_id="acunajo01", mlbam_id=700456)
        .batting("acunalu01", 2025, G=95, AB=300, BB=20)
        .appearance("acunalu01", 2025, G_all=95)
    )

    snapshot = build_snapshot(sources, tmp_path / "out")

    assert [(h["lahman_id"], h["mlbam_id"]) for h in snapshot["hitters"]] == [
        ("acunalu01", 700456),
    ]


def test_a_hitter_missing_from_the_register_is_left_out_and_listed_as_unmatched(tmp_path):
    sources = (
        SourceFiles(tmp_path / "raw")
        .person("linked01", "Lee", "Linked")
        .person("ghost01", "Gus", "Ghost", registered=False)
        .batting("linked01", 2025, G=140, AB=500, BB=50)
        .batting("ghost01", 2025, G=120, AB=430, BB=35)
        .appearance("linked01", 2025, G_all=140)
        .appearance("ghost01", 2025, G_all=120)
    )
    out_dir = tmp_path / "out"

    snapshot = build_snapshot(sources, out_dir)

    assert [h["lahman_id"] for h in snapshot["hitters"]] == ["linked01"]
    assert written_manifest(out_dir)["unmatched"] == [
        {"lahman_id": "ghost01", "name": "Gus Ghost", "reason": "not_in_register"},
    ]


def test_a_hitter_with_no_mlbam_id_in_the_register_is_left_out_and_listed_as_unmatched(
        tmp_path):
    sources = (
        SourceFiles(tmp_path / "raw")
        .person("linked01", "Lee", "Linked")
        .person("nomlbam01", "Nia", "Nomlbam", mlbam_id=None)
        .batting("linked01", 2025, G=140, AB=500, BB=50)
        .batting("nomlbam01", 2025, G=110, AB=400, BB=30)
        .appearance("linked01", 2025, G_all=140)
        .appearance("nomlbam01", 2025, G_all=110)
    )
    out_dir = tmp_path / "out"

    snapshot = build_snapshot(sources, out_dir)

    assert [h["lahman_id"] for h in snapshot["hitters"]] == ["linked01"]
    assert written_manifest(out_dir)["unmatched"] == [
        {"lahman_id": "nomlbam01", "name": "Nia Nomlbam", "reason": "no_mlbam_id"},
    ]


def test_a_hitter_with_no_baseball_reference_id_is_not_linked_to_someone_else(tmp_path):
    # 1,275 people in Lahman's 2025 release have no bbrefID, and the register lists
    # thousands of minor leaguers with none either. A blank ID is never a match.
    sources = (
        SourceFiles(tmp_path / "raw")
        .person("blank01", "Bo", "Blank", bbref_id="", registered=False)
        .minor_leaguer("Mo", "Minors", mlbam_id=800001)
        .batting("blank01", 2025, G=100, AB=350, BB=30)
        .appearance("blank01", 2025, G_all=100)
    )
    out_dir = tmp_path / "out"

    snapshot = build_snapshot(sources, out_dir)

    assert snapshot["hitters"] == []
    assert written_manifest(out_dir)["unmatched"] == [
        {"lahman_id": "blank01", "name": "Bo Blank", "reason": "no_bbref_id"},
    ]


def test_a_batter_with_no_people_row_stops_the_build(tmp_path):
    # With no People row there's no name or ID to link or list, so the build can't
    # account for them, and stops rather than drop them silently.
    sources = (
        SourceFiles(tmp_path / "raw")
        .person("named01", "Nell", "Named")
        .batting("named01", 2025, G=100, AB=350, BB=30)
        .batting("nameless01", 2025, G=90, AB=300, BB=25)
    )

    with pytest.raises(ValueError, match="no row in lahman/People.csv: nameless01"):
        build_snapshot(sources, tmp_path / "out")


def test_a_build_without_the_chadwick_register_stops(tmp_path):
    # Otherwise every hitter would be unmatched and the snapshot would be empty.
    raw = one_hitter_sources(tmp_path / "raw").write()
    for register_file in (raw / "chadwick").iterdir():
        register_file.unlink()

    with pytest.raises(FileNotFoundError, match="chadwick/people-"):
        build(raw, tmp_path / "out", built_at=BUILT_AT, pipeline_sha=PIPELINE_SHA)


def test_a_hitter_traded_mid_season_gets_one_combined_line(tmp_path):
    sources = (
        SourceFiles(tmp_path / "raw")
        .person("mover01", "Sam", "Mover")
        .batting("mover01", 2025, stint=1, team="WAS", G=80, AB=300, H=80, HR=12, BB=30,
                 SO=70, HBP=2, SF=3)
        .batting("mover01", 2025, stint=2, team="SEA", G=60, AB=220, H=60, HR=9, BB=20,
                 SO=50, HBP=1, SH=1, SF=2)
        .appearance("mover01", 2025, team="WAS", G_all=80)
        .appearance("mover01", 2025, team="SEA", G_all=60)
    )

    snapshot = build_snapshot(sources, tmp_path / "out")

    [hitter] = snapshot["hitters"]
    assert hitter["seasons"] == [
        {"season": 2025, "g": 140, "pa": 579, "ab": 520, "r": 0, "h": 140, "doubles": 0,
         "triples": 0, "hr": 21, "rbi": 0, "sb": 0, "cs": 0, "bb": 50, "so": 120,
         "ibb": 0, "hbp": 3, "sh": 1, "sf": 5, "gidp": 0},
    ]


def test_only_the_latest_season_in_the_sources_is_included(tmp_path):
    sources = (
        SourceFiles(tmp_path / "raw")
        .person("steady01", "Pat", "Steady")
        .person("retired01", "Lou", "Retired")
        .batting("steady01", 2024, G=140, AB=500, BB=40)
        .batting("steady01", 2025, G=145, AB=510, BB=45)
        .batting("retired01", 2024, G=120, AB=430, BB=35)
        .appearance("steady01", 2024, G_all=140)
        .appearance("steady01", 2025, G_all=145)
        .appearance("retired01", 2024, G_all=120)
    )

    snapshot = build_snapshot(sources, tmp_path / "out")

    assert seasons_by_hitter(snapshot) == [("steady01", [2025])]


def test_blank_stats_in_earlier_seasons_do_not_stop_the_build(tmp_path):
    # Lahman leaves stats blank where they weren't recorded, as late as 1954.
    sources = (
        SourceFiles(tmp_path / "raw")
        .person("longtime01", "Old", "Timer")
        .batting("longtime01", 1948, G=150, AB=560, BB=70, IBB="", SF="", GIDP="")
        .batting("longtime01", 2025, G=120, AB=420, BB=40)
        .appearance("longtime01", 1948, G_all=150)
        .appearance("longtime01", 2025, G_all=120)
    )

    snapshot = build_snapshot(sources, tmp_path / "out")

    assert seasons_by_hitter(snapshot) == [("longtime01", [2025])]


def test_pitchers_are_excluded_when_at_least_half_their_games_are_pitched(tmp_path):
    sources = SourceFiles(tmp_path / "raw")
    for player_id, appearances in {
        "pitcher01": [{"G_all": 60, "G_p": 60}],
        "half01": [{"G_all": 40, "G_p": 20}],
        "twoway01": [{"G_all": 150, "G_p": 14}],
        "mopup01": [{"G_all": 130, "G_p": 1}],
        "convert01": [{"team": "WAS", "G_all": 20, "G_p": 15},
                      {"team": "SEA", "G_all": 100, "G_p": 0}],
    }.items():
        sources.person(player_id, "Test", player_id)
        sources.batting(player_id, 2025, G=10, AB=20, BB=2)
        for games in appearances:
            sources.appearance(player_id, 2025, **games)

    snapshot = build_snapshot(sources, tmp_path / "out")

    assert sorted(h["lahman_id"] for h in snapshot["hitters"]) == [
        "convert01", "mopup01", "twoway01",
    ]


def test_a_player_with_no_appearances_row_is_kept_as_a_hitter(tmp_path):
    # Real 2025 data has batters with no Appearances row, one with 591 PA.
    sources = (
        SourceFiles(tmp_path / "raw")
        .person("noapps01", "Nora", "Appless")
        .batting("noapps01", 2025, G=130, AB=480, BB=50)
    )

    snapshot = build_snapshot(sources, tmp_path / "out")

    assert [h["lahman_id"] for h in snapshot["hitters"]] == ["noapps01"]


def test_players_without_a_plate_appearance_are_excluded(tmp_path):
    sources = (
        SourceFiles(tmp_path / "raw")
        .person("runner01", "Speedy", "Runner")
        .person("walk01", "Patient", "Walker")
        .batting("runner01", 2025, G=6, R=3, SB=4)
        .batting("walk01", 2025, G=1, BB=1)
        .appearance("runner01", 2025, G_all=6, G_pr=6)
        .appearance("walk01", 2025, G_all=1, G_ph=1)
    )

    snapshot = build_snapshot(sources, tmp_path / "out")

    assert [h["lahman_id"] for h in snapshot["hitters"]] == ["walk01"]


def test_source_files_that_start_with_a_byte_order_mark_are_read_correctly(tmp_path):
    sources = one_hitter_sources(tmp_path / "raw", byte_order_mark=True)

    snapshot = build_snapshot(sources, tmp_path / "out")

    assert [(h["lahman_id"], h["name"]) for h in snapshot["hitters"]] == [
        ("tester01", "Alex Tester"),
    ]


def test_the_snapshot_records_its_schema_version(one_hitter_build):
    snapshot, _ = one_hitter_build

    assert snapshot["schema_version"] == 2


def test_the_snapshot_records_when_it_was_built(tmp_path):
    snapshot = build_snapshot(one_hitter_sources(tmp_path / "raw"), tmp_path / "out",
                              built_at=datetime(2026, 11, 30, 8, 15, 0, tzinfo=UTC))

    assert snapshot["built_at"] == "2026-11-30T08:15:00Z"


def test_the_snapshot_records_the_season_it_covers(tmp_path):
    sources = (
        one_hitter_sources(tmp_path / "raw")
        .batting("tester01", 2024, G=140, AB=500, BB=50)
        .appearance("tester01", 2024, G_all=140)
    )

    snapshot = build_snapshot(sources, tmp_path / "out")

    assert snapshot["season"] == 2025


def test_hitters_are_listed_by_lahman_id_whatever_order_the_sources_use(tmp_path):
    sources = SourceFiles(tmp_path / "raw")
    for player_id in ["zeta01", "alpha01", "mid01"]:
        sources.person(player_id, "Test", player_id)
        sources.batting(player_id, 2025, G=100, AB=350, BB=30)
        sources.appearance(player_id, 2025, G_all=100)

    snapshot = build_snapshot(sources, tmp_path / "out")

    assert [h["lahman_id"] for h in snapshot["hitters"]] == ["alpha01", "mid01", "zeta01"]


def test_the_manifest_records_a_checksum_for_every_source_file_the_build_reads(tmp_path):
    sources = SourceFiles(tmp_path / "raw")
    for player_id in ["alpha01", "beta01", "gamma01", "delta01"]:
        sources.person(player_id, "Test", player_id)
        sources.batting(player_id, 2025, G=100, AB=350, BB=30)
    raw = sources.write()
    # A Lahman file the build doesn't read, like most of the release.
    (raw / "lahman" / "Pitching.csv").write_text("playerID,yearID\n")
    register_files = sorted(f"chadwick/{p.name}" for p in (raw / "chadwick").iterdir())
    assert len(register_files) > 1, "the sample should span several register files"
    out_dir = tmp_path / "out"

    build(raw, out_dir, built_at=BUILT_AT, pipeline_sha=PIPELINE_SHA)

    checksums = written_manifest(out_dir)["source_sha256"]
    assert list(checksums) == [
        *register_files, "lahman/Appearances.csv", "lahman/Batting.csv", "lahman/People.csv",
    ]
    for name, checksum in checksums.items():
        assert checksum == hashlib.sha256((raw / name).read_bytes()).hexdigest(), name


def test_the_manifest_records_the_pipeline_commit_schema_version_and_build_time(tmp_path):
    out_dir = tmp_path / "out"

    build_snapshot(one_hitter_sources(tmp_path / "raw"), out_dir,
                   built_at=datetime(2026, 11, 30, 8, 15, 0, tzinfo=UTC),
                   pipeline_sha="fedcba9876543210fedcba9876543210fedcba98")

    manifest = written_manifest(out_dir)
    assert {key: manifest[key] for key in ["pipeline_sha", "snapshot_schema_version",
                                           "built_at"]} == {
        "pipeline_sha": "fedcba9876543210fedcba9876543210fedcba98",
        "snapshot_schema_version": 2,
        "built_at": "2026-11-30T08:15:00Z",
    }


def test_the_written_schema_accepts_the_snapshot(one_hitter_build):
    snapshot, schema = one_hitter_build

    assert schema.is_valid(snapshot)


def test_the_written_schema_rejects_a_mistyped_stat(one_hitter_build):
    snapshot, schema = one_hitter_build
    snapshot["hitters"][0]["seasons"][0]["pa"] = "601"

    assert not schema.is_valid(snapshot)


def test_the_written_schema_rejects_an_unexpected_field(one_hitter_build):
    # Only derived fields ship (ADR-0005), so a stray raw column must fail the contract.
    snapshot, schema = one_hitter_build
    snapshot["hitters"][0]["birthCity"] = "Denver"

    assert not schema.is_valid(snapshot)


def test_the_written_schema_rejects_a_snapshot_of_another_version(one_hitter_build):
    snapshot, schema = one_hitter_build

    assert not schema.is_valid({**snapshot, "schema_version": 1})


def test_the_written_schema_rejects_a_snapshot_with_no_version(one_hitter_build):
    snapshot, schema = one_hitter_build
    unversioned = {k: v for k, v in snapshot.items() if k != "schema_version"}

    assert not schema.is_valid(unversioned)
