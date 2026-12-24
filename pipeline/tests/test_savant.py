"""The Baseball Savant loader, on the Statcast exports. The build's tests cover the others."""

import csv
from pathlib import Path

import pytest
from roster_pipeline import savant

from source_files import SAVANT_SEASONS, SourceFiles, rewrite_csv

ALEX = 600001


def sources(root: Path) -> SourceFiles:
    return (
        SourceFiles(root, rest_of_league=False)
        .person("tester01", "Alex", "Tester")
        .batting("tester01", 2024, AB=500, BB=50)
        .batting("tester01", 2025, AB=500, BB=50)
        .savant_batting("tester01", 2026, AB=520, BB=58)
    )


def load(root: Path) -> savant.SavantExports:
    def read_table(name: str) -> tuple[list[str], list[dict[str, str]]]:
        with (root / name).open(newline="", encoding="utf-8-sig") as f:
            reader = csv.DictReader(f)
            return list(reader.fieldnames or []), list(reader)

    return savant.load(read_table, SAVANT_SEASONS)


def test_a_hitters_statcast_metrics_are_read_by_mlbam_id(tmp_path):
    root = sources(tmp_path).statcast(
        "tester01", 2026, woba=0.312, xwoba=0.351, xba=0.262, xslg=0.471,
        exit_velocity_avg=91.4, launch_angle_avg=-2.5, sweet_spot_percent=33.1,
        barrel_batted_rate=11.2, hard_hit_percent=48.7, groundballs_percent=51.3,
        flyballs_percent=22.4, pull_percent=39.9, k_percent=21.5, bb_percent=9.8,
        whiff_percent=24.6, oz_swing_percent=27.2, avg_swing_speed=74.1,
        squared_up_swing=26.3,
    ).write()

    assert load(root).statcast_lines(2026) == {ALEX: savant.StatcastLine(
        savant_woba=0.312, savant_xwoba=0.351, expected_avg=0.262, expected_slg=0.471,
        exit_velocity=91.4, launch_angle=-2.5, sweet_spot_pct=33.1, barrel_pct=11.2,
        hard_hit_pct=48.7, gb_pct=51.3, fb_pct=22.4, pull_pct=39.9, k_pct=21.5,
        bb_pct=9.8, whiff_pct=24.6, chase_pct=27.2, swing_speed=74.1, squared_up_pct=26.3,
    )}


def test_a_blank_metric_is_none_and_a_zero_stays_zero(tmp_path):
    root = sources(tmp_path).statcast("tester01", 2026, avg_swing_speed=None,
                                      barrel_batted_rate=0).write()

    line = load(root).statcast_lines(2026)[ALEX]

    assert line.swing_speed is None
    assert line.barrel_pct == 0


def test_a_missing_statcast_file_stops_the_load_and_is_named(tmp_path):
    root = sources(tmp_path).write()
    (root / "savant" / "statcast-2025.csv").unlink()

    with pytest.raises(ValueError, match=r"savant/statcast-2025\.csv is missing\."):
        load(root)


def test_a_statcast_file_missing_a_column_stops_the_load_and_is_named(tmp_path):
    root = sources(tmp_path).write()
    rewrite_csv(root / "savant" / "statcast-2024.csv",
                lambda header, rows: ([c for c in header if c != "xwoba"], rows))

    with pytest.raises(ValueError, match=r"savant/statcast-2024\.csv is missing columns: xwoba"):
        load(root)


def test_a_statcast_file_from_another_season_stops_the_load_and_is_named(tmp_path):
    root = sources(tmp_path).write()
    folder = root / "savant"
    (folder / "statcast-2025.csv").write_bytes((folder / "statcast-2026.csv").read_bytes())

    with pytest.raises(ValueError, match=r"savant/statcast-2025\.csv is for 2026, not 2025"):
        load(root)
