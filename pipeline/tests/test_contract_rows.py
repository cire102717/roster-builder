"""Seam 1: the contract check, on contract rows, snapshot hitters and clubs' pools written by hand.
Each problem names the row it's in, so one run of the check lists everything to fix."""

import json
from collections.abc import Sequence

from roster_pipeline.contracts import contract_row_problems
from roster_pipeline.models import Hitter, Pool

# The latest season, and the first projected one after it.
SEASON = 2026


def hitter(mlbam_id: int, name: str, *, team: str | None = "BOS") -> Hitter:
    """A hitter with only what the check reads picked: their MLBAM ID, name and team. They're
    projected for 2027–28. The rest is filler, the same for all."""
    counts = dict(ab=540, r=70, h=140, doubles=28, triples=3, hr=20, rbi=70, sb=10, cs=3, bb=50,
                  so=120, ibb=3, hbp=6, sh=1, sf=4, gidp=10)
    projected = {"age": 28, "pa": 580.0, "woba": 0.318,
                 **{stat: float(value) for stat, value in counts.items()},
                 "batting_runs": 0.0, "baserunning_runs": 0.0, "fielding_runs": 0.0,
                 "positional_runs": 0.0, "replacement_runs": 19.0, "war": 2.0}
    return Hitter.model_validate({
        "mlbam_id": mlbam_id, "lahman_id": None, "statcast": None, "upside_flags": [],
        "name": name, "position": "DH", "team": team,
        "seasons": [{"season": SEASON, "source": "savant", "g": 140, "pa": 600, "woba": 0.32,
                     **counts}],
        "projection": {
            "reliability": 0.8, "baserunning_runs_per_full_season": 0.0,
            "fielding_runs_per_full_season": 0.0,
            "seasons": [{"season": season, **projected} for season in (SEASON + 1, SEASON + 2)],
        },
    })


def pool(*targets: int) -> Pool:
    """A club's pool with the targets given, by MLBAM ID. The check doesn't read its needs."""
    return Pool(positional_needs=[], targets=sorted(targets))


def report(slug: str) -> dict:
    """A news report a row cites."""
    return {"title": f"Report {slug}", "publisher": "The Daily Example",
            "url": f"https://news.example.com/{slug}", "published": "2026-12-01"}


def check(*rows: dict, hitters: list[Hitter], pools: dict[str, Pool] | None = None,
          rows_may_disagree: bool = False) -> list[str]:
    """The problems the check finds in `rows`, written as the rows file is, against the
    clubs' `pools`, by abbreviation: unless they're given, one club, RIV, whose targets are all
    of `hitters`."""
    if pools is None:
        pools = {"RIV": pool(*(hitter.mlbam_id for hitter in hitters))}
    return contract_row_problems(json.dumps(list(rows)), hitters, pools,
                                 rows_may_disagree=rows_may_disagree)


def test_well_formed_rows_for_targets_have_no_problems():
    hitters = [hitter(1, "Sam Slugger"), hitter(2, "Pat Slapper"),
               hitter(3, "Lee Leadoff", team="SEA"), hitter(4, "Cal Catcher", team="TEX")]
    rows = [
        {"mlbam_id": 1, "name": "Sam Slugger",
         "team": {"abbreviation": "BOS", "sources": [report("slugger-signs")]},
         "contract": {
             "kind": "guaranteed contract",
             "salaries": [{"season": 2027, "dollars": 25_000_000},
                          {"season": 2028, "dollars": 25_000_000}],
             "options": [{"season": 2029, "kind": "club", "price": 20_000_000,
                          "buyout": 2_000_000}],
             "opt_outs_after": [2027],
             "sources": [report("slugger-signs")],
         }},
        {"mlbam_id": 2, "name": "Pat Slapper", "team": None,
         "contract": {"kind": "free agent", "sources": [report("slapper-elects-free-agency")]}},
        {"mlbam_id": 3, "name": "Lee Leadoff",
         "team": {"abbreviation": "SEA", "sources": [report("leadoff-roster")]},
         "contract": {"kind": "team control", "last_season": 2029,
                      "sources": [report("leadoff-avoids-arbitration")]}},
        # No report states when Cal Catcher's team control ends, so the row cites only their team.
        {"mlbam_id": 4, "name": "Cal Catcher",
         "team": {"abbreviation": "TEX", "sources": [report("catcher-called-up")]},
         "contract": {"kind": "estimated team control"}},
    ]

    assert check(*rows, hitters=hitters) == []


def free_agent(mlbam_id: int, name: str) -> dict:
    """A well-formed row for a free agent."""
    return {"mlbam_id": mlbam_id, "name": name, "team": None,
            "contract": {"kind": "free agent", "sources": [report(f"{mlbam_id}-free-agent")]}}


def test_a_row_for_any_clubs_target_passes_and_a_row_for_no_clubs_target_is_a_problem():
    # One club's target is Sam Slugger, and the other club's is Pat Slapper. Lee Leadoff is
    # neither's.
    hitters = [hitter(1, "Sam Slugger"), hitter(2, "Pat Slapper"), hitter(3, "Lee Leadoff")]

    assert check(free_agent(1, "Sam Slugger"), free_agent(2, "Pat Slapper"),
                 free_agent(3, "Lee Leadoff"), hitters=hitters, pools={"RIV": pool(1), "BAY": pool(2)}) == [
        "Row 3, Lee Leadoff (3): they aren't any club's target.",
    ]


def signed_overseas(mlbam_id: int, name: str) -> dict:
    """A well-formed row for a hitter who signed overseas."""
    return {"mlbam_id": mlbam_id, "name": name, "team": None,
            "contract": {"kind": "signed overseas", "sources": [report(f"{mlbam_id}-overseas")]}}


def test_a_row_for_a_hitter_who_signed_overseas_passes_though_they_are_no_clubs_target():
    # The row is what keeps them out of every pool, so it stays without a target.
    hitters = [hitter(1, "Sam Slugger"), hitter(2, "Pat Slapper")]

    assert check(free_agent(1, "Sam Slugger"), signed_overseas(2, "Pat Slapper"),
                 hitters=hitters, pools={"RIV": pool(1)}) == []


def test_a_hitter_who_signed_overseas_has_no_team():
    row = signed_overseas(1, "Sam Slugger") | {
        "team": {"abbreviation": "BOS", "sources": [report("slugger-team")]}}

    assert check(row, hitters=[hitter(1, "Sam Slugger")], pools={"RIV": pool()}) == [
        "Row 1, Sam Slugger (1): a hitter who signed overseas has no team as of the lockout, so "
        "their team is null.",
    ]


def test_a_target_with_no_row_is_a_problem_naming_every_club_whose_target_they_are():
    # The pool check runs both ways (ADR-0009): every club's target needs a row too.
    hitters = [hitter(1, "Sam Slugger"), hitter(2, "Pat Slapper"), hitter(3, "Lee Leadoff")]

    assert check(free_agent(1, "Sam Slugger"), hitters=hitters,
                 pools={"BAY": pool(3), "RIV": pool(1, 2, 3)}) == [
        "Pat Slapper (2) is a target of RIV, but has no contract row.",
        "Lee Leadoff (3) is a target of BAY and RIV, but has no contract row.",
    ]


def test_a_row_for_a_hitter_who_isnt_in_the_snapshot_is_a_problem():
    hitters = [hitter(1, "Sam Slugger")]

    assert check(free_agent(1, "Sam Slugger"), free_agent(9, "Nobody Known"), hitters=hitters) == [
        "Row 2, Nobody Known (9): no hitter in the snapshot has this MLBAM ID.",
    ]


def test_a_row_whose_hitter_left_the_snapshot_is_allowed_during_a_refresh():
    # During a refresh (rows_may_disagree=True), a row whose hitter left the snapshot doesn't
    # stop the build, even if no remaining hitter plays for their team; banned sources still fail.
    hitters = [hitter(1, "Sam Slugger", team="BOS")]
    dropped = team_control(9, "Nobody Known")
    dropped["team"]["abbreviation"] = "TEX"
    banned = free_agent(10, "Bad Source")
    banned["contract"]["sources"][0]["url"] = "https://www.spotrac.com/mlb/contracts/"

    assert check(free_agent(1, "Sam Slugger"), dropped, hitters=hitters,
                 rows_may_disagree=True) == []
    assert check(free_agent(1, "Sam Slugger"), dropped, banned, hitters=hitters,
                 rows_may_disagree=True) == [
        "Row 3, Bad Source (10): https://www.spotrac.com/mlb/contracts/ is Spotrac, which "
        "contract rows never cite.",
    ]


def test_a_row_whose_name_isnt_the_snapshots_name_for_its_hitter_is_a_problem():
    # Most likely a mistyped MLBAM ID that belongs to another target.
    hitters = [hitter(1, "Sam Slugger"), hitter(2, "Pat Slapper")]

    assert check(free_agent(2, "Sam Slugger"), hitters=hitters, pools={"RIV": pool(2)}) == [
        "Row 1, Sam Slugger (2): the snapshot's hitter with this MLBAM ID is Pat Slapper.",
    ]


def test_a_second_row_for_the_same_hitter_is_a_problem():
    hitters = [hitter(1, "Sam Slugger"), hitter(2, "Pat Slapper")]

    assert check(free_agent(1, "Sam Slugger"), free_agent(2, "Pat Slapper"),
                 free_agent(1, "Sam Slugger"), hitters=hitters) == [
        "Row 3, Sam Slugger (1): row 1 is for them too.",
    ]


def test_a_malformed_row_is_a_problem_and_the_other_rows_are_still_checked():
    hitters = [hitter(1, "Sam Slugger"), hitter(2, "Pat Slapper"), hitter(3, "Lee Leadoff")]
    misspelled = free_agent(2, "Pat Slapper")
    misspelled["contract"]["source"] = misspelled["contract"].pop("sources")

    assert check(free_agent(1, "Sam Slugger"), misspelled, free_agent(3, "Lee Leadoff"),
                 hitters=hitters, pools={"RIV": pool(1, 2)}) == [
        "Row 2, Pat Slapper (2): contract.free agent.sources: Field required.",
        "Row 2, Pat Slapper (2): contract.free agent.source: Extra inputs are not permitted.",
        "Row 3, Lee Leadoff (3): they aren't any club's target.",
    ]


def team_control(mlbam_id: int, name: str, last_season: int = 2029) -> dict:
    """A well-formed row for a hitter under team control through `last_season`, as a report
    states it."""
    return {"mlbam_id": mlbam_id, "name": name,
            "team": {"abbreviation": "BOS", "sources": [report(f"{mlbam_id}-roster")]},
            "contract": {"kind": "team control", "last_season": last_season,
                         "sources": [report(f"{mlbam_id}-control")]}}


def test_a_row_with_no_source_for_its_contract_or_its_team_is_a_problem():
    hitters = [hitter(1, "Sam Slugger"), hitter(2, "Pat Slapper")]
    unsourced_contract = free_agent(1, "Sam Slugger")
    unsourced_contract["contract"]["sources"] = []
    unsourced_team = team_control(2, "Pat Slapper")
    unsourced_team["team"]["sources"] = []

    assert check(unsourced_contract, unsourced_team, hitters=hitters) == [
        "Row 1, Sam Slugger (1): contract.free agent.sources: List should have at least 1 item "
        "after validation, not 0.",
        "Row 2, Pat Slapper (2): team.sources: List should have at least 1 item after "
        "validation, not 0.",
    ]


def test_a_row_citing_a_contract_database_or_mlbtrs_arbitration_projections_is_a_problem():
    # ADR-0002: rows come from news reports and club announcements. MLB Trade Rumors may be
    # cited for a contract's terms and a hitter's status, but never its arbitration projections.
    cited = {
        1: "https://www.spotrac.com/mlb/contracts/_/team/bos",
        2: "https://legacy.baseballprospectus.com/compensation/cots/al-east/boston-red-sox/",
        3: "https://blogs.fangraphs.com/the-slugger-deal/",
        4: "https://www.baseball-reference.com/players/s/sluggsa01.shtml",
        5: "https://www.mlbtraderumors.com/2026/10/mlb-arbitration-salary-projections-2027.html",
        6: "https://www.mlbtraderumors.com/2026/10/projected-arbitration-salaries-for-2027.html",
        7: "https://www.mlbtraderumors.com/2026/10/arb-projections-2027.html",
        8: "https://www.mlbtraderumors.com/Arbitration-Projections.html",
        9: "https://www.mlbtraderumors.com/2026/11/red-sox-avoid-arbitration-with-sam-slugger.html",
    }
    hitters = [hitter(mlbam_id, f"Hitter {mlbam_id}") for mlbam_id in cited]
    rows = [team_control(mlbam_id, f"Hitter {mlbam_id}") for mlbam_id in cited]
    for row in rows:
        row["contract"]["sources"][0]["url"] = cited[row["mlbam_id"]]

    assert check(*rows, hitters=hitters) == [
        f"Row {mlbam_id}, Hitter {mlbam_id} ({mlbam_id}): {cited[mlbam_id]} is {source}, which "
        f"contract rows never cite."
        for mlbam_id, source in [(1, "Spotrac"), (2, "Cot's"), (3, "FanGraphs"),
                                 (4, "Baseball-Reference")]
    ] + [
        f"Row {mlbam_id}, Hitter {mlbam_id} ({mlbam_id}): {cited[mlbam_id]} is MLB Trade Rumors' "
        f"arbitration projections, which contract rows never cite."
        for mlbam_id in (5, 6, 7, 8)
    ]


def test_a_free_agent_with_a_team_or_anyone_else_without_one_is_a_problem():
    hitters = [hitter(1, "Sam Slugger"), hitter(2, "Pat Slapper")]
    signed = free_agent(1, "Sam Slugger")
    signed["team"] = {"abbreviation": "BOS", "sources": [report("1-roster")]}
    teamless = team_control(2, "Pat Slapper")
    teamless["team"] = None

    assert check(signed, teamless, hitters=hitters) == [
        "Row 1, Sam Slugger (1): a free agent has no team as of the lockout, so their team is "
        "null.",
        "Row 2, Pat Slapper (2): only a free agent or a hitter who signed overseas has no "
        "team as of the lockout.",
    ]


def guaranteed(mlbam_id: int, name: str, salaries: Sequence[int], options: Sequence[int] = (),
               opt_outs_after: Sequence[int] = ()) -> dict:
    """A row for a hitter on a guaranteed contract: $20 million for each season in `salaries`,
    club options on `options`, and opt-outs after `opt_outs_after`."""
    return {"mlbam_id": mlbam_id, "name": name,
            "team": {"abbreviation": "BOS", "sources": [report(f"{mlbam_id}-signs")]},
            "contract": {
                "kind": "guaranteed contract",
                "salaries": [{"season": season, "dollars": 20_000_000} for season in salaries],
                "options": [{"season": season, "kind": "club", "price": 22_000_000,
                             "buyout": 1_000_000} for season in options],
                "opt_outs_after": list(opt_outs_after),
                "sources": [report(f"{mlbam_id}-signs")],
            }}


def test_a_guaranteed_contract_whose_seasons_dont_follow_one_another_is_a_problem():
    # The guaranteed seasons come first, then the options, a season apart, so the valuation
    # finds a salary or an option for every season until the contract ends.
    hitters = [hitter(mlbam_id, f"Hitter {mlbam_id}") for mlbam_id in range(1, 6)]

    assert check(guaranteed(1, "Hitter 1", [2027, 2028], options=[2029, 2030]),
                 guaranteed(2, "Hitter 2", [2027, 2029]),
                 guaranteed(3, "Hitter 3", [2027, 2028], options=[2028]),
                 guaranteed(4, "Hitter 4", [2027], options=[2029]),
                 guaranteed(5, "Hitter 5", [], options=[2027]),
                 hitters=hitters) == [
        "Row 2, Hitter 2 (2): contract.guaranteed contract: its seasons must follow one another, "
        "the guaranteed ones and then the options, but they're 2027 and 2029.",
        "Row 3, Hitter 3 (3): contract.guaranteed contract: its seasons must follow one another, "
        "the guaranteed ones and then the options, but they're 2027 and 2028, then an option on "
        "2028.",
        "Row 4, Hitter 4 (4): contract.guaranteed contract: its seasons must follow one another, "
        "the guaranteed ones and then the options, but they're 2027, then an option on 2029.",
        "Row 5, Hitter 5 (5): contract.guaranteed contract.salaries: List should have at least 1 "
        "item after validation, not 0.",
    ]


def test_an_opt_out_that_isnt_between_two_guaranteed_seasons_is_a_problem():
    # The hitter opts out of the guaranteed seasons after it. One before an option season would
    # be the player's choice on the team's option, and one before 2027 was decided before the
    # lockout.
    hitters = [hitter(mlbam_id, f"Hitter {mlbam_id}") for mlbam_id in range(1, 5)]

    assert check(guaranteed(1, "Hitter 1", [2027, 2028, 2029], opt_outs_after=[2027, 2028]),
                 guaranteed(2, "Hitter 2", [2027, 2028], options=[2029], opt_outs_after=[2028]),
                 guaranteed(3, "Hitter 3", [2027, 2028], opt_outs_after=[2028]),
                 guaranteed(4, "Hitter 4", [2027, 2028], opt_outs_after=[2026]),
                 hitters=hitters) == [
        "Row 2, Hitter 2 (2): contract.guaranteed contract: an opt-out after 2028 must come "
        "between two of its guaranteed seasons.",
        "Row 3, Hitter 3 (3): contract.guaranteed contract: an opt-out after 2028 must come "
        "between two of its guaranteed seasons.",
        "Row 4, Hitter 4 (4): contract.guaranteed contract: an opt-out after 2026 must come "
        "between two of its guaranteed seasons.",
    ]


def test_a_contract_that_doesnt_start_from_the_first_projected_season_is_a_problem():
    # A row gives what's owed from the hitter's first projected season, 2027, on. Team control
    # ending in 2026 would make them a free agent, and a 2026 salary was paid before the lockout.
    hitters = [hitter(mlbam_id, f"Hitter {mlbam_id}") for mlbam_id in range(1, 6)]

    assert check(team_control(1, "Hitter 1", last_season=2027),
                 team_control(2, "Hitter 2", last_season=2026),
                 guaranteed(3, "Hitter 3", [2027, 2028]),
                 guaranteed(4, "Hitter 4", [2026, 2027]),
                 guaranteed(5, "Hitter 5", [2028, 2029]),
                 hitters=hitters) == [
        "Row 2, Hitter 2 (2): their team control ends in 2026, before their first projected "
        "season, 2027.",
        "Row 4, Hitter 4 (4): their guaranteed seasons start in 2026, but a row gives them from "
        "their first projected season, 2027.",
        "Row 5, Hitter 5 (5): their guaranteed seasons start in 2028, but a row gives them from "
        "their first projected season, 2027.",
    ]


def test_a_negative_salary_option_price_or_buyout_is_a_problem():
    hitters = [hitter(1, "Sam Slugger")]
    row = guaranteed(1, "Sam Slugger", [2027], options=[2028])
    row["contract"]["salaries"][0]["dollars"] = -1
    row["contract"]["options"][0] |= {"price": -1, "buyout": -1}

    assert check(row, hitters=hitters) == [
        f"Row 1, Sam Slugger (1): contract.guaranteed contract.{field}: Input should be greater "
        f"than or equal to 0."
        for field in ["salaries.0.dollars", "options.0.price", "options.0.buyout"]
    ]


def test_a_team_no_hitter_in_the_snapshot_plays_for_is_a_problem():
    # Most likely a mistyped abbreviation, which would decide wrongly whether a hitter is on the
    # club once contracts enter the snapshot.
    hitters = [hitter(1, "Sam Slugger", team="BOS"), hitter(2, "Pat Slapper", team="SEA")]
    mistyped = team_control(1, "Sam Slugger")
    mistyped["team"]["abbreviation"] = "BSN"
    moved = team_control(2, "Pat Slapper")

    assert check(mistyped, moved, hitters=hitters) == [
        "Row 1, Sam Slugger (1): no hitter in the snapshot plays for BSN.",
    ]
