"""Seam 1: sample source files in, snapshot and provenance manifest out."""

import csv
import hashlib
import json
import re
import shutil
from collections.abc import Iterable
from datetime import UTC, datetime
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator
from roster_pipeline import build

from source_files import STATCAST_COLUMNS, SourceFiles, rewrite_csv


# The clock and the pipeline's git commit are system edges, so tests fix them.
BUILT_AT = datetime(2026, 12, 9, 17, 30, 5, tzinfo=UTC)
PIPELINE_SHA = "0123456789abcdef0123456789abcdef01234567"

# The snapshot is the same for every club, so these builds are for none, with no contract rows. The
# clubs' pools have tests of their own, in test_pool.py, and the contracts in
# test_snapshot_contracts.py.
NO_ROWS = "[]"


def build_snapshot(sources: SourceFiles, out_dir: Path, *, built_at: datetime = BUILT_AT,
                   pipeline_sha: str = PIPELINE_SHA) -> dict:
    build(sources.write(), out_dir, clubs=[], rows_json=NO_ROWS, built_at=built_at,
          pipeline_sha=pipeline_sha)
    return json.loads((out_dir / "snapshot.json").read_text())


def written_manifest(out_dir: Path) -> dict:
    return json.loads((out_dir / "manifest.json").read_text())


def written_schema(out_dir: Path) -> Draft202012Validator:
    return Draft202012Validator(json.loads((out_dir / "snapshot.schema.json").read_text()))


def without(record: dict, key: str) -> dict:
    return {k: v for k, v in record.items() if k != key}


def seasons_by_hitter(snapshot: dict) -> list[tuple[int, str | None, list[int]]]:
    """Each hitter's MLBAM ID, Lahman ID and the seasons they have lines for."""
    return [(h["mlbam_id"], h["lahman_id"], [s["season"] for s in h["seasons"]])
            for h in snapshot["hitters"]]


def one_hitter_sources(root: Path, *, byte_order_mark: bool = False) -> SourceFiles:
    return (
        SourceFiles(root, byte_order_mark=byte_order_mark)
        .person("tester01", "Alex", "Tester")
        .batting("tester01", 2025, G=150, AB=540, BB=61)
        .appearance("tester01", 2025, G_all=150)
        .savant_batting("tester01", 2026, G=145, AB=520, BB=58)
    )


@pytest.fixture
def one_hitter_build(tmp_path) -> tuple[dict, Draft202012Validator]:
    """A built one-hitter snapshot and the schema written beside it."""
    out_dir = tmp_path / "out"
    snapshot = build_snapshot(one_hitter_sources(tmp_path / "raw"), out_dir)
    return snapshot, written_schema(out_dir)


def test_a_hitter_has_their_2025_line_from_lahman_and_their_2026_line_from_savant(tmp_path):
    sources = (
        SourceFiles(tmp_path / "raw")
        .person("tester01", "Alex", "Tester", mlbam_id=700123)
        .batting("tester01", 2025, G=150, AB=540, R=88, H=151, doubles=31, triples=2,
                 HR=24, RBI=83, SB=9, CS=3, BB=61, SO=118, IBB=4, HBP=7, SH=1, SF=5,
                 GIDP=12)
        .appearance("tester01", 2025, G_all=150)
        .savant_batting("tester01", 2026, G=148, AB=552, R=91, H=160, doubles=29, triples=3,
                        HR=27, RBI=90, SB=12, CS=4, BB=66, SO=121, IBB=6, HBP=5, SH=0, SF=6,
                        GIDP=10)
    )

    snapshot = build_snapshot(sources, tmp_path / "out")

    assert snapshot["season"] == 2026
    # The rest of the hitter's fields and wOBA have tests of their own.
    assert [{**{key: h[key] for key in ("mlbam_id", "lahman_id", "name")},
             "seasons": [without(s, "woba") for s in h["seasons"]]}
            for h in snapshot["hitters"]] == [
        {
            "mlbam_id": 700123,
            "lahman_id": "tester01",
            "name": "Alex Tester",
            "seasons": [
                {"season": 2025, "g": 150, "pa": 614, "ab": 540, "r": 88, "h": 151,
                 "doubles": 31, "triples": 2, "hr": 24, "rbi": 83, "sb": 9, "cs": 3,
                 "bb": 61, "so": 118, "ibb": 4, "hbp": 7, "sh": 1, "sf": 5, "gidp": 12,
                 "source": "lahman"},
                {"season": 2026, "g": 148, "pa": 629, "ab": 552, "r": 91, "h": 160,
                 "doubles": 29, "triples": 3, "hr": 27, "rbi": 90, "sb": 12, "cs": 4,
                 "bb": 66, "so": 121, "ibb": 6, "hbp": 5, "sh": 0, "sf": 6, "gidp": 10,
                 "source": "savant"},
            ],
        }
    ]


def test_a_hitter_whose_lahman_id_is_not_their_baseball_reference_id_is_still_linked(tmp_path):
    # Real 2025 data has nine, such as Lahman's acunalu01, who is acunajo01 at
    # Baseball-Reference. The register knows players by the Baseball-Reference ID.
    sources = (
        SourceFiles(tmp_path / "raw")
        .person("acunalu01", "Luisangel", "Acuna", bbref_id="acunajo01", mlbam_id=700456)
        .batting("acunalu01", 2025, G=95, AB=300, BB=20)
        .appearance("acunalu01", 2025, G_all=95)
        .savant_batting("acunalu01", 2026, G=80, AB=250, BB=15)
    )

    snapshot = build_snapshot(sources, tmp_path / "out")

    assert seasons_by_hitter(snapshot) == [(700456, "acunalu01", [2025, 2026])]


def test_a_hitter_lahman_does_not_have_yet_appears_with_their_register_name(tmp_path):
    # 97 players in the real 2026 batting file debuted after Lahman's 2025 release.
    sources = (
        SourceFiles(tmp_path / "raw")
        .not_in_lahman("Rio", "Rookie", mlbam_id=800123)
        .savant_batting(800123, 2026, G=60, AB=200, H=50, BB=15)
    )

    snapshot = build_snapshot(sources, tmp_path / "out")

    assert [(h["mlbam_id"], h["lahman_id"], h["name"]) for h in snapshot["hitters"]] == [
        (800123, None, "Rio Rookie"),
    ]
    assert seasons_by_hitter(snapshot) == [(800123, None, [2026])]


def test_a_2026_batter_missing_from_the_register_is_left_out_and_listed_as_unmatched(tmp_path):
    # Without the register there's no telling whether Lahman has their history.
    sources = (
        SourceFiles(tmp_path / "raw")
        .person("linked01", "Lee", "Linked")
        .savant_batting("linked01", 2026, G=140, AB=500, BB=50)
        .savant_batting(800999, 2026, name="Ghost, Gus", G=120, AB=430, BB=35)
    )
    out_dir = tmp_path / "out"

    snapshot = build_snapshot(sources, out_dir)

    assert [h["lahman_id"] for h in snapshot["hitters"]] == ["linked01"]
    assert written_manifest(out_dir)["unmatched"] == [
        {"mlbam_id": 800999, "name": "Gus Ghost", "reason": "not_in_register"},
    ]


def test_a_hitter_with_no_baseball_reference_id_is_not_linked_to_someone_else(tmp_path):
    # 1,275 people in Lahman's 2025 release have no bbrefID, and the register lists
    # thousands of people with none either. A blank ID is never a match.
    sources = (
        SourceFiles(tmp_path / "raw")
        .person("blank01", "Bo", "Blank", bbref_id="", registered=False)
        .batting("blank01", 2025, G=3, AB=5)
        .not_in_lahman("Mo", "Minors", mlbam_id=800001, bbref_id="")
        .savant_batting(800001, 2026, G=40, AB=120, BB=10)
    )

    snapshot = build_snapshot(sources, tmp_path / "out")

    assert seasons_by_hitter(snapshot) == [(800001, None, [2026])]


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


def test_the_build_stops_once_lahman_publishes_the_season_savant_fills(tmp_path):
    # Switching 2026 to Lahman is a refresh with a comparison report, never a plain rebuild.
    sources = (
        one_hitter_sources(tmp_path / "raw")
        .batting("tester01", 2026, G=140, AB=500, BB=50)
    )

    with pytest.raises(ValueError,
                       match="lahman/Batting.csv now has 2026, the season Savant fills"):
        build_snapshot(sources, tmp_path / "out")


def test_a_build_without_the_chadwick_register_stops(tmp_path):
    # Otherwise every hitter would be unmatched and the snapshot would be empty.
    raw = one_hitter_sources(tmp_path / "raw").write()
    for register_file in (raw / "chadwick").iterdir():
        register_file.unlink()

    with pytest.raises(FileNotFoundError, match="chadwick/people-"):
        build(raw, tmp_path / "out", clubs=[], rows_json=NO_ROWS, built_at=BUILT_AT,
              pipeline_sha=PIPELINE_SHA)


def test_a_missing_savant_file_stops_the_build_and_is_named(tmp_path):
    raw = one_hitter_sources(tmp_path / "raw").write()
    (raw / "savant" / "fielding-run-value-2025.csv").unlink()

    with pytest.raises(ValueError, match="savant/fielding-run-value-2025.csv is missing"):
        build(raw, tmp_path / "out", clubs=[], rows_json=NO_ROWS, built_at=BUILT_AT,
              pipeline_sha=PIPELINE_SHA)


@pytest.mark.parametrize("file_name, column", [
    ("batting-2026.csv", "b_sac_fly"),
    ("fielding-run-value-2024.csv", "total_runs"),
    ("baserunning-run-value-2025.csv", "runner_runs_tot"),
    ("statcast-2024.csv", "xwoba"),
])
def test_a_savant_file_missing_a_column_stops_the_build_and_is_named(tmp_path, file_name,
                                                                      column):
    raw = one_hitter_sources(tmp_path / "raw").write()
    rewrite_csv(raw / "savant" / file_name,
                lambda header, rows: ([c for c in header if c != column], rows))

    with pytest.raises(ValueError, match=f"savant/{file_name} is missing columns: {column}"):
        build(raw, tmp_path / "out", clubs=[], rows_json=NO_ROWS, built_at=BUILT_AT,
              pipeline_sha=PIPELINE_SHA)


def test_a_savant_file_with_a_column_the_wizard_did_not_ask_for_stops_the_build(tmp_path):
    # A different column selection is a different download, even if nothing is missing.
    raw = one_hitter_sources(tmp_path / "raw").write()
    rewrite_csv(raw / "savant" / "batting-2025.csv",
                lambda header, rows: ([*header, "xwoba"], rows))

    with pytest.raises(ValueError, match="savant/batting-2025.csv has columns the wizard "
                                         "didn't ask for: xwoba"):
        build(raw, tmp_path / "out", clubs=[], rows_json=NO_ROWS, built_at=BUILT_AT,
              pipeline_sha=PIPELINE_SHA)


def test_a_renamed_savant_column_is_reported_as_both_missing_and_unexpected(tmp_path):
    raw = one_hitter_sources(tmp_path / "raw").write()
    rewrite_csv(raw / "savant" / "batting-2026.csv",
                lambda header, rows: (["bb" if c == "walk" else c for c in header], rows))

    with pytest.raises(ValueError) as stopped:
        build(raw, tmp_path / "out", clubs=[], rows_json=NO_ROWS, built_at=BUILT_AT,
              pipeline_sha=PIPELINE_SHA)

    assert "savant/batting-2026.csv is missing columns: walk" in str(stopped.value)
    assert "savant/batting-2026.csv has columns the wizard didn't ask for: bb" in str(stopped.value)


def test_a_batting_file_from_another_season_stops_the_build_and_is_named(tmp_path):
    # As if the 2026 download had been saved under 2025's name.
    raw = one_hitter_sources(tmp_path / "raw").write()
    savant = raw / "savant"
    shutil.copy(savant / "batting-2026.csv", savant / "batting-2025.csv")

    with pytest.raises(ValueError, match="savant/batting-2025.csv is for 2026, not 2025"):
        build(raw, tmp_path / "out", clubs=[], rows_json=NO_ROWS, built_at=BUILT_AT,
              pipeline_sha=PIPELINE_SHA)


def test_a_baserunning_file_from_another_season_stops_the_build_and_is_named(tmp_path):
    # The first real download saved the page's default, 2026, under every season's name.
    raw = one_hitter_sources(tmp_path / "raw").write()
    savant = raw / "savant"
    shutil.copy(savant / "baserunning-run-value-2026.csv",
                savant / "baserunning-run-value-2024.csv")

    with pytest.raises(ValueError,
                       match="savant/baserunning-run-value-2024.csv is for 2026, not 2024"):
        build(raw, tmp_path / "out", clubs=[], rows_json=NO_ROWS, built_at=BUILT_AT,
              pipeline_sha=PIPELINE_SHA)


def test_a_fielding_file_from_another_season_stops_the_build_and_is_named(tmp_path):
    # Fielding Run Value files have no season column, so a file's season is judged by
    # who's in it: no other season's batting file may list more of its players.
    sources = (
        SourceFiles(tmp_path / "raw")
        .person("early01", "Ed", "Early")
        .batting("early01", 2024, G=100, AB=350, BB=30)
        .person("always01", "Al", "Always")
        .batting("always01", 2024, G=140, AB=500, BB=50)
        .batting("always01", 2025, G=140, AB=500, BB=50)
        .savant_batting("always01", 2026, G=140, AB=500, BB=50)
        .not_in_lahman("Nu", "Comer", mlbam_id=800001)
        .savant_batting(800001, 2026, G=60, AB=200, BB=15)
    )
    raw = sources.write()
    savant = raw / "savant"
    shutil.copy(savant / "fielding-run-value-2026.csv", savant / "fielding-run-value-2024.csv")

    with pytest.raises(ValueError, match="savant/fielding-run-value-2024.csv has more players "
                                         "who batted in 2026 than in 2024"):
        build(raw, tmp_path / "out", clubs=[], rows_json=NO_ROWS, built_at=BUILT_AT,
              pipeline_sha=PIPELINE_SHA)


def test_a_2026_fielding_file_without_catchers_stops_the_build(tmp_path):
    # As if the download had been filtered to other positions. There's always one catcher
    # on the field, so the league's innings are its catchers' outs, and runs per win
    # can't be worked out without them.
    raw = one_hitter_sources(tmp_path / "raw").write()
    rewrite_csv(raw / "savant" / "fielding-run-value-2026.csv",
                lambda header, rows: (header, [r for r in rows if r["outs_2"] == "0"]))

    with pytest.raises(ValueError, match=r"savant/fielding-run-value-2026\.csv has no outs "
                                         r"at catcher, so the league's innings can't be "
                                         r"counted for Projected WAR \(approx\.\)\. Download "
                                         r"it again with scripts/download-savant\.sh"):
        build(raw, tmp_path / "out", clubs=[], rows_json=NO_ROWS, built_at=BUILT_AT,
              pipeline_sha=PIPELINE_SHA)


def test_every_problem_with_the_savant_files_is_reported_at_once(tmp_path):
    # So one more run of the wizard fixes them all.
    raw = one_hitter_sources(tmp_path / "raw").write()
    savant = raw / "savant"
    (savant / "batting-2024.csv").unlink()
    shutil.copy(savant / "baserunning-run-value-2026.csv",
                savant / "baserunning-run-value-2025.csv")

    with pytest.raises(ValueError) as stopped:
        build(raw, tmp_path / "out", clubs=[], rows_json=NO_ROWS, built_at=BUILT_AT,
              pipeline_sha=PIPELINE_SHA)

    assert "savant/batting-2024.csv is missing" in str(stopped.value)
    assert "savant/baserunning-run-value-2025.csv is for 2026, not 2025" in str(stopped.value)


def test_lahman_and_savant_disagreeing_by_more_than_one_stops_the_build(tmp_path):
    sources = (
        one_hitter_sources(tmp_path / "raw")
        .batting("tester01", 2024, G=140, AB=500, HR=20, BB=50, SO=100)
        .savant_batting("tester01", 2024, G=140, AB=500, HR=22, BB=50, SO=100)
    )

    with pytest.raises(ValueError, match=r"2024 Alex Tester \(MLBAM 600001\): HR is 20 in "
                                         r"Lahman, 22 in Savant"):
        build_snapshot(sources, tmp_path / "out")


def test_a_lahman_player_with_11_pa_missing_from_savant_stops_the_build(tmp_path):
    # Savant lists everyone with 10 PA or more, so a missing player means the wrong
    # minimum, as when the first real download kept Savant's default of qualified.
    sources = (
        one_hitter_sources(tmp_path / "raw")
        .person("bench01", "Ben", "Bench")
        .batting("bench01", 2025, G=20, AB=10, BB=1)
    )
    raw = sources.write()
    rewrite_csv(raw / "savant" / "batting-2025.csv",
                lambda header, rows: (header, [r for r in rows if r["player_id"] != "600002"]))

    with pytest.raises(ValueError, match=r"2025 Ben Bench \(MLBAM 600002\): in Lahman with "
                                         r"11 PA, but not in Savant"):
        build(raw, tmp_path / "out", clubs=[], rows_json=NO_ROWS, built_at=BUILT_AT,
              pipeline_sha=PIPELINE_SHA)


def test_a_lahman_player_with_10_pa_may_be_missing_from_savant(tmp_path):
    # Within the tolerance, Savant may count 9 PA, under its minimum of 10.
    sources = (
        one_hitter_sources(tmp_path / "raw")
        .person("bench01", "Ben", "Bench")
        .batting("bench01", 2025, G=20, AB=9, BB=1)
    )
    raw = sources.write()
    rewrite_csv(raw / "savant" / "batting-2025.csv",
                lambda header, rows: (header, [r for r in rows if r["player_id"] != "600002"]))

    _, manifest = build(raw, tmp_path / "out", clubs=[], rows_json=NO_ROWS,
                        built_at=BUILT_AT, pipeline_sha=PIPELINE_SHA)

    # The rest of the league is compared in both seasons, and Alex Tester in 2025.
    assert [s.players_compared for s in manifest.overlap_check.seasons] == [1, 2]


def test_a_lahman_player_the_register_cannot_link_stops_the_build(tmp_path):
    # With no MLBAM ID, their line can't be compared with Savant's.
    sources = (
        one_hitter_sources(tmp_path / "raw")
        .person("unknown01", "Una", "Known", registered=False)
        .batting("unknown01", 2025, G=40, AB=100, BB=10)
    )

    with pytest.raises(ValueError, match=r"2025 Una Known \(Lahman unknown01\): in Lahman with "
                                         r"110 PA, but the register has no MLBAM ID for them"):
        build_snapshot(sources, tmp_path / "out")


def test_a_savant_batter_missing_from_lahman_stops_the_build(tmp_path):
    sources = (
        one_hitter_sources(tmp_path / "raw")
        .savant_batting(800500, 2025, name="Extra, Ed", G=15, AB=40, BB=4)
    )

    with pytest.raises(ValueError, match=r"2025 Ed Extra \(MLBAM 800500\): in Savant, but not "
                                         r"in Lahman"):
        build_snapshot(sources, tmp_path / "out")


def test_lahman_wins_where_the_sources_differ_within_the_tolerance(tmp_path):
    sources = (
        one_hitter_sources(tmp_path / "raw")
        .savant_batting("tester01", 2025, G=150, AB=540, BB=60)
    )

    snapshot = build_snapshot(sources, tmp_path / "out")

    [hitter] = snapshot["hitters"]
    assert [(s["season"], s["pa"], s["bb"]) for s in hitter["seasons"]] == [
        (2025, 601, 61), (2026, 578, 58),
    ]


def test_the_manifest_records_the_overlap_check(tmp_path):
    sources = (
        one_hitter_sources(tmp_path / "raw")
        .person("other01", "Ola", "Other", mlbam_id=700777)
        .batting("other01", 2024, G=100, AB=350, BB=30, SO=80)
        .batting("other01", 2025, G=110, AB=380, BB=33, SO=90)
        .savant_batting("other01", 2025, G=110, AB=380, BB=33, SO=91)
    )
    out_dir = tmp_path / "out"

    build_snapshot(sources, out_dir)

    # The rest of the league is compared too.
    assert written_manifest(out_dir)["overlap_check"] == {
        "tolerance": 1,
        "seasons": [
            {"season": 2024, "players_compared": 2, "differences": []},
            {"season": 2025, "players_compared": 3, "differences": [
                {"mlbam_id": 700777, "name": "Ola Other", "stat": "so", "lahman": 90,
                 "savant": 91},
            ]},
        ],
    }


def test_pa_leaves_out_catchers_interference_which_only_savant_counts(tmp_path):
    # Lahman's PA is AB + BB + HBP + SH + SF. Savant's own PA adds catcher's interference.
    sources = (
        SourceFiles(tmp_path / "raw")
        .person("tester01", "Alex", "Tester")
        .batting("tester01", 2025, G=150, AB=540, BB=61, HBP=3, SH=1, SF=4)
        .savant_batting("tester01", 2025, G=150, AB=540, BB=61, HBP=3, SH=1, SF=4, CI=2)
        .savant_batting("tester01", 2026, G=148, AB=500, BB=50, HBP=5, SH=1, SF=4, CI=1)
    )
    out_dir = tmp_path / "out"

    snapshot = build_snapshot(sources, out_dir)

    [hitter] = snapshot["hitters"]
    assert [(s["season"], s["pa"]) for s in hitter["seasons"]] == [(2025, 609), (2026, 560)]
    assert [s["differences"] for s in written_manifest(out_dir)["overlap_check"]["seasons"]] == [
        [], [],
    ]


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
        .savant_batting("mover01", 2026, G=150, AB=550, BB=50)
    )

    snapshot = build_snapshot(sources, tmp_path / "out")

    [hitter] = snapshot["hitters"]
    assert without(hitter["seasons"][0], "woba") == {
        "season": 2025, "g": 140, "pa": 579, "ab": 520, "r": 0, "h": 140, "doubles": 0,
        "triples": 0, "hr": 21, "rbi": 0, "sb": 0, "cs": 0, "bb": 50, "so": 120, "ibb": 0,
        "hbp": 3, "sh": 1, "sf": 5, "gidp": 0, "source": "lahman",
    }


def test_the_snapshot_covers_2022_to_2026_for_hitters_with_a_2026_line(tmp_path):
    sources = (
        SourceFiles(tmp_path / "raw")
        .person("steady01", "Pat", "Steady")
        .person("retired01", "Lou", "Retired")
        .batting("retired01", 2025, G=120, AB=430, BB=35)
        .appearance("retired01", 2025, G_all=120)
        .savant_batting("steady01", 2026, G=150, AB=520, BB=50)
    )
    for season in range(2021, 2026):
        sources.batting("steady01", season, G=140, AB=500, BB=40)
        sources.appearance("steady01", season, G_all=140)

    snapshot = build_snapshot(sources, tmp_path / "out")

    # The player card shows the last five seasons, so 2021 is left out.
    assert seasons_by_hitter(snapshot) == [(600001, "steady01", [2022, 2023, 2024, 2025, 2026])]
    assert [(h["name"], [s["source"] for s in h["seasons"]]) for h in snapshot["hitters"]] == [
        ("Pat Steady", ["lahman", "lahman", "lahman", "lahman", "savant"]),
    ]
    assert [(league["season"], league["source"]) for league in snapshot["league"]] == [
        (2022, "lahman"), (2023, "lahman"), (2024, "lahman"), (2025, "lahman"), (2026, "savant"),
    ]


def test_a_hitter_who_missed_a_season_has_only_the_seasons_they_played(tmp_path):
    # Out for 2023, as after surgery.
    sources = (
        SourceFiles(tmp_path / "raw")
        .person("injured01", "Ira", "Injured")
        .batting("injured01", 2022, G=140, AB=500, BB=40)
        .batting("injured01", 2024, G=100, AB=360, BB=30)
        .batting("injured01", 2025, G=145, AB=510, BB=45)
        .savant_batting("injured01", 2026, G=150, AB=520, BB=50)
    )

    snapshot = build_snapshot(sources, tmp_path / "out")

    assert seasons_by_hitter(snapshot) == [(600001, "injured01", [2022, 2024, 2025, 2026])]


def test_a_2022_line_changes_neither_the_projection_nor_the_backtest(tmp_path):
    # Marcel projects 2027 from 2024–26, and the backtest projects 2026 from 2023–25, so
    # 2022 is on the player card only.
    def sources(root: Path, *, with_2022: bool) -> SourceFiles:
        files = (SourceFiles(root)
                 .person("veteran01", "Vic", "Veteran", birth_year=1990)
                 .savant_batting("veteran01", 2026, G=150, AB=540, R=80, H=150, doubles=30,
                                 HR=25, BB=60, SO=120))
        for season in (2023, 2024, 2025):
            files.batting("veteran01", season, G=150, AB=550, R=85, H=160, doubles=32, HR=28,
                          BB=65, SO=110)
        if with_2022:
            # Far worse than his seasons since, so it would show wherever it counted.
            files.batting("veteran01", 2022, G=150, AB=550, R=40, H=110, doubles=15, HR=5,
                          BB=30, SO=160)
        return files

    without_2022 = build_snapshot(sources(tmp_path / "raw", with_2022=False), tmp_path / "out")
    with_2022 = build_snapshot(sources(tmp_path / "raw-2022", with_2022=True),
                               tmp_path / "out-2022")

    assert [s["season"] for s in with_2022["hitters"][0]["seasons"]] == [
        2022, 2023, 2024, 2025, 2026]
    assert with_2022["hitters"][0]["projection"] == without_2022["hitters"][0]["projection"]
    assert with_2022["backtest"]["hitters_scored"] == 1
    assert with_2022["backtest"] == without_2022["backtest"]


def test_blank_stats_in_earlier_seasons_do_not_stop_the_build(tmp_path):
    # Lahman leaves stats blank where they weren't recorded, as late as 1954.
    sources = (
        SourceFiles(tmp_path / "raw")
        .person("longtime01", "Old", "Timer")
        .batting("longtime01", 1948, G=150, AB=560, BB=70, IBB="", SF="", GIDP="")
        .batting("longtime01", 2025, G=120, AB=420, BB=40)
        .appearance("longtime01", 1948, G_all=150)
        .appearance("longtime01", 2025, G_all=120)
        .savant_batting("longtime01", 2026, G=100, AB=350, BB=30)
    )

    snapshot = build_snapshot(sources, tmp_path / "out")

    assert seasons_by_hitter(snapshot) == [(600001, "longtime01", [2025, 2026])]


def test_blank_games_in_a_long_retired_players_last_season_do_not_stop_the_build(tmp_path):
    # Lahman's Appearances leaves games blank in places, as late as 1925.
    sources = (
        one_hitter_sources(tmp_path / "raw")
        .person("oldtimer01", "Old", "Timer")
        .appearance("oldtimer01", 1925, G_all="", G_p="")
    )

    snapshot = build_snapshot(sources, tmp_path / "out")

    assert [h["lahman_id"] for h in snapshot["hitters"]] == ["tester01"]


def test_pitchers_are_excluded_when_at_least_half_their_games_in_their_latest_lahman_season_are_pitched(
        tmp_path):
    # Lahman has no 2026 appearances yet, so a player in the 2026 batting file is judged
    # on the latest season Lahman has for them.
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
        sources.savant_batting(player_id, 2026, G=12, AB=25, BB=3)
    # Pitched in 2024, but played the field in 2025.
    sources.person("newbat01", "Test", "newbat01")
    sources.appearance("newbat01", 2024, G_all=50, G_p=50)
    sources.appearance("newbat01", 2025, G_all=80, G_p=0)
    sources.savant_batting("newbat01", 2026, G=90, AB=300, BB=25)

    snapshot = build_snapshot(sources, tmp_path / "out")

    assert sorted(h["lahman_id"] for h in snapshot["hitters"]) == [
        "convert01", "mopup01", "newbat01", "twoway01",
    ]


def test_a_pitcher_whose_latest_lahman_season_is_before_2024_is_excluded(tmp_path):
    # Back in 2026 after missing 2024 and 2025, as after surgery.
    sources = (
        one_hitter_sources(tmp_path / "raw")
        .person("returner01", "Ray", "Turner")
        .appearance("returner01", 2023, G_all=50, G_p=50)
        .savant_batting("returner01", 2026, G=11, AB=12, BB=1)
    )

    snapshot = build_snapshot(sources, tmp_path / "out")

    assert [h["lahman_id"] for h in snapshot["hitters"]] == ["tester01"]


def test_a_player_with_no_appearances_row_is_kept_as_a_hitter(tmp_path):
    # Real 2025 data has players with Batting rows but no Appearances row, one with 591 PA.
    sources = (
        SourceFiles(tmp_path / "raw")
        .person("noapps01", "Nora", "Appless")
        .batting("noapps01", 2025, G=130, AB=480, BB=50)
        .savant_batting("noapps01", 2026, G=120, AB=450, BB=45)
    )

    snapshot = build_snapshot(sources, tmp_path / "out")

    assert [h["lahman_id"] for h in snapshot["hitters"]] == ["noapps01"]


def test_a_lahman_season_without_a_plate_appearance_is_left_out(tmp_path):
    # Pure pinch runners have Batting rows with no PA. Savant lists no one under 10 PA.
    sources = (
        SourceFiles(tmp_path / "raw")
        .person("runner01", "Speedy", "Runner")
        .person("walk01", "Patient", "Walker")
        .batting("runner01", 2025, G=6, R=3, SB=4)
        .batting("walk01", 2025, G=1, BB=1)
        .appearance("runner01", 2025, G_all=6, G_pr=6)
        .appearance("walk01", 2025, G_all=1, G_ph=1)
        .savant_batting("runner01", 2026, G=40, AB=90, BB=8)
        .savant_batting("walk01", 2026, G=30, AB=70, BB=9)
    )

    snapshot = build_snapshot(sources, tmp_path / "out")

    assert seasons_by_hitter(snapshot) == [
        (600001, "runner01", [2026]),
        (600002, "walk01", [2025, 2026]),
    ]


def projection_sources(root: Path) -> SourceFiles:
    """Two 2026 hitters, who make up the whole 2026 league: 1200 PA, 250 H, 40 HR, 200 BB.
    Alex Tester caught every inning of his 150 games."""
    return (
        SourceFiles(root, rest_of_league=False)
        .person("tester01", "Alex", "Tester")
        .savant_batting("tester01", 2026, G=150, AB=500, H=150, HR=30, BB=100)
        .fielding("tester01", 2026, {"C": 150 * 27})
        .person("other01", "Otto", "Other")
        .savant_batting("other01", 2026, G=150, AB=500, H=100, HR=10, BB=100)
    )


def test_each_hitter_is_projected_from_2027_to_2032_against_the_league_average(tmp_path):
    snapshot = build_snapshot(projection_sources(tmp_path / "raw"), tmp_path / "out")

    projection = snapshot["hitters"][0]["projection"]
    # Tester's only season is 2026, with 600 PA, so his weighted PA are 5 x 600 = 3000,
    # and his reliability is 3000 / (3000 + 1200) = 0.71.
    assert projection["reliability"] == 0.71
    # Born in 1998, so 29 in 2027.
    assert [(s["season"], s["age"]) for s in projection["seasons"]] == [
        (2027, 29), (2028, 30), (2029, 31), (2030, 32), (2031, 33), (2032, 34),
    ]
    first, second = projection["seasons"][:2]
    # PA: 0.5 x 600 + 200 = 500.
    # HR: (5 x 30 + 1200 x 40/1200) / 4200 = 190/4200 per PA, x 500 = 22.62.
    # H: (5 x 150 + 1200 x 250/1200) / 4200 = 1000/4200 per PA, x 500 = 119.05.
    # BB: (5 x 100 + 1200 x 200/1200) / 4200 = 700/4200 per PA, x 500 = 83.33.
    # AB: 500 - 83 = 417.
    assert {k: first[k] for k in ("pa", "ab", "h", "hr", "bb", "so")} == {
        "pa": 500, "ab": 417, "h": 119.05, "hr": 22.62, "bb": 83.33, "so": 0,
    }
    # At 30, one year past 29: HR 22.619 x 0.997 = 22.55, with PA held.
    assert (second["pa"], second["hr"]) == (500, 22.55)


def projection_with_a_2025_teammate(root: Path, **games: int) -> dict:
    """Alex Tester's projection, with a teammate who batted in 2025 and played `games`."""
    files = (projection_sources(root / "raw")
             .batting("tester01", 2025, G=150, AB=500, H=150, HR=30, BB=100))
    if games:
        (files.person("mate01", "Mate", "Team")
         .batting("mate01", 2025, G=games["G_all"], AB=60, H=20, HR=10, BB=5)
         .appearance("mate01", 2025, **games))
    snapshot = build_snapshot(files, root / "out")
    [tester] = [h for h in snapshot["hitters"] if h["lahman_id"] == "tester01"]
    return tester["projection"]


def test_pitchers_batting_is_left_out_of_the_league_average(tmp_path):
    # Marcel leaves pitchers out of the league average: players whose games pitched
    # were at least half their games that season.
    alone = projection_with_a_2025_teammate(tmp_path / "a")
    with_pitcher = projection_with_a_2025_teammate(tmp_path / "b", G_all=30, G_p=15)

    assert with_pitcher == alone


def test_a_hitter_who_pitched_in_a_blowout_counts_toward_the_league_average(tmp_path):
    # In 2025, 71 hitters pitched, most of them once, with 12,017 PA between them.
    # Tango's 2012 projections match best with them left in.
    alone = projection_with_a_2025_teammate(tmp_path / "a")
    with_mop_up = projection_with_a_2025_teammate(tmp_path / "b", G_all=30, G_p=1)

    assert with_mop_up != alone


def test_a_hitter_lahman_does_not_have_yet_is_aged_by_the_registers_birth_year(tmp_path):
    sources = (
        projection_sources(tmp_path / "raw")
        .not_in_lahman("Rio", "Rookie", mlbam_id=800123, birth_year=2003)
        .savant_batting(800123, 2026, G=40, AB=120, H=30, BB=10)
    )

    snapshot = build_snapshot(sources, tmp_path / "out")

    [rookie] = [h for h in snapshot["hitters"] if h["mlbam_id"] == 800123]
    assert [s["age"] for s in rookie["projection"]["seasons"]] == [24, 25, 26, 27, 28, 29]


def test_a_hitter_with_no_birth_year_stops_the_build(tmp_path):
    # Marcel can't age them. Every hitter in the real files has one.
    sources = (
        SourceFiles(tmp_path / "raw")
        .person("tester01", "Alex", "Tester", birth_year="")
        .savant_batting("tester01", 2026, G=150, AB=500, BB=50)
        .not_in_lahman("Rio", "Rookie", mlbam_id=800123, birth_year="")
        .savant_batting(800123, 2026, G=40, AB=120, BB=10)
    )

    with pytest.raises(ValueError, match=r"no birth year for these hitters, so Marcel can't "
                                         r"age them: Alex Tester \(MLBAM 600001\), Rio "
                                         r"Rookie \(MLBAM 800123\)"):
        build_snapshot(sources, tmp_path / "out")


def sample_league(root: Path) -> SourceFiles:
    """Two hitters who make up the whole league in 2025 and in 2026. Each season's totals
    make Base Runs come out in round numbers. Nobody batted in 2024.

    In 2026, Sam Slugger caught 756 outs' worth, the league's only catcher, so its innings
    come out round too. That's 28 games' worth in his 142, so he's a DH. Pat Slapper played
    shortstop, 3240 outs' worth in his 138 games."""
    return (
        SourceFiles(root, rest_of_league=False)
        .person("slugger01", "Sam", "Slugger")
        .batting("slugger01", 2025, G=140, AB=470, R=70, H=118, doubles=26, triples=1, HR=28,
                 RBI=85, SB=3, CS=1, BB=68, SO=130, IBB=4, HBP=6, SF=5, GIDP=11)
        .savant_batting("slugger01", 2026, G=142, AB=480, R=62, H=125, doubles=28, triples=2,
                        HR=18, RBI=70, SB=4, CS=1, BB=50, SO=120, IBB=4, HBP=6, SF=4, GIDP=10)
        .fielding("slugger01", 2026, {"C": 756})
        .person("slapper01", "Pat", "Slapper")
        .batting("slapper01", 2025, G=135, AB=435, R=56, H=107, doubles=18, triples=5, HR=8,
                 RBI=40, SB=17, CS=3, BB=35, SO=75, HBP=4, SH=2, SF=2, GIDP=5)
        .savant_batting("slapper01", 2026, G=138, AB=439, R=50, H=114, doubles=20, triples=5,
                        HR=4, RBI=38, SB=16, CS=3, BB=25, SO=70, HBP=4, SH=3, SF=2, GIDP=6)
        .fielding("slapper01", 2026, {"SS": 3240})
    )


def test_each_seasons_woba_weights_come_from_base_runs_fitted_to_its_league(tmp_path):
    snapshot = build_snapshot(sample_league(tmp_path / "raw"), tmp_path / "out")

    # 2026's league: 919 AB, 239 H (162 1B, 48 2B, 7 3B, 22 HR), 112 R, 75 BB (4 of them
    # intentional), 10 HBP, 6 SF, 20 SB, 4 CS and 16 GIDP.
    # Base Runs is A x B / (B + C) + D, with A = H + BB + HBP - HR - IBB/2 = 300
    # baserunners, C = AB - H + CS + GIDP = 700 outs and D = HR = 22. B is fitted to the
    # league's 112 runs: 300 x B / (B + 700) + 22 = 112 makes B = 300. Its published sum,
    # 1.4 TB - 0.6 H - 3 HR + 0.1 (BB + HBP - IBB) + 0.9 (SB - CS - GIDP), is 312.5, so the
    # fitted multiplier is 300 / 312.5 = 0.96, in place of the published 1.1.
    # One more of an event adds a x B/(B+C) + b x AC/(B+C)^2 - c x AB/(B+C)^2 + d runs, where
    # a, b, c and d are what it adds to A, B, C and D: here 0.3a + 0.21b - 0.09c + d.
    # 1B: 0.3 + 0.21 x 0.8 x 0.96 = 0.46128. 2B: b is 2.2 x 0.96, so 0.74352.
    # 3B: b is 3.6 x 0.96, so 1.02576. HR: a is 0, b is 2 x 0.96 and d is 1, so 1.4032.
    # BB and HBP: b is 0.1 x 0.96, so 0.32016. An out: -0.09.
    # Against the average, an out also costs the league's 112 / 700 = 0.16 runs per out,
    # so it's worth -0.25. Relative to an out, then: 1B 0.71128, 2B 0.99352, 3B 1.27576,
    # HR 1.6532, BB and HBP 0.57016. Over the league's 162 1B, 48 2B, 7 3B, 22 HR,
    # 71 unintentional BB and 10 HBP, those come to 254.4. Its 320 times on base
    # (H + BB - IBB + HBP) set the scale, so that league wOBA is league OBP:
    # 320 / 254.4 = 1.2579. Each weight is its run value relative to an out times the scale.
    # League wOBA: the weights over its events, 320.04, / (AB + BB - IBB + SF + HBP) 1006.
    #
    # 2025's league: 905 AB, 225 H (139 1B, 44 2B, 6 3B, 36 HR), 126 R, 103 BB (4 IBB),
    # 10 HBP, 7 SF, 20 SB, 4 CS and 16 GIDP. A, B, C and the multiplier are as in 2026, but
    # D is 36 and runs per out are 126 / 700 = 0.18, so an out is worth -0.27. Relative to
    # an out: 1B 0.73128, 2B 1.01352, 3B 1.29576, HR 1.6732, BB and HBP 0.59016, which come
    # to 278.58 over the league's events. Scale: 334 times on base / 278.58 = 1.1989.
    # League wOBA: 334.075 / 1021.
    assert snapshot["league"] == [
        {"season": 2025, "runs_per_out": 0.18, "woba_scale": 1.199, "woba": 0.327,
         "weights": {"ubb": 0.708, "hbp": 0.708, "singles": 0.877, "doubles": 1.215,
                     "triples": 1.554, "hr": 2.006},
         "source": "lahman"},
        {"season": 2026, "runs_per_out": 0.16, "woba_scale": 1.258, "woba": 0.318,
         "weights": {"ubb": 0.717, "hbp": 0.717, "singles": 0.895, "doubles": 1.25,
                     "triples": 1.605, "hr": 2.079},
         "source": "savant"},
    ]


def test_each_season_line_has_its_woba_by_that_seasons_weights(tmp_path):
    snapshot = build_snapshot(sample_league(tmp_path / "raw"), tmp_path / "out")

    # Sam Slugger's 2025 line from Lahman: 63 1B, 26 2B, 1 3B, 28 HR, 64 unintentional BB and
    # 6 HBP, over AB + BB - IBB + SF + HBP = 470 + 64 + 5 + 6 = 545. By 2025's weights:
    # (63 x .877 + 26 x 1.215 + 1.554 + 28 x 2.006 + 64 x .708 + 6 x .708) / 545
    # = 194.123 / 545 = .356. His 2026 line from Savant, by 2026's weights:
    # (77 x .895 + 28 x 1.25 + 2 x 1.605 + 18 x 2.079 + 46 x .717 + 6 x .717) / 536
    # = 181.831 / 536 = .339.
    # Pat Slapper's sacrifice bunts don't count. 2025: (76 x .877 + 18 x 1.215 + 5 x 1.554
    # + 8 x 2.006 + 35 x .708 + 4 x .708) / 476 = 139.952 / 476 = .294. By 2026's weights,
    # that line would be .301. 2026: (85 x .895 + 20 x 1.25 + 5 x 1.605 + 4 x 2.079
    # + 25 x .717 + 4 x .717) / 470 = 138.209 / 470 = .294.
    assert [(h["name"], [(s["season"], s["woba"]) for s in h["seasons"]])
            for h in snapshot["hitters"]] == [
        ("Sam Slugger", [(2025, 0.356), (2026, 0.339)]),
        ("Pat Slapper", [(2025, 0.294), (2026, 0.294)]),
    ]


def test_every_projected_season_has_its_woba_by_the_latest_seasons_weights(tmp_path):
    # Marcel restates every projection against the latest season's league, 2026's.
    snapshot = build_snapshot(sample_league(tmp_path / "raw"), tmp_path / "out")

    # Sam Slugger's projected 2027 line: 121.96 H, of them 26.85 2B, 2.01 3B and 15.88 HR,
    # so 77.22 1B; 46.43 BB, 3.53 of them intentional; 5.7 HBP; 3.84 SF; and 469 AB.
    # By 2026's weights: (77.22 x .895 + 26.85 x 1.25 + 2.01 x 1.605 + 15.88 x 2.079
    # + 42.9 x .717 + 5.7 x .717) / (469 + 42.9 + 3.84 + 5.7) = 173.7612 / 521.44 = .333.
    # By 2025's, it would be .326. His later seasons, as he ages, are weighed the same way.
    [slugger, _] = snapshot["hitters"]
    assert [(s["season"], s["woba"]) for s in slugger["projection"]["seasons"]] == [
        (2027, 0.333), (2028, 0.332), (2029, 0.331), (2030, 0.328), (2031, 0.324),
        (2032, 0.318),
    ]


def test_the_backtest_scores_2025_repeated_against_2026_weighting_each_hitter_by_2026_pa(
        tmp_path):
    snapshot = build_snapshot(sample_league(tmp_path / "raw"), tmp_path / "out")

    # Each hitter's 2025 wOBA by 2025's weights, against their 2026 wOBA by 2026's, as
    # worked out above: Sam Slugger's .356 against .339, and Pat Slapper's .294 against
    # .294. Weighted by their 2026 PA, 540 and 473, the RMSE is
    # sqrt((540 x .017^2 + 473 x 0^2) / 1013) = .0124.
    backtest = snapshot["backtest"]
    assert (backtest["season"], backtest["min_pa"], backtest["hitters_scored"]) == (2026, 250, 2)
    assert backtest["last_season_repeated"] == 0.0124


def test_the_backtest_projects_2026_with_marcel_from_the_seasons_before_it(tmp_path):
    snapshot = build_snapshot(sample_league(tmp_path / "raw"), tmp_path / "out")

    # Each hitter's only season before 2026 is 2025, weighted 5, against 2025's league:
    # 1027 PA, 225 H (139 1B, 44 2B, 6 3B, 36 HR), 103 BB (4 intentional), 10 HBP, 2 SH
    # and 7 SF. Both are 28 in 2026, so every rate gains 0.6%.
    # Sam Slugger, 549 PA: PA 0.5 x 549 + 200 = 474.5. HR (5 x 28 + 1200 x 36/1027)
    # / (2745 + 1200) x 1.006 x 474.5 = 22.03; likewise 103.2 H, 21.95 2B, 1.45 3B,
    # 55.7 BB (2.99 intentional), 5.04 HBP, 0.28 SH and 4.01 SF, so 474 - 56 - 5 - 4
    # = 409 AB. By 2025's weights, his wOBA is 164.666 / 470.76 = .350.
    # Pat Slapper, 478 PA: PA 439, with 98.16 H, 17.4 2B, 3.94 3B, 10.1 HR, 36.33 BB
    # (0.57 intentional), 3.9 HBP, 1.52 SH, 2.24 SF and 395 AB: 134.117 / 436.9 = .307.
    # Against their 2026 wOBAs, .339 and .294, weighted by their 2026 PA, 540 and 473:
    # sqrt((540 x .011^2 + 473 x .013^2) / 1013) = .0120.
    assert snapshot["backtest"]["marcel"] == 0.012


def test_the_flag_backtest_scores_2025s_flags_against_marcels_2026_projections(tmp_path):
    # Sam Slugger's xwOBA led his wOBA in 2025. Pat Slapper's did only in 2026, which is too
    # late to count.
    sources = (sample_league(tmp_path / "raw")
               .statcast("slugger01", 2025, woba=0.350, xwoba=0.380)
               .statcast("slapper01", 2026, woba=0.290, xwoba=0.330))
    snapshot = build_snapshot(sources, tmp_path / "out")

    # From the backtest above, projected against actual: Sam Slugger's .350 against .339, and
    # Pat Slapper's .307 against .294.
    slugger = {"hitters": 1, "beat_projection": 0, "mean_difference": -0.011}
    assert snapshot["flag_backtest"] == {
        "season": 2026,
        "any_flag": slugger,
        "xwoba_ahead_of_woba": slugger,
        "hard_contact_on_the_ground": {"hitters": 0, "beat_projection": None,
                                       "mean_difference": None},
        "unflagged": {"hitters": 1, "beat_projection": 0, "mean_difference": -0.013},
    }
    assert {h["name"]: [flag["rule"] for flag in h["upside_flags"]]
            for h in snapshot["hitters"]} == {
        "Sam Slugger": [], "Pat Slapper": ["xwoba_ahead_of_woba"],
    }


@pytest.mark.parametrize("pa_2025, pa_2026, counted", [
    (250, 250, 1),
    (249, 250, 0),
    (250, 249, 0),
])
def test_the_flag_backtest_counts_only_regulars_in_both_seasons(tmp_path, pa_2025, pa_2026,
                                                                counted):
    sources = (SourceFiles(tmp_path / "raw")
               .person("tester01", "Alex", "Tester")
               .batting("tester01", 2025, AB=pa_2025 - 20, H=60, BB=20)
               .appearance("tester01", 2025, G_all=80)
               .savant_batting("tester01", 2026, AB=pa_2026 - 20, H=60, BB=20))
    snapshot = build_snapshot(sources, tmp_path / "out")

    assert snapshot["flag_backtest"]["unflagged"]["hitters"] == counted


def test_the_snapshot_has_each_hitters_latest_statcast_season_and_the_thresholds(tmp_path):
    sources = (sample_league(tmp_path / "raw")
               .statcast("slugger01", 2025, avg_swing_speed=70.5)
               .statcast("slugger01", 2026, avg_swing_speed=74.5, oz_swing_percent=None))
    snapshot = build_snapshot(sources, tmp_path / "out")

    [slugger] = [h for h in snapshot["hitters"] if h["name"] == "Sam Slugger"]
    assert {key: slugger["statcast"][key] for key in ("season", "bat_speed", "chase_pct")} == {
        "season": 2026, "bat_speed": 74.5, "chase_pct": None,
    }
    assert snapshot["upside_flag_thresholds"] == {
        "min_pa": 250, "xwoba_lead": 0.03, "hard_hit_pct": 45, "gb_pct": 48,
    }


def test_the_backtests_marcel_takes_2025s_league_from_savant_as_the_boards_takes_2026s(
        tmp_path):
    # The board's projections take 2026's league from everyone in Savant's batting file,
    # pitchers included, because Lahman has no 2026 appearances yet. So the backtest's
    # Marcel takes 2025's league, and its weights, from Savant's 2025 file. Marcel as
    # published takes 2025's league from Lahman, without that season's pitchers.
    def backtest_with_a_2025_batter(root: Path, **games: int) -> dict:
        """The backtest, with a player who batted in 2025 and played `games`."""
        sources = (
            sample_league(root / "raw")
            .person("hurler01", "Hal", "Hurler")
            .batting("hurler01", 2025, G=30, AB=60, H=5, SO=30)
            .appearance("hurler01", 2025, G_all=30, **games)
        )
        return build_snapshot(sources, root / "out")["backtest"]

    pitched = backtest_with_a_2025_batter(tmp_path / "pitched", G_p=30)
    batted = backtest_with_a_2025_batter(tmp_path / "batted", G_p=0)

    # Without him, 2025's league is the one worked out above.
    assert pitched["marcel_as_published"] == 0.012
    # Savant's file counts him whether he pitched or not, so the board's Marcel is what
    # Marcel as published would be if he hadn't.
    assert pitched["marcel"] == batted["marcel_as_published"] != 0.012


def test_the_backtest_scores_the_2023_to_2025_lines_added_together(tmp_path):
    # The unweighted 2023-25 average: every season counts the same, with no regression
    # or aging, so each season counts by its PA.
    sources = (
        sample_league(tmp_path / "raw")
        .batting("slugger01", 2023, G=20, R=1, AB=40, H=2, SO=20)
        .batting("slugger01", 2024, G=150, AB=500, R=80, H=130, doubles=25, triples=2, HR=30,
                 BB=60, IBB=5, HBP=5, SF=5, SO=140)
    )

    backtest = build_snapshot(sources, tmp_path / "out")["backtest"]

    # Sam Slugger's 2023-25 lines, 40 + 570 + 549 PA, add up to 1010 AB, 250 H (138 1B,
    # 51 2B, 3 3B, 58 HR), 128 BB (9 intentional), 11 HBP and 10 SF. By 2025's weights:
    # (138 x .877 + 51 x 1.215 + 3 x 1.554 + 58 x 2.006 + 119 x .708 + 11 x .708)
    # / (1010 + 119 + 10 + 11) = 396.041 / 1150 = .344, against .339 in 2026. Averaging
    # his three wOBAs instead would give his 40 PA in 2023, at .044, a third of the say.
    # Pat Slapper's only season is 2025's .294, against .294. Weighted by 2026 PA:
    # sqrt(540 x .005^2 / 1013) = .0037.
    assert backtest["three_season_average"] == 0.0037


def test_the_backtest_scores_hitters_with_250_pa_in_2026_whom_every_method_can_project(
        tmp_path):
    # 250 PA is the pool rules' minimum. Every method needs a season from 2023-25, and
    # 2025 repeated needs 2025's, so hitters without them are left out and counted.
    sources = (
        sample_league(tmp_path / "raw")
        .person("edge01", "Eddie", "Edge")
        .batting("edge01", 2025, G=90, AB=300)
        .savant_batting("edge01", 2026, G=80, AB=250)
        .person("short01", "Shorty", "Short")
        .batting("short01", 2025, G=90, AB=300)
        .savant_batting("short01", 2026, G=80, AB=249)
        .person("returner01", "Ray", "Returner")
        .batting("returner01", 2024, G=120, AB=400, R=50, H=100, HR=10, BB=40)
        .savant_batting("returner01", 2026, G=90, AB=300)
        .person("comeback01", "Cal", "Comeback")
        # He's 2022's whole league, which the snapshot covers, so his line fits Base Runs.
        .batting("comeback01", 2022, G=120, AB=400, R=50, H=100, HR=10, BB=40)
        .savant_batting("comeback01", 2026, G=90, AB=300)
        .not_in_lahman("Rio", "Rookie", mlbam_id=800123)
        .savant_batting(800123, 2026, G=90, AB=300)
    )

    backtest = build_snapshot(sources, tmp_path / "out")["backtest"]

    # Sam Slugger, Pat Slapper and Eddie Edge, with exactly 250. Shorty Short's 249
    # aren't enough to be in the sample at all.
    assert backtest["hitters_scored"] == 3
    # Cal Comeback last played in 2022, and Rio Rookie debuted in 2026. Ray Returner
    # missed 2025.
    assert backtest["left_out"] == {"no_seasons_before": 2, "no_last_season": 1}


def position_in_2026(root: Path, *, games: int = 150, outs: dict[str, int] | None = None,
                     pitched: int = 0) -> str:
    """The position of a hitter who played `games` in 2026, with `outs` at each position
    in Savant's fielding file, or no row in it at all."""
    sources = (SourceFiles(root / "raw")
               .person("fielder01", "Field", "Er")
               .savant_batting("fielder01", 2026, G=games, AB=500, BB=50))
    if outs is None:
        sources.never_fielded("fielder01", 2026)
    else:
        sources.fielding("fielder01", 2026, outs, pitched=pitched)
    [hitter] = build_snapshot(sources, root / "out")["hitters"]
    return hitter["position"]


def test_a_hitters_position_is_where_they_got_the_most_outs_in_the_field_in_2026(tmp_path):
    assert position_in_2026(tmp_path, outs={"2B": 600, "SS": 3000, "3B": 200}) == "SS"


def test_a_hitter_whose_outs_in_the_field_come_to_under_half_their_games_is_a_dh(tmp_path):
    # Savant has no DH games, so time at DH is the games a hitter didn't spend in the
    # field. A game in the field is 27 outs, so 150 games' half is 75 x 27 = 2025 outs,
    # wherever they were got.
    assert position_in_2026(tmp_path / "half", games=150,
                            outs={"1B": 1500, "LF": 525}) == "1B"
    assert position_in_2026(tmp_path / "under", games=150,
                            outs={"1B": 1500, "LF": 524}) == "DH"


def test_a_hitter_missing_from_the_fielding_file_is_a_dh(tmp_path):
    # Savant leaves out hitters who never took the field: in 2026, Ohtani, Ozuna and
    # Yandy Díaz among those with 250 PA.
    assert position_in_2026(tmp_path, outs=None) == "DH"


def test_outs_a_hitter_got_while_pitching_are_not_time_in_the_field(tmp_path):
    # Savant's outs_total counts them, as it does for a hitter who pitched in a
    # blowout, so only the outs at each position count.
    assert position_in_2026(tmp_path, games=150, outs={"1B": 1500}, pitched=600) == "DH"


def test_a_tie_between_positions_goes_to_the_one_first_in_the_scorers_order(tmp_path):
    # C, 1B, 2B, 3B, SS, LF, CF, RF: the scorer's numbers 2 to 9.
    assert position_in_2026(tmp_path, outs={"RF": 2000, "2B": 2000, "LF": 2000}) == "2B"


def test_a_hitters_team_is_the_one_savants_2026_baserunning_file_lists_them_under(tmp_path):
    # Savant lists a hitter traded during a season under the last team he batted for: in
    # 2026, Adley Rutschman under BOS, not BAL.
    sources = (one_hitter_sources(tmp_path / "raw")
               .played_for("tester01", 2025, "BOS")
               .played_for("tester01", 2026, "LAD"))

    [hitter] = build_snapshot(sources, tmp_path / "out")["hitters"]

    assert hitter["team"] == "LAD"


def test_a_hitter_missing_from_the_2026_baserunning_file_has_no_team(tmp_path):
    # Savant leaves out a hitter who never had a chance to run: in 2026, 28 of the 630,
    # none with more than 52 PA. A team from another season isn't theirs in 2026.
    sources = (one_hitter_sources(tmp_path / "raw")
               .played_for("tester01", 2025, "BOS")
               .never_ran("tester01", 2026))

    [hitter] = build_snapshot(sources, tmp_path / "out")["hitters"]

    assert hitter["team"] is None


def test_projected_war_shares_2026s_runs_per_win_replacement_level_and_positional_adjustments(
        tmp_path):
    snapshot = build_snapshot(sample_league(tmp_path / "raw"), tmp_path / "out")

    # 2026's league scored 112 runs. There's always one catcher on the field, so its
    # innings are its catchers' outs over 3: Sam Slugger's 756, so 252. That's
    # 9 x 112 / 252 = 4.0 runs per nine innings, and Tango's runs per win are
    # 1.5 x 4.0 + 3 = 9.0. The standard positional adjustments are per full season of
    # 1458 innings, 162 games of 9. In it, one of the 9 lineup spots gets
    # 1458 x 1013 PA / 252 innings / 9 = 651.2 PA, and its fielders get 1458 x 3 = 4374
    # outs.
    # Fielding is regressed toward average by adding half a full season of average
    # fielding, 2187 outs, at the latest season's weight in Marcel, 5: 10935 weighted outs.
    # Baserunning gets Marcel's own 1200 weighted PA. No catcher framed before ABS, so
    # framing from before it counts in full.
    assert snapshot["war_inputs"] == {
        "runs_per_nine_innings": 4.0,
        "runs_per_win": 9.0,
        "full_season_pa": 651.2,
        "full_season_outs": 4374,
        "fielding_regression_outs": 10935,
        "baserunning_regression_pa": 1200,
        "pre_abs_framing_factor": 1,
        "replacement_runs_per_600_pa": 20,
        "positional_adjustments": [
            {"position": "C", "runs": 12.5}, {"position": "1B", "runs": -12.5},
            {"position": "2B", "runs": 2.5}, {"position": "3B", "runs": 2.5},
            {"position": "SS", "runs": 7.5}, {"position": "LF", "runs": -7.5},
            {"position": "CF", "runs": 2.5}, {"position": "RF", "runs": -7.5},
            {"position": "DH", "runs": -17.5},
        ],
    }


def test_with_no_spread_in_catchers_framing_before_abs_the_framing_factor_is_1(tmp_path):
    # Nobody batted in 2024, and nobody caught in 2025, so no catcher framed before the ABS
    # challenge system. There's no spread for ABS to have shrunk, so the factor framing
    # from before it is scaled by is 1.
    snapshot = build_snapshot(sample_league(tmp_path / "raw"), tmp_path / "out")

    assert snapshot["war_inputs"]["pre_abs_framing_factor"] == 1


# A season at the plate for leagues a test makes up: Pat Slapper's 2025.
SEASON_AT_THE_PLATE = {"G": 135, "AB": 435, "R": 56, "H": 107, "doubles": 18, "triples": 5,
                       "HR": 8, "RBI": 40, "SB": 17, "CS": 3, "BB": 35, "SO": 75, "HBP": 4,
                       "SH": 2, "SF": 2, "GIDP": 5}


def bats(sources: SourceFiles, player_id: str, seasons: Iterable[int]) -> SourceFiles:
    """The player had a season at the plate in each of `seasons`: from Lahman before 2026,
    and from Savant in it."""
    for season in seasons:
        if season < 2026:
            sources.batting(player_id, season, **SEASON_AT_THE_PLATE)
        else:
            sources.savant_batting(player_id, season, **SEASON_AT_THE_PLATE)
    return sources


def league_of_catchers(root: Path, framing: dict[int, list[float]]) -> SourceFiles:
    """The whole league in 2024-26. Each season has a catcher for each of its framing runs
    in `framing`, with 3000 outs at catcher, and a shortstop with 3000 at short, who didn't
    catch. Each batted in that season only."""
    sources = SourceFiles(root, rest_of_league=False)
    for season, framing_runs in framing.items():
        for n, runs in enumerate(framing_runs, start=1):
            catcher = f"catch{season}{n}"
            bats(sources.person(catcher, "Catcher", f"{season}-{n}"), catcher, [season])
            sources.fielding(catcher, season, {"C": 3000}, framing=runs)
        shortstop = f"short{season}"
        bats(sources.person(shortstop, "Shortstop", str(season)), shortstop, [season])
        sources.fielding(shortstop, season, {"SS": 3000})
    return sources


def test_framing_before_abs_is_scaled_by_how_much_less_catchers_framing_spread_since(tmp_path):
    sources = league_of_catchers(tmp_path / "raw",
                                 {2024: [7.0, -7.0], 2025: [1.0, -1.0], 2026: [4.49, -2.49]})

    snapshot = build_snapshot(sources, tmp_path / "out")

    # Before the ABS challenge system, 2024's and 2025's catchers are pooled: 7, -7, 1 and
    # -1 runs of framing, whose mean is 0. Their population standard deviation is
    # sqrt((49 + 49 + 1 + 1) / 4) = 5. Since ABS, 2026's framed 4.49 and -2.49, whose mean
    # is 1, so each is 3.49 from it: a standard deviation of 3.49. The shortstops didn't
    # catch, so they're no part of either. A run of framing before ABS counts for
    # 3.49 / 5 = .698 of one, which is .70 to two decimals.
    assert snapshot["war_inputs"]["pre_abs_framing_factor"] == 0.7


def catchers_fielding(sources: SourceFiles, fielding: dict[int, tuple[float, float]]) -> float:
    """A full season of the fielding of Cal Catcher, who batted and caught 3000 outs in each
    season of `fielding`, with his Fielding Run Value and the framing runs it includes."""
    bats(sources.person("catcher01", "Cal", "Catcher"), "catcher01", fielding)
    for season, (runs, framing) in fielding.items():
        sources.fielding("catcher01", season, {"C": 3000}, runs=runs, framing=framing)
    snapshot = build_snapshot(sources, sources.root.parent / "out")
    [hitter] = [h for h in snapshot["hitters"] if h["name"] == "Cal Catcher"]
    return hitter["projection"]["fielding_runs_per_full_season"]


def test_a_catchers_framing_before_abs_counts_for_the_factor_in_his_fielding(tmp_path):
    # Cal Catcher framed 6 runs in 2024 and 6 in 2025, and none in 2026. With the other
    # catchers, framing before ABS was 6, 6, -6, -6, 0 and 0, a standard deviation of
    # sqrt(4 x 36 / 6) = sqrt(24). Since ABS it was 0, 3 and -3, sqrt(18 / 3) = sqrt(6).
    # So a run of framing before ABS counts for sqrt(6) / sqrt(24) = .5 of one.
    league = league_of_catchers(tmp_path / "raw",
                                {2024: [-6.0, 0.0], 2025: [-6.0, 0.0], 2026: [3.0, -3.0]})

    # His Fielding Run Value was 8.0 in 2024 and 4.0 in 2025, with those 6 runs of framing
    # in each. Half of each is left out: 8.0 - (1 - .5) x 6 = 5.0 and 4.0 - 3 = 1.0. 2026's
    # 1.0 counts as it is. Weighted as Marcel weighs PA, 5 x 1.0 + 4 x 1.0 + 3 x 5.0 = 24
    # runs over (5 + 4 + 3) x 3000 + 10935 = 46935 outs, x 4374 a full season = 2.2 runs.
    # Unscaled, 5 x 1.0 + 4 x 4.0 + 3 x 8.0 = 45 runs would make 4.2.
    assert catchers_fielding(league, {2024: (8.0, 6.0), 2025: (4.0, 6.0),
                                      2026: (1.0, 0.0)}) == 2.2


def test_a_catchers_framing_since_abs_counts_in_full(tmp_path):
    # Framing before ABS was 6 and -6, a standard deviation of 6. Since ABS it was Cal
    # Catcher's 3 and another catcher's -3, a standard deviation of 3, so the factor is .5.
    league = league_of_catchers(tmp_path / "raw", {2024: [6.0, -6.0], 2026: [-3.0]})

    # Cal Catcher only played in 2026, and his 4.0 runs count in full, framing and all:
    # 5 x 4.0 = 20 runs over 5 x 3000 + 10935 = 25935 outs, x 4374 = 3.4 runs. With his
    # framing scaled, 5 x (4.0 - .5 x 3) = 12.5 runs would make 2.1.
    assert catchers_fielding(league, {2026: (4.0, 3.0)}) == 3.4


def test_framing_before_abs_is_scaled_by_the_factor_as_the_snapshot_stores_it(tmp_path):
    # Cal Catcher framed 7 runs in 2024 and 4.49 in 2026. With the other catchers, framing
    # before ABS was 7, -7, 1 and -1, a standard deviation of 5, and since, 4.49 and -2.49,
    # a standard deviation of 3.49. The factor is .698, stored as .70, so the stored value
    # can be checked by hand.
    league = league_of_catchers(tmp_path / "raw",
                                {2024: [-7.0], 2025: [1.0, -1.0], 2026: [-2.49]})

    # His 2024 Fielding Run Value of 0.61 leaves out (1 - .70) x 7 = 2.1 runs of framing,
    # so it counts as -1.49. 5 x 4.49 + 3 x -1.49 = 17.98 runs over (5 + 3) x 3000 + 10935 =
    # 34935 outs, x 4374 = 2.251, which is 2.3. Scaled by .698 instead, 2.114 runs left out
    # would make 17.938 runs and 2.246, which is 2.2.
    assert catchers_fielding(league, {2024: (0.61, 7.0), 2026: (4.49, 4.49)}) == 2.3


def test_a_fielder_who_did_not_catch_keeps_his_fielding_from_before_abs_in_full(tmp_path):
    # Framing before ABS was 6 and -6, and since, 3 and -3, so the factor is .5.
    sources = league_of_catchers(tmp_path / "raw", {2024: [6.0, -6.0], 2026: [3.0, -3.0]})
    bats(sources.person("short01", "Sid", "Short"), "short01", [2024, 2026])
    sources.fielding("short01", 2024, {"SS": 3000}, runs=6.0)
    sources.fielding("short01", 2026, {"SS": 3000}, runs=2.0)

    snapshot = build_snapshot(sources, tmp_path / "out")

    # Sid Short played shortstop, so none of his Fielding Run Value is framing, and 2024's
    # 6.0 runs count in full: 5 x 2.0 + 3 x 6.0 = 28 runs over (5 + 3) x 3000 + 10935 =
    # 34935 outs, x 4374 = 3.5 runs. Were his 2024 scaled, 5 x 2.0 + 3 x 3.0 = 19 runs
    # would make 2.4.
    [short] = [h for h in snapshot["hitters"] if h["name"] == "Sid Short"]
    assert short["projection"]["fielding_runs_per_full_season"] == 3.5


def test_projected_war_adds_batting_positional_and_replacement_runs_and_converts_them_to_wins(
        tmp_path):
    snapshot = build_snapshot(sample_league(tmp_path / "raw"), tmp_path / "out")

    # Every projected season is weighed against 2026's league, as its wOBA is: league wOBA
    # .318, wOBA scale 1.258, 9.0 runs per win and a 651.2 PA full season, worked out above.
    # Sam Slugger is a DH, and his PA are 524.9 every season.
    # Batting runs are his wOBA's runs above the league's: (wOBA - .318) / 1.258 times the
    # PA wOBA counts, AB + BB - IBB + SF + HBP. 2027: (.333 - .318) / 1.258 x
    # (469 + 46.43 - 3.53 + 3.84 + 5.7) = .015 / 1.258 x 521.44 = 6.2. As he ages, his wOBA
    # falls: .332 over 521.28 in 2028 makes 5.8, then .331 over 520.96 makes 5.4, .328 over
    # 520.51 makes 4.1, .324 over 520.88 makes 2.5, and 2032's .318 makes 0.
    # Positional runs: DH's -17.5 a full season, x 524.9 / 651.2 = -14.1.
    # Replacement runs: 20 per 600 PA, x 524.9 / 600 = 17.5.
    # Projected WAR (approx.): 2027's 6.2 - 14.1 + 17.5 = 9.6 runs, / 9.0 = 1.1 wins.
    # Then 9.2, 8.8, 7.5, 5.9 and 3.4 runs make 1.0, 1.0, 0.8, 0.7 and 0.4.
    # Pat Slapper is a shortstop, with 484.3 PA. 2027: (.301 - .318) / 1.258 x 481.03 = -6.5
    # batting runs, 7.5 x 484.3 / 651.2 = 5.6 positional runs and 20 x 484.3 / 600 = 16.1
    # replacement runs: 15.2 runs, / 9.0 = 1.7 wins.
    slugger, slapper = snapshot["hitters"]
    runs_and_war = ("batting_runs", "positional_runs", "replacement_runs", "war")
    assert [(s["season"], *(s[k] for k in runs_and_war)) for s in slugger["projection"]["seasons"]] == [
        (2027, 6.2, -14.1, 17.5, 1.1),
        (2028, 5.8, -14.1, 17.5, 1.0),
        (2029, 5.4, -14.1, 17.5, 1.0),
        (2030, 4.1, -14.1, 17.5, 0.8),
        (2031, 2.5, -14.1, 17.5, 0.7),
        (2032, 0, -14.1, 17.5, 0.4),
    ]
    assert tuple(slapper["projection"]["seasons"][0][k] for k in runs_and_war) == (-6.5, 5.6, 16.1, 1.7)


def test_a_fielders_fielding_run_value_is_regressed_toward_average_and_added_to_projected_war(
        tmp_path):
    sources = sample_league(tmp_path / "raw").fielding("slapper01", 2026, {"SS": 3240}, runs=6.0)

    snapshot = build_snapshot(sources, tmp_path / "out")

    # Pat Slapper saved 6.0 runs at shortstop in 2026, in 3240 outs. As in Marcel, 2026
    # weighs 5, and average fielding is added in: half a full season of 1458 innings,
    # 2187 outs, at 2026's weight, so 10935 weighted outs of 0 runs. 5 x 6.0 runs over
    # 5 x 3240 + 10935 = 27135 outs is .0011056 runs an out. A full season's 4374 outs
    # make that 4.8 runs.
    # Each projected season gets the share of it that his 484.3 PA make of a 651.2 PA
    # full season, as for his positional adjustment: 4.8 x 484.3 / 651.2 = 3.6 runs.
    # His glove isn't aged, so every season gets the same.
    # 2027's Projected WAR (approx.): -6.5 batting + 5.6 positional + 3.6 fielding + 16.1
    # replacement = 18.8 runs, / 9.0 = 2.1 wins.
    _, slapper = snapshot["hitters"]
    assert slapper["projection"]["fielding_runs_per_full_season"] == 4.8
    assert [s["fielding_runs"] for s in slapper["projection"]["seasons"]] == [3.6] * 6
    assert slapper["projection"]["seasons"][0]["war"] == 2.1


def fielding_per_full_season(root: Path,
                             fielding: dict[int, tuple[int, float | None] | None]) -> float:
    """A full season of the fielding of a second baseman who batted in 2024-26, with his
    outs at second and Fielding Run Value in each season of `fielding`, or no row in that
    season's fielding file at all."""
    sources = SourceFiles(root / "raw").person("fielder01", "Field", "Er")
    for season in (2024, 2025):
        sources.batting("fielder01", season, G=150, AB=500, BB=50)
    sources.savant_batting("fielder01", 2026, G=150, AB=500, BB=50)
    for season, row in fielding.items():
        if row is None:
            sources.never_fielded("fielder01", season)
        else:
            outs, runs = row
            sources.fielding("fielder01", season, {"2B": outs}, runs=runs)
    [hitter] = build_snapshot(sources, root / "out")["hitters"]
    return hitter["projection"]["fielding_runs_per_full_season"]


def test_each_seasons_fielding_is_weighted_as_marcel_weighs_pa(tmp_path):
    # 2026, 2025 and 2024 weigh 5, 4 and 3. Runs: 5 x 3.0 + 4 x 9.0 + 3 x -3.0 = 42.
    # Outs: (5 + 4 + 3) x 3000 = 36000, and 10935 of average fielding make 46935.
    # 42 / 46935 runs an out, x 4374 outs a full season = 3.9 runs.
    assert fielding_per_full_season(tmp_path, {2026: (3000, 3.0), 2025: (3000, 9.0),
                                               2024: (3000, -3.0)}) == 3.9


def test_a_season_without_a_fielding_row_counts_as_no_outs(tmp_path):
    # He batted in 2025 but never took the field, so 2025 adds nothing to his fielding,
    # and average fielding weighs more: 5 x 3.0 + 3 x -3.0 = 6 runs over
    # 5 x 3000 + 3 x 3000 + 10935 = 34935 outs, x 4374 = 0.8 runs.
    assert fielding_per_full_season(tmp_path, {2026: (3000, 3.0), 2025: None,
                                               2024: (3000, -3.0)}) == 0.8


def test_a_blank_fielding_run_value_counts_as_no_runs_over_its_outs(tmp_path):
    # Savant leaves some fielders' Fielding Run Value blank: in the real files, five
    # fielders with 3 to 6 outs. A blank 2025 adds its outs but no runs: 5 x 3.0 = 15 runs
    # over 5 x 3000 + 4 x 3000 + 10935 = 37935 outs, x 4374 = 1.7 runs.
    assert fielding_per_full_season(tmp_path, {2026: (3000, 3.0), 2025: (3000, None)}) == 1.7


def test_a_dh_gets_no_fielding_runs_even_for_time_in_the_field(tmp_path):
    # Sam Slugger caught 756 outs' worth in 2026, too few of his games to be more than a
    # DH. All his PA count at DH, whose adjustment already allows for no glove, so the
    # 5.0 runs he saved there count for nothing.
    sources = sample_league(tmp_path / "raw").fielding("slugger01", 2026, {"C": 756}, runs=5.0)

    snapshot = build_snapshot(sources, tmp_path / "out")

    slugger, _ = snapshot["hitters"]
    assert slugger["position"] == "DH"
    assert slugger["projection"]["fielding_runs_per_full_season"] == 0
    assert {s["fielding_runs"] for s in slugger["projection"]["seasons"]} == {0}
    # 2027's Projected WAR (approx.) is still 1.1, as without fielding.
    assert slugger["projection"]["seasons"][0]["war"] == 1.1


def test_a_hitters_baserunning_run_value_is_regressed_toward_average_and_added_to_projected_war(
        tmp_path):
    sources = (sample_league(tmp_path / "raw")
               .baserunning("slapper01", 2025, 2.0)
               .baserunning("slapper01", 2026, 3.0))

    snapshot = build_snapshot(sources, tmp_path / "out")

    # Pat Slapper's baserunning was worth 2.0 runs in 2025, in 478 PA, and 3.0 in 2026,
    # in 473. Weighted as Marcel weighs them, with Marcel's 1200 PA of average baserunning
    # added in: 5 x 3.0 + 4 x 2.0 = 23 runs over 5 x 473 + 4 x 478 + 1200 = 5477 PA is
    # .0041994 runs a PA. A full season's 651.2 PA make that 2.7 runs.
    # Each projected season gets the share his 484.3 PA make of a full season:
    # 2.7 x 484.3 / 651.2 = 2.0 runs. His legs aren't aged, so every season gets the same.
    # 2027's Projected WAR (approx.): -6.5 batting + 5.6 positional + 2.0 baserunning + 16.1
    # replacement = 17.2 runs, / 9.0 = 1.9 wins.
    _, slapper = snapshot["hitters"]
    assert slapper["projection"]["baserunning_runs_per_full_season"] == 2.7
    assert [s["baserunning_runs"] for s in slapper["projection"]["seasons"]] == [2.0] * 6
    assert slapper["projection"]["seasons"][0]["war"] == 1.9


def test_a_season_without_a_baserunning_row_counts_as_no_runs_over_its_pa(tmp_path):
    sources = (sample_league(tmp_path / "raw")
               .never_ran("slugger01", 2025)
               .baserunning("slugger01", 2026, 4.0))

    snapshot = build_snapshot(sources, tmp_path / "out")

    # Sam Slugger is missing from 2025's baserunning file, so his 549 PA in it add no runs:
    # 5 x 4.0 = 20 runs over 5 x 540 + 4 x 549 + 1200 = 6096 PA, x 651.2 = 2.1 runs.
    # He's a DH, and DHs run the bases too: 2.1 x 524.9 / 651.2 = 1.7 runs a season.
    # 2027's Projected WAR (approx.): 9.6 runs as before + 1.7 = 11.3, / 9.0 = 1.3 wins.
    slugger, _ = snapshot["hitters"]
    assert slugger["projection"]["baserunning_runs_per_full_season"] == 2.1
    assert slugger["projection"]["seasons"][0]["baserunning_runs"] == 1.7
    assert slugger["projection"]["seasons"][0]["war"] == 1.3


def test_source_files_that_start_with_a_byte_order_mark_are_read_correctly(tmp_path):
    sources = one_hitter_sources(tmp_path / "raw", byte_order_mark=True)

    snapshot = build_snapshot(sources, tmp_path / "out")

    assert [(h["lahman_id"], h["name"]) for h in snapshot["hitters"]] == [
        ("tester01", "Alex Tester"),
    ]


def test_the_snapshot_records_its_schema_version(one_hitter_build):
    snapshot, _ = one_hitter_build

    assert snapshot["schema_version"] == 16


def test_the_snapshot_records_when_it_was_built(tmp_path):
    snapshot = build_snapshot(one_hitter_sources(tmp_path / "raw"), tmp_path / "out",
                              built_at=datetime(2026, 11, 30, 8, 15, 0, tzinfo=UTC))

    assert snapshot["built_at"] == "2026-11-30T08:15:00Z"


def test_the_snapshot_records_the_season_savant_fills_as_its_season(tmp_path):
    snapshot = build_snapshot(one_hitter_sources(tmp_path / "raw"), tmp_path / "out")

    assert snapshot["season"] == 2026


def test_hitters_are_listed_by_mlbam_id_whatever_order_the_sources_use(tmp_path):
    sources = SourceFiles(tmp_path / "raw")
    for player_id, mlbam_id in [("alpha01", 700300), ("zeta01", 700100), ("mid01", 700200)]:
        sources.person(player_id, "Test", player_id, mlbam_id=mlbam_id)
        sources.savant_batting(player_id, 2026, G=100, AB=350, BB=30)

    snapshot = build_snapshot(sources, tmp_path / "out")

    assert [h["mlbam_id"] for h in snapshot["hitters"]] == [700100, 700200, 700300]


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
    savant_files = sorted(f"savant/{p.name}" for p in (raw / "savant").iterdir())
    assert len(savant_files) == 12, "four exports for each of three seasons"
    out_dir = tmp_path / "out"

    build(raw, out_dir, clubs=[], rows_json=NO_ROWS, built_at=BUILT_AT, pipeline_sha=PIPELINE_SHA)

    checksums = written_manifest(out_dir)["source_sha256"]
    assert list(checksums) == [
        *register_files, "lahman/Appearances.csv", "lahman/Batting.csv", "lahman/People.csv",
        *savant_files,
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
        "snapshot_schema_version": 16,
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

    assert not schema.is_valid({**snapshot, "schema_version": 6})


def test_the_written_schema_rejects_a_snapshot_with_no_version(one_hitter_build):
    snapshot, schema = one_hitter_build
    unversioned = {k: v for k, v in snapshot.items() if k != "schema_version"}

    assert not schema.is_valid(unversioned)


# Fields derived from MLBAM data are marked © MLBAM in the schema and excluded from the
# snapshot's CC BY-SA 3.0 license (ADR-0005). A mark on a field, row or model covers
# everything inside it.
MLBAM_COPYRIGHT = "© MLBAM"


def mlbam_marked(schema: dict, snapshot: dict) -> set[tuple]:
    """The path of every value in `snapshot` that `schema` marks © MLBAM."""
    marked: set[tuple] = set()

    def branch_for(value, branches: list[dict]) -> dict:
        [branch] = [b for b in branches
                    if Draft202012Validator({"$defs": schema["$defs"], **b}).is_valid(value)]
        return branch

    def walk(node: dict, value, path: tuple, in_mark: bool) -> None:
        in_mark = in_mark or node.get("x-copyright") == MLBAM_COPYRIGHT
        if "$ref" in node:
            walk(schema["$defs"][node["$ref"].removeprefix("#/$defs/")], value, path, in_mark)
        elif branches := node.get("anyOf") or node.get("oneOf"):
            walk(branch_for(value, branches), value, path, in_mark)
        elif isinstance(value, dict):
            for key, item in value.items():
                walk(node["properties"][key], item, (*path, key), in_mark)
        elif isinstance(value, list):
            for index, item in enumerate(value):
                walk(node["items"], item, (*path, index), in_mark)
        elif in_mark:
            marked.add(path)

    walk(schema, snapshot, (), False)
    return marked


def leaves(value, path: tuple = ()) -> dict[tuple, object]:
    """Every value in a written snapshot that isn't an object or a list, by its path."""
    if isinstance(value, dict):
        return {p: v for key, item in value.items() for p, v in leaves(item, (*path, key)).items()}
    if isinstance(value, list):
        return {p: v for i, item in enumerate(value) for p, v in leaves(item, (*path, i)).items()}
    return {path: value}


def where(path: tuple) -> str:
    """A path as the field it's in, without list positions: hitters[].position."""
    return "".join("[]" if isinstance(step, int) else f".{step}" for step in path).lstrip(".")


def part(path: tuple) -> str:
    """The part of the snapshot a path is in: a top-level field, or a hitter's field."""
    return where(path[:3] if path[0] == "hitters" else path[:1])


def build_from(raw: Path, out_dir: Path) -> dict:
    """The snapshot built from source files already written to `raw`."""
    build(raw, out_dir, clubs=[], rows_json=NO_ROWS, built_at=BUILT_AT, pipeline_sha=PIPELINE_SHA)
    return json.loads((out_dir / "snapshot.json").read_text())


def savant_fed_sources(root: Path) -> SourceFiles:
    """A shortstop with Lahman lines for 2023–25 and Savant's for 2026, and fielding and
    baserunning in every season Savant covers. Almost as many of his 2026 outs came at
    second base, so a few more would move him there. He also caught a little in 2024 and
    2026, so his framing and the rest of the league's catchers' make a framing factor."""
    sources = SourceFiles(root).person("fielder01", "Pat", "Fielder")
    for season in (2023, 2024, 2025):
        sources.batting("fielder01", season, G=145, AB=520, H=135, doubles=26, triples=3,
                        HR=16, BB=52, SO=115, HBP=5, SF=4)
    sources.savant_batting("fielder01", 2026, G=150, AB=540, H=142, doubles=28, triples=2,
                           HR=20, BB=60, SO=120, HBP=6, SF=5)
    for season, outs, framing in [(2024, {"SS": 3000, "C": 300}, 2.0),
                                  (2025, {"SS": 3000}, None),
                                  (2026, {"SS": 2000, "2B": 1900, "C": 300}, 1.0)]:
        sources.fielding("fielder01", season, outs, runs=3.0, framing=framing)
        sources.baserunning("fielder01", season, 1.5)
    return sources


def change_savant_files(raw: Path) -> None:
    """Changes every Savant file. Everyone in the batting files hits more home runs: a tenth
    more in 2026, and one more in 2024 and 2025, which the overlap check allows. Everyone in
    the fielding files gets a tenth more outs at catcher, 200 more at second base and a run
    more Fielding Run Value, and every catcher Savant gives framing to a run more of it.
    Everyone in the baserunning files gets a run more baserunning run value, and is listed
    under another team. Every Statcast metric rises, enough to raise both upside flags."""

    def more(row: dict, column: str, by: float) -> None:
        row[column] = str(float(row[column] or 0) + by).removesuffix(".0")

    def batting(header, rows):
        for row in rows:
            home_runs = max(1, round(int(row["home_run"]) / 10)) if row["year"] == "2026" else 1
            for column in ("ab", "pa", "hit", "home_run"):
                more(row, column, home_runs)
        return header, rows

    def fielding(header, rows):
        for row in rows:
            at_catcher = round(int(row["outs_2"]) / 10)
            for column, by in [("outs_2", at_catcher), ("outs_4", 200),
                               ("outs_total", at_catcher + 200), ("total_runs", 1)]:
                more(row, column, by)
            # A shift of every catcher's framing would leave its spread, and so the framing
            # factor, as it was. The rest of the league's catchers have none to shift.
            if row["framing_runs"]:
                more(row, "framing_runs", 1)
        return header, rows

    def baserunning(header, rows):
        for row in rows:
            more(row, "runner_runs_tot", 1)
            row["team_name"] = "SEA" if row["team_name"] != "SEA" else "TEX"
        return header, rows

    def statcast(header, rows):
        for row in rows:
            for column in STATCAST_COLUMNS[3:]:
                more(row, column, 50 if column.endswith("_percent") else 0.1)
            more(row, "xwoba", 0.1)
        return header, rows

    for season in (2024, 2025, 2026):
        rewrite_csv(raw / "savant" / f"statcast-{season}.csv", statcast)
        rewrite_csv(raw / "savant" / f"batting-{season}.csv", batting)
        rewrite_csv(raw / "savant" / f"fielding-run-value-{season}.csv", fielding)
        rewrite_csv(raw / "savant" / f"baserunning-run-value-{season}.csv", baserunning)


def test_every_value_savants_files_change_is_marked_mlbam_in_the_schema(tmp_path):
    raw = savant_fed_sources(tmp_path / "raw").write()
    before = leaves(build_from(raw, tmp_path / "before"))
    change_savant_files(raw)
    after = build_from(raw, tmp_path / "after")
    schema = json.loads((tmp_path / "after" / "snapshot.schema.json").read_text())

    changed = {path for path, value in leaves(after).items() if before.get(path) != value}

    # The changes reach every part of the snapshot Savant's files feed.
    assert {part(path) for path in changed} == {
        "league", "war_inputs", "hitters[].position", "hitters[].team", "hitters[].seasons",
        "hitters[].projection", "hitters[].statcast", "hitters[].upside_flags", "backtest",
        "flag_backtest",
    }
    assert sorted({where(path) for path in changed - mlbam_marked(schema, after)}) == []


def test_lahmans_lines_and_every_name_and_id_are_not_marked_mlbam(tmp_path):
    # They're CC BY-SA. Marking them © MLBAM would take Lahman's data out of its
    # share-alike license.
    out_dir = tmp_path / "out"
    snapshot = build_snapshot(savant_fed_sources(tmp_path / "raw"), out_dir)
    marked = mlbam_marked(json.loads((out_dir / "snapshot.schema.json").read_text()), snapshot)

    def marks(path: tuple, row: dict) -> set[bool]:
        """Whether each of the row's values is marked: {True}, {False}, or both if mixed."""
        return {(*path, *within) in marked for within in leaves(row)}

    [hitter] = snapshot["hitters"]
    assert {row["season"]: marks(("hitters", 0, "seasons", i), row)
            for i, row in enumerate(hitter["seasons"])} == {
        2023: {False}, 2024: {False}, 2025: {False}, 2026: {True},
    }
    assert {row["season"]: marks(("league", i), row)
            for i, row in enumerate(snapshot["league"])} == {
        2022: {False}, 2023: {False}, 2024: {False}, 2025: {False}, 2026: {True},
    }
    assert {key: ("hitters", 0, key) in marked for key in ("mlbam_id", "lahman_id", "name")} == {
        "mlbam_id": False, "lahman_id": False, "name": False,
    }


# The raw-data guard: CI fails if one of these columns reaches the client bundle (ADR-0005).
RAW_COLUMNS = Path(__file__).resolve().parents[2] / "app" / "scripts" / "raw-columns.txt"


def guarded_columns() -> set[str]:
    return {line for line in RAW_COLUMNS.read_text().splitlines()
            if line and not line.startswith("#")}


def distinctive(column: str) -> bool:
    """Whether a raw column's name couldn't be one the board writes itself: two or more
    words, joined by an underscore or a comma or run together in camel case, and at least
    five characters. Short and one-word names, such as ab, HR and name, are the board's
    words too."""
    return len(column) >= 5 and bool(re.search(r"_|, |[a-z][A-Z]", column))


def test_the_raw_data_guard_looks_for_the_columns_of_every_file_the_build_reads(tmp_path):
    raw = one_hitter_sources(tmp_path / "raw").write()
    out_dir = tmp_path / "out"
    build(raw, out_dir, clubs=[], rows_json=NO_ROWS, built_at=BUILT_AT, pipeline_sha=PIPELINE_SHA)
    guarded = guarded_columns()

    unguarded = {}
    for name in written_manifest(out_dir)["source_sha256"]:
        with (raw / name).open(newline="", encoding="utf-8-sig") as f:
            columns = {column for column in next(csv.reader(f)) if distinctive(column)}
        if not columns or columns - guarded:
            unguarded[name] = sorted(columns - guarded) or "no column the guard could look for"

    assert unguarded == {}
