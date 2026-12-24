"""Seam 1: the club's positional needs and the pool, worked out for a fake club from hitters
whose positions, teams, 2026 PA and 2027 Projected WAR (approx.) are picked by hand."""

import json
from datetime import UTC, datetime
from pathlib import Path

import pytest
from roster_pipeline.build import build, build_pools
from roster_pipeline.models import ClubProfile, Hitter, PositionalNeed, UpsideFlagRule
from roster_pipeline.pool import UPGRADE_MARGIN, positional_needs, targets

from fake_club import FAKE_CLUB, SECOND_CLUB
from source_files import SourceFiles

# The fake clubs' abbreviations, as a hitter's team writes them.
CLUB = FAKE_CLUB.abbreviation
SECOND = SECOND_CLUB.abbreviation
# The latest season, and the first projected one after it.
SEASON = 2026


def hitter(mlbam_id: int, position: str, war: float, *, pa: int = 600,
           team: str | None = "BOS", flag: UpsideFlagRule | None = None) -> Hitter:
    """A hitter with only what the pool rules read picked: their position and team, their PA
    in 2026, their 2027 Projected WAR (approx.) and any upside flag. The rest is filler, the
    same for all."""
    counts = dict(ab=round(pa * 0.9), r=70, h=140, doubles=28, triples=3, hr=20, rbi=70, sb=10,
                  cs=3, bb=50, so=120, ibb=3, hbp=6, sh=1, sf=4, gidp=10)
    return Hitter.model_validate({
        "mlbam_id": mlbam_id, "lahman_id": None, "statcast": None,
        "upside_flags": [] if flag is None else [{"rule": flag, "triggers": []}],
        "name": f"Hitter {mlbam_id}",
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
    assert targets(hitters, needs, club_abbreviation=CLUB, season=SEASON,
                   on_club_at_lockout=set()) == {1, 3, 5, 6, 9}


def test_a_flagged_regular_not_on_the_club_is_a_target_whatever_their_position_or_margin():
    needs = [PositionalNeed(position="C", club_best=0.8, regulars_median=2.0)]
    hitters = [
        # Shortstop isn't a need. Either flag is enough.
        hitter(1, "SS", 4.0, flag="xwoba_ahead_of_woba"),
        hitter(2, "SS", -0.6, flag="hard_contact_on_the_ground"),
        hitter(3, "SS", 4.0),
        # Catcher is, with a bar of 1.8.
        hitter(4, "C", 0.5, flag="xwoba_ahead_of_woba"),
        hitter(5, "C", 1.7),
        # Exactly a regular, and one PA short of one.
        hitter(6, "SS", 4.0, pa=250, flag="xwoba_ahead_of_woba"),
        hitter(7, "SS", 4.0, pa=249, flag="xwoba_ahead_of_woba"),
        # On the club, by Savant's team and by their contract row.
        hitter(8, "SS", 4.0, team=CLUB, flag="xwoba_ahead_of_woba"),
        hitter(9, "SS", 4.0, flag="xwoba_ahead_of_woba"),
    ]

    assert targets(hitters, needs, club_abbreviation=CLUB, season=SEASON,
                   on_club_at_lockout={9}) == {1, 2, 4, 6}


def two_clubs_sources(root: Path) -> SourceFiles:
    """Four regulars, each club with a weak one and the other club a strong one: at DH for the
    first club, Wes Weak and Stu Strong, and at catcher for the second, Cy Weak and Cal Strong.
    So each club needs the position where its regular is weak, and the other club's strong
    regular there is its target, though not the other club's."""
    weak = dict(G=120, AB=400, H=80, HR=2, BB=20)
    strong = dict(G=155, AB=560, H=180, HR=45, BB=90)
    return (SourceFiles(root)
            .person("weakdh01", "Wes", "Weak").person("strongdh01", "Stu", "Strong")
            .person("weakc01", "Cy", "Weak").person("strongc01", "Cal", "Strong")
            .savant_batting("weakdh01", 2026, **weak).never_fielded("weakdh01", 2026)
            .played_for("weakdh01", 2026, CLUB)
            .savant_batting("strongdh01", 2026, **strong).never_fielded("strongdh01", 2026)
            .played_for("strongdh01", 2026, SECOND)
            .savant_batting("weakc01", 2026, **weak).fielding("weakc01", 2026, {"C": 3000})
            .played_for("weakc01", 2026, SECOND)
            .savant_batting("strongc01", 2026, **strong).fielding("strongc01", 2026, {"C": 3000})
            .played_for("strongc01", 2026, CLUB))


# The MLBAM IDs of two_clubs_sources' targets, Stu Strong and Cal Strong, which the register gives
# them in the order they're written.
STU, CAL = 600002, 600004


def rows(*targets: int) -> str:
    """The contract rows file's text, with a row for each of two_clubs_sources' `targets`, by
    MLBAM ID. A build checks every club's target has one."""
    names = {STU: "Stu Strong", CAL: "Cal Strong"}
    return json.dumps([{"mlbam_id": mlbam_id, "name": names[mlbam_id], "team": None,
                        "contract": {"kind": "free agent",
                                     "sources": [{"title": f"{names[mlbam_id]} is a free agent",
                                                  "publisher": "The Daily Example",
                                                  "url": f"https://news.example.com/{mlbam_id}",
                                                  "published": "2026-12-01"}]}}
                       for mlbam_id in targets])


def test_a_build_for_two_clubs_writes_each_clubs_pool_beside_a_snapshot_that_is_the_same_for_both(
        tmp_path):
    out_dir = tmp_path / "out"

    build(two_clubs_sources(tmp_path / "raw").write(), out_dir, clubs=[FAKE_CLUB, SECOND_CLUB],
          rows_json=rows(STU, CAL), built_at=datetime(2026, 12, 9, tzinfo=UTC),
          pipeline_sha="0" * 40)

    snapshot = json.loads((out_dir / "snapshot.json").read_text())
    pools = {club: json.loads((out_dir / "clubs" / club / "pool.json").read_text())
             for club in (CLUB, SECOND)}
    hitters = {hitter["name"]: hitter for hitter in snapshot["hitters"]}
    assert "positional_needs" not in snapshot
    assert [hitter["name"] for hitter in snapshot["hitters"] if "target" in hitter] == []
    assert snapshot["upgrade_margin"] == 1.0
    assert {club: [(need["position"], need["club_best"]) for need in pool["positional_needs"]]
            for club, pool in pools.items()} == {
        CLUB: [("DH", hitters["Wes Weak"]["projection"]["seasons"][0]["war"])],
        SECOND: [("C", hitters["Cy Weak"]["projection"]["seasons"][0]["war"])],
    }
    assert {club: pool["targets"] for club, pool in pools.items()} == {
        CLUB: [hitters["Stu Strong"]["mlbam_id"]],
        SECOND: [hitters["Cal Strong"]["mlbam_id"]],
    }


def test_a_hitter_who_signed_overseas_is_in_no_pool_and_carries_no_contract(tmp_path):
    # Cal Strong meets the pool rules, but his row says he signed overseas.
    signed = json.loads(rows(STU, CAL))
    signed[1]["contract"]["kind"] = "signed overseas"
    out_dir = tmp_path / "out"

    build(two_clubs_sources(tmp_path / "raw").write(), out_dir, clubs=[FAKE_CLUB, SECOND_CLUB],
          rows_json=json.dumps(signed), built_at=datetime(2026, 12, 9, tzinfo=UTC),
          pipeline_sha="0" * 40)

    in_a_pool = {mlbam_id for club in (FAKE_CLUB, SECOND_CLUB) for mlbam_id in json.loads(
        (out_dir / "clubs" / club.abbreviation / "pool.json").read_text())["targets"]}
    contracts = {hitter["mlbam_id"]: hitter["contract"] for hitter in json.loads(
        (out_dir / "snapshot.json").read_text())["hitters"]}
    assert in_a_pool == {STU}
    assert contracts[STU] is not None
    assert contracts[CAL] is None


def test_a_club_no_hitter_plays_for_stops_the_build_before_it_writes_anything(tmp_path):
    # Most likely a mistyped abbreviation, which would give the club a best of 0 at every
    # position, as if it had no hitters.
    mistyped = SECOND_CLUB.model_copy(update={"abbreviation": "BYA"})
    out_dir = tmp_path / "out"

    with pytest.raises(ValueError, match=r"No hitter in the snapshot plays for BYA, the "
                                         r"abbreviation in the club profile of the Bayport "
                                         r"Gulls\. A club's abbreviation is the team Baseball "
                                         r"Savant lists its hitters under\."):
        build(two_clubs_sources(tmp_path / "raw").write(), out_dir, clubs=[FAKE_CLUB, mistyped],
              rows_json=rows(STU, CAL),
              built_at=datetime(2026, 12, 9, tzinfo=UTC), pipeline_sha="0" * 40)

    assert not out_dir.exists()


def with_club_profiles(data_dir: Path, *clubs: ClubProfile) -> Path:
    """`data_dir`, with each club's profile in its folder."""
    for club in clubs:
        (data_dir / "clubs" / club.abbreviation).mkdir(parents=True, exist_ok=True)
        (data_dir / "clubs" / club.abbreviation / "club.json").write_text(club.model_dump_json())
    return data_dir


def test_building_the_pools_alone_gives_each_club_the_pool_a_build_gives_it(tmp_path):
    # A club added after the snapshot was built gets its pool from the built snapshot, with
    # neither the source files nor a refresh.
    raw = two_clubs_sources(tmp_path / "raw").write()
    build(raw, tmp_path / "both", clubs=[FAKE_CLUB, SECOND_CLUB], rows_json=rows(STU, CAL),
          built_at=datetime(2026, 12, 9, tzinfo=UTC), pipeline_sha="0" * 40)
    data_dir = tmp_path / "data"
    build(raw, data_dir, clubs=[FAKE_CLUB], rows_json=rows(STU),
          built_at=datetime(2026, 12, 9, tzinfo=UTC), pipeline_sha="0" * 40)
    (data_dir / "contracts.json").write_text(rows(STU, CAL))

    build_pools(with_club_profiles(data_dir, FAKE_CLUB, SECOND_CLUB))

    assert {club: (data_dir / "clubs" / club / "pool.json").read_text()
            for club in (CLUB, SECOND)} == {
        club: (tmp_path / "both" / "clubs" / club / "pool.json").read_text()
        for club in (CLUB, SECOND)}


def test_a_club_no_hitter_plays_for_stops_building_the_pools_alone(tmp_path):
    data_dir = tmp_path / "data"
    build(two_clubs_sources(tmp_path / "raw").write(), data_dir, clubs=[], rows_json="[]",
          built_at=datetime(2026, 12, 9, tzinfo=UTC), pipeline_sha="0" * 40)
    with_club_profiles(data_dir, SECOND_CLUB.model_copy(update={"abbreviation": "BYA"}))
    (data_dir / "contracts.json").write_text("[]")

    with pytest.raises(ValueError, match="No hitter in the snapshot plays for BYA"):
        build_pools(data_dir)

    assert not (data_dir / "clubs" / "BYA" / "pool.json").exists()


def test_everything_in_a_pool_is_marked_mlbam_in_its_schema(tmp_path):
    # A pool is worked out from the positions, teams and projections that Savant's files feed,
    # so CC BY-SA can't cover any of it (ADR-0005). A mark on a field covers everything inside.
    out_dir = tmp_path / "out"
    build(two_clubs_sources(tmp_path / "raw").write(), out_dir, clubs=[FAKE_CLUB, SECOND_CLUB],
          rows_json=rows(STU, CAL), built_at=datetime(2026, 12, 9, tzinfo=UTC),
          pipeline_sha="0" * 40)
    schema = json.loads((out_dir / "pool.schema.json").read_text())

    assert {field: part.get("x-copyright") for field, part in schema["properties"].items()} == {
        "positional_needs": "© MLBAM", "targets": "© MLBAM",
    }
