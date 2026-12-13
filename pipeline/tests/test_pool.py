"""Seam 1: the club's positional needs and the pool, worked out for a fake club from hitters
whose positions, teams, 2026 PA and 2027 Projected WAR (approx.) are picked by hand."""

import json
from datetime import UTC, datetime

from roster_pipeline.build import build
from roster_pipeline.models import Hitter, PositionalNeed
from roster_pipeline.pool import UPGRADE_MARGIN, positional_needs, targets

from fake_club import FAKE_CLUB
from source_files import SourceFiles

# The fake club's abbreviation, as a hitter's team writes it.
CLUB = FAKE_CLUB.abbreviation
# The latest season, and the first projected one after it.
SEASON = 2026


def hitter(mlbam_id: int, position: str, war: float, *, pa: int = 600,
           team: str | None = "BOS") -> Hitter:
    """A hitter with only what the pool rules read picked: their position and team, their PA
    in 2026 and their 2027 Projected WAR (approx.). The rest is filler, the same for all."""
    counts = dict(ab=round(pa * 0.9), r=70, h=140, doubles=28, triples=3, hr=20, rbi=70, sb=10,
                  cs=3, bb=50, so=120, ibb=3, hbp=6, sh=1, sf=4, gidp=10)
    return Hitter.model_validate({
        "mlbam_id": mlbam_id, "lahman_id": None, "name": f"Hitter {mlbam_id}",
        "position": position, "team": team,
        "seasons": [{"season": SEASON, "source": "savant", "g": 140, "pa": pa, "woba": 0.32,
                     **counts}],
        "projection": {
            "reliability": 0.8, "baserunning_runs_per_full_season": 0.0,
            "fielding_runs_per_full_season": 0.0,
            "seasons": [{"season": SEASON + 1, "age": 28, "pa": 580.0, "woba": 0.318,
                         **{stat: float(value) for stat, value in counts.items()},
                         "batting_runs": 0.0, "baserunning_runs": 0.0, "fielding_runs": 0.0,
                         "positional_runs": 0.0, "replacement_runs": 19.0, "war": war}],
        },
    })


def test_a_need_is_a_position_where_the_clubs_best_is_below_the_median_of_regulars_there():
    hitters = [
        # Catcher: the club's best is 0.8, from a part-timer, against regulars' 1.2, 2.0 and
        # 2.6. A 200-PA hitter projected for more isn't a regular, so isn't counted.
        hitter(1, "C", 0.8, pa=120, team=CLUB),
        hitter(2, "C", 1.2), hitter(3, "C", 2.0), hitter(4, "C", 2.6),
        hitter(5, "C", 5.0, pa=200),
        # First base: the club has no hitter, so its best is replacement level, 0. The
        # regulars' median is halfway between 0.4 and 1.1.
        hitter(6, "1B", 0.4), hitter(7, "1B", 1.1),
        # Second base: the club's best is the median, which isn't below it.
        hitter(8, "2B", 1.5, team=CLUB), hitter(9, "2B", 1.0), hitter(10, "2B", 2.0),
        # Shortstop: the club's 249-PA shortstop, one PA short of a regular, still counts as
        # its best, above the regulars' 0.5, 1.0 and 2.4.
        hitter(11, "SS", 3.1, pa=249, team=CLUB),
        hitter(12, "SS", 0.5), hitter(13, "SS", 1.0), hitter(14, "SS", 2.4),
        # Left field: no regulars, so there's no median to fall short of.
        hitter(15, "LF", 2.2, pa=100),
    ]

    assert positional_needs(hitters, club_abbreviation=CLUB, season=SEASON) == [
        PositionalNeed(position="C", club_best=0.8, regulars_median=2.0),
        PositionalNeed(position="1B", club_best=0.0, regulars_median=0.75),
    ]


def test_a_target_is_a_regular_not_on_the_club_who_projects_at_least_the_upgrade_margin_above_its_best_at_a_need():
    needs = [PositionalNeed(position="C", club_best=0.8, regulars_median=2.0),
             PositionalNeed(position="1B", club_best=0.0, regulars_median=0.75)]
    hitters = [
        # Catchers, against the club's best of 0.8.
        hitter(1, "C", 1.8),  # exactly the margin above it
        hitter(2, "C", 1.7),  # a tenth short
        hitter(9, "C", 1.9),  # a tenth more
        hitter(3, "C", 2.6),
        hitter(4, "C", 3.0, pa=249),  # one PA short of a regular
        hitter(5, "C", 2.9, team=None),  # Savant lists no team for them
        # First basemen, against replacement level, 0.
        hitter(6, "1B", 1.0),
        hitter(7, "1B", 0.9),
        # Shortstop isn't a need.
        hitter(8, "SS", 4.0),
    ]

    assert UPGRADE_MARGIN == 1.0
    assert targets(hitters, needs, club_abbreviation=CLUB, season=SEASON) == {1, 3, 5, 6, 9}


def test_the_build_records_the_clubs_needs_and_marks_each_target(tmp_path):
    # Two DH regulars, neither of whom fielded: a weak one on the club and a strong one who
    # isn't, so the club's best is below the median, and the other projects well above it.
    sources = (SourceFiles(tmp_path / "raw")
               .person("ours01", "Our", "Designated").person("theirs01", "Their", "Slugger")
               .savant_batting("ours01", 2026, G=120, AB=400, H=80, HR=2, BB=20)
               .never_fielded("ours01", 2026).played_for("ours01", 2026, CLUB)
               .savant_batting("theirs01", 2026, G=155, AB=560, H=180, HR=45, BB=90)
               .never_fielded("theirs01", 2026).played_for("theirs01", 2026, "BOS"))

    build(sources.write(), tmp_path / "out", club=FAKE_CLUB,
          built_at=datetime(2026, 12, 9, tzinfo=UTC), pipeline_sha="0" * 40)
    snapshot = json.loads((tmp_path / "out" / "snapshot.json").read_text())

    ours, theirs = sorted(snapshot["hitters"], key=lambda h: h["team"] != CLUB)
    [need] = snapshot["positional_needs"]
    assert (need["position"], need["club_best"]) == ("DH", ours["projection"]["seasons"][0]["war"])
    assert snapshot["upgrade_margin"] == 1.0
    assert (ours["target"], theirs["target"]) == (False, True)
