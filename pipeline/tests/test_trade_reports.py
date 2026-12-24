"""Seam 1: the trade-report check, on trade-report rows, snapshot hitters and clubs' pools written
by hand. Each problem names the row it's in, so one run of the check lists everything to fix."""

import json
import pytest

from roster_pipeline.models import Contract, Hitter, Pool
from roster_pipeline.trade_reports import trade_report_problems

# The latest season in the snapshot. Offseason reporting starts October 1 of this season.
SEASON = 2026


def citation(slug: str, *, published: str = "2026-11-18",
             url: str | None = None) -> dict:
    """A news report a trade-report row cites."""
    return {
        "title": f"Report {slug}",
        "publisher": "The Daily Example",
        "url": url or f"https://news.example.com/{slug}",
        "published": published,
    }


def hitter(mlbam_id: int, name: str, *, contract: dict | None = None) -> Hitter:
    """A hitter with only what the trade-report check reads picked: MLBAM ID, name and contract.
    Defaults to a hitter under team control unless `contract` is passed."""
    counts = dict(ab=540, r=70, h=140, doubles=28, triples=3, hr=20, rbi=70, sb=10, cs=3, bb=50,
                  so=120, ibb=3, hbp=6, sh=1, sf=4, gidp=10)
    projected = {"age": 28, "pa": 580.0, "woba": 0.318,
                 **{stat: float(value) for stat, value in counts.items()},
                 "batting_runs": 0.0, "baserunning_runs": 0.0, "fielding_runs": 0.0,
                 "positional_runs": 0.0, "replacement_runs": 19.0, "war": 2.0}
    if contract is None:
        contract = {
            "team": {"abbreviation": "BOS", "sources": [citation(f"{mlbam_id}-team")]},
            "terms": {"kind": "team control", "last_season": 2028,
                      "sources": [citation(f"{mlbam_id}-control")]},
        }
    return Hitter.model_validate({
        "mlbam_id": mlbam_id, "lahman_id": None, "statcast": None, "upside_flags": [],
        "name": name, "position": "3B", "team": "BOS",
        "seasons": [{"season": SEASON, "source": "savant", "g": 140, "pa": 600, "woba": 0.32,
                     **counts}],
        "projection": {
            "reliability": 0.8, "baserunning_runs_per_full_season": 0.0,
            "fielding_runs_per_full_season": 0.0,
            "seasons": [{"season": season, **projected} for season in (SEASON + 1, SEASON + 2)],
        },
        "contract": Contract.model_validate(contract),
    })


def free_agent_contract(mlbam_id: int) -> dict:
    return {
        "team": None,
        "terms": {"kind": "free agent", "sources": [citation(f"{mlbam_id}-fa")]},
    }


def pool(*targets: int) -> Pool:
    return Pool(positional_needs=[], targets=sorted(targets))


def trade_row(mlbam_id: int, name: str, *,
              summary: str = "Their team has reportedly listened on trade offers ahead of the lockout.",
              sources: list[dict] | None = None) -> dict:
    return {
        "mlbam_id": mlbam_id,
        "name": name,
        "summary": summary,
        "sources": sources if sources is not None else [citation(f"{mlbam_id}-talks")],
    }


def check(*rows: dict, hitters: list[Hitter], pools: dict[str, Pool] | None = None,
          season: int = SEASON, rows_may_disagree: bool = False) -> list[str]:
    if pools is None:
        pools = {"RIV": pool(*(h.mlbam_id for h in hitters))}
    return trade_report_problems(json.dumps(list(rows)), hitters, pools, season=season,
                                 rows_may_disagree=rows_may_disagree)


def test_well_formed_rows_and_empty_list_have_no_problems():
    hitters = [hitter(1, "Sam Slugger"), hitter(2, "Pat Slapper")]

    assert check(hitters=hitters) == []
    assert check(
        trade_row(1, "Sam Slugger",
                  summary="St. Louis has reportedly listened on offers for J.D. Slugger before the lockout."),
        hitters=hitters,
    ) == []


def test_targets_without_a_trade_report_are_allowed():
    # Trade reports are optional per target: most targets have none.
    hitters = [hitter(1, "Sam Slugger"), hitter(2, "Pat Slapper")]

    assert check(trade_row(1, "Sam Slugger"), hitters=hitters) == []


def test_a_row_for_a_hitter_who_isnt_any_clubs_target_is_a_problem_unless_rows_may_disagree():
    hitters = [hitter(1, "Sam Slugger"), hitter(2, "Pat Slapper")]

    assert check(trade_row(2, "Pat Slapper"), hitters=hitters, pools={"RIV": pool(1)}) == [
        "Row 1, Pat Slapper (2): they aren't any club's target.",
    ]
    assert check(trade_row(2, "Pat Slapper"), hitters=hitters, pools={"RIV": pool(1)},
                 rows_may_disagree=True) == []


def test_a_row_for_an_unknown_id_or_wrong_name_is_a_problem():
    hitters = [hitter(1, "Sam Slugger")]

    assert check(
        trade_row(9, "Nobody Known"),
        trade_row(1, "Wrong Name"),
        hitters=hitters,
    ) == [
        "Row 1, Nobody Known (9): no hitter in the snapshot has this MLBAM ID.",
        "Row 2, Wrong Name (1): the snapshot's hitter with this MLBAM ID is Sam Slugger.",
    ]
    assert check(trade_row(9, "Nobody Known"), hitters=hitters, rows_may_disagree=True) == []


def test_a_second_row_for_the_same_hitter_is_a_problem():
    hitters = [hitter(1, "Sam Slugger")]

    assert check(trade_row(1, "Sam Slugger"), trade_row(1, "Sam Slugger"), hitters=hitters) == [
        "Row 2, Sam Slugger (1): row 1 is for them too.",
    ]


def test_a_free_agent_cannot_have_a_trade_report():
    hitters = [hitter(1, "Sam Slugger", contract=free_agent_contract(1))]

    assert check(trade_row(1, "Sam Slugger"), hitters=hitters) == [
        "Row 1, Sam Slugger (1): a free agent has no team to trade them.",
    ]


def test_malformed_row_and_empty_sources_are_reported_and_later_rows_still_checked():
    hitters = [hitter(1, "Sam Slugger"), hitter(2, "Pat Slapper")]
    bad = {**trade_row(1, "Sam Slugger", sources=[]), "extra": True}

    assert check(bad, trade_row(2, "Wrong Name"), hitters=hitters) == [
        "Row 1, Sam Slugger (1): sources: List should have at least 1 item after validation, not 0.",
        "Row 1, Sam Slugger (1): extra: Extra inputs are not permitted.",
        "Row 2, Wrong Name (2): the snapshot's hitter with this MLBAM ID is Pat Slapper.",
    ]


@pytest.mark.parametrize("bad_summary, expected", [
    ("", "summary must not be blank"),
    ("   ", "summary must not be blank"),
    (" Leading space.", "summary must not have leading or trailing whitespace"),
    ("Line one.\nLine two.", "summary must be a single line"),
    ("They are listening on offers. Another club called.", "summary must be a single sentence"),
    ("Are they listening? Reports say yes.", "summary must be a single sentence"),
])
def test_summary_must_be_a_non_empty_single_plain_sentence(bad_summary, expected):
    hitters = [hitter(1, "Sam Slugger")]

    problems = check(trade_row(1, "Sam Slugger", summary=bad_summary), hitters=hitters)

    assert len(problems) == 1
    assert expected in problems[0]


@pytest.mark.parametrize("url, source_name", [
    ("https://www.spotrac.com/mlb/player", "Spotrac"),
    ("https://legacy.baseballprospectus.com/compensation/cots/al-east/boston-red-sox/", "Cot's"),
    ("https://www.fangraphs.com/players/test", "FanGraphs"),
    ("https://www.baseball-reference.com/players/t/test01.shtml", "Baseball-Reference"),
    ("https://www.mlbtraderumors.com/2026/10/projected-2027-arbitration-salaries.html",
     "MLB Trade Rumors' arbitration projections"),
])
def test_never_cited_sources_are_rejected(url, source_name):
    hitters = [hitter(1, "Sam Slugger")]
    row = trade_row(1, "Sam Slugger", sources=[citation("bad", url=url)])

    assert check(row, hitters=hitters) == [
        f"Row 1, Sam Slugger (1): {url} is {source_name}, which trade reports never cite.",
    ]


def test_mlb_trade_rumors_news_reporting_is_allowed():
    hitters = [hitter(1, "Sam Slugger")]
    row = trade_row(
        1,
        "Sam Slugger",
        sources=[citation("talks", url="https://www.mlbtraderumors.com/2026/11/team-listening-on-slugger.html")],
    )

    assert check(row, hitters=hitters) == []


def test_citations_published_before_the_offseason_cutoff_are_rejected():
    hitters = [hitter(1, "Sam Slugger"), hitter(2, "Pat Slapper")]
    stale = trade_row(1, "Sam Slugger", sources=[citation("deadline", published="2026-09-30")])
    on_cutoff = trade_row(2, "Pat Slapper", sources=[citation("oct-1", published="2026-10-01")])

    assert check(stale, on_cutoff, hitters=hitters) == [
        "Row 1, Sam Slugger (1): https://news.example.com/deadline was published 2026-09-30, "
        "before the 2026–2027 offseason cutoff (2026-10-01).",
    ]
