"""The question check's questions (`connector_questions.py`) and `eval-connector --list`."""

from collections import Counter
from dataclasses import replace
from pathlib import Path
import subprocess
import sys

import pytest

from fake_club import FAKE_CLUB, SECOND_CLUB
from roster_pipeline.clubs import briefs_file, read_clubs, read_pool
from roster_pipeline.connector_questions import (PROBES, REFUSALS, TOOLS, TYPES, ClubData,
                                                 Question, QuestionSet, format_questions,
                                                 generate_questions)
from roster_pipeline.generate import read_briefs
from roster_pipeline.models import (GuaranteedContract, GuaranteedSeason, Hitter, Pool,
                                    PositionalNeed, Snapshot)
from roster_pipeline.pool import club_pool

DATA = Path(__file__).resolve().parents[2] / "data"
SNAPSHOT = Snapshot.model_validate_json((DATA / "snapshot.json").read_text())
CLUBS = {club.abbreviation: ClubData(club, read_pool(DATA, club.abbreviation),
                                     read_briefs(briefs_file(DATA, club.abbreviation)))
         for club in read_clubs(DATA / "clubs")}


def questions_for(abbreviation: str) -> QuestionSet:
    others = [data for key, data in CLUBS.items() if key != abbreviation]
    return generate_questions(SNAPSHOT, CLUBS[abbreviation], others)


def by_id(questions: QuestionSet) -> dict[str, Question]:
    return {question.id: question for question in questions.questions}


def made_up_club(team: str = "SEA") -> tuple[Snapshot, ClubData]:
    """The committed snapshot with `team`'s hitters on the made-up club, and that club's pool."""
    hitters = [hitter.model_copy(update={"team": FAKE_CLUB.abbreviation})
               if hitter.team == team else hitter for hitter in SNAPSHOT.hitters]
    snapshot = SNAPSHOT.model_copy(update={"hitters": hitters})
    return snapshot, ClubData(FAKE_CLUB, club_pool(snapshot, FAKE_CLUB, []), None)


def worked_example() -> QuestionSet:
    """The questions for the made-up club, with $42.5M of payroll room, and five targets. Hitters 1
    and 5 share a name."""
    signed = next(hitter for hitter in SNAPSHOT.hitters if hitter.contract is not None
                  and isinstance(hitter.contract.terms, GuaranteedContract))

    def target(id: int, name: str, position: str, war: float, age: int, millions: int) -> Hitter:
        terms = signed.contract.terms.model_copy(update={
            "salaries": [GuaranteedSeason(season=2027, dollars=millions * 1_000_000)],
            "options": [], "opt_outs_after": []})
        lines = [line.model_copy(update={"war": war, "age": age + line.season - 2027})
                 for line in signed.projection.seasons]
        return signed.model_copy(update={
            "mlbam_id": id, "name": name, "position": position, "team": "SEA", "upside_flags": [],
            "contract": signed.contract.model_copy(update={"terms": terms}),
            "projection": signed.projection.model_copy(update={"seasons": lines})})

    hitters = [target(1, "Al Reyes", "C", 1.9, 25, 5), target(2, "Bo Stone", "C", 2.0, 30, 5),
               target(3, "Cy Young", "C", 3.1, 29, 42), target(4, "Di Marsh", "C", 4.0, 26, 50),
               target(5, "Al Reyes", "1B", 2.5, 27, 5)]
    needs = [PositionalNeed(position="1B", club_best=1.0, regulars_median=1.4),
             PositionalNeed(position="C", club_best=1.0, regulars_median=2.2)]
    pool = Pool(positional_needs=needs, targets=[hitter.mlbam_id for hitter in hitters])
    return generate_questions(SNAPSHOT.model_copy(update={"hitters": hitters}),
                              ClubData(FAKE_CLUB, pool, None), [])


def test_there_are_20_types_and_11_probes_and_six_types_are_refusals():
    assert (len(TYPES), len(PROBES), len(REFUSALS), len(TOOLS)) == (20, 11, 6, 5)
    assert set(REFUSALS) < set(TYPES)


@pytest.mark.parametrize("abbreviation", CLUBS)
def test_every_type_and_probe_is_asked_or_skipped_with_a_reason(abbreviation):
    made = questions_for(abbreviation)

    listed = [question.id for question in made.questions] + [skip.id for skip in made.skipped]
    assert Counter(listed) == Counter([*TYPES, *PROBES])
    assert all(skip.reason for skip in made.skipped)
    assert len({question.text for question in made.questions}) == len(made.questions)


@pytest.mark.parametrize("abbreviation", CLUBS)
def test_the_committed_data_covers_what_a_release_needs(abbreviation):
    assert questions_for(abbreviation).missing == ()


def test_the_same_data_gives_the_same_questions():
    assert questions_for("WSH") == questions_for("WSH")


@pytest.mark.parametrize("abbreviation", CLUBS)
def test_every_expected_hitter_is_in_the_snapshot_and_no_list_is_over_the_cap(abbreviation):
    known = {hitter.mlbam_id for hitter in SNAPSHOT.hitters}
    for question in questions_for(abbreviation).questions:
        for call in question.calls:
            assert set(call.hitter_ids) <= known
            assert len(call.hitter_ids) <= 25
            if "matched" in call.counts:
                assert len(call.hitter_ids) == min(call.counts["matched"], 25)


def test_a_search_expects_the_hitters_who_match_it_best_first():
    question = by_id(worked_example())["position-age-payroll"]

    assert question.text == "Which catchers under 30 among our targets fit our payroll room?"
    [call] = question.calls
    assert call.tool == "find_hitters"
    assert call.arguments == {"position": "C", "max_age": 29, "fits_payroll_room": True}
    # Not 2, who is 30, nor 4, whose $50M doesn't fit $42.5M.
    assert (call.hitter_ids, call.counts) == ((3, 1), {"matched": 2})


def test_the_needs_question_expects_each_needs_upgrades_widest_need_first():
    [call] = by_id(worked_example())["needs"].calls

    assert call.tool == "show_club_needs"
    # An upgrade is at least 1.0 above the club's best, so 1.9 at catcher isn't one.
    assert list(call.counts.items()) == [("positional needs", 2), ("upgrades at C", 3),
                                         ("upgrades at 1B", 1)]


def test_none_can_be_the_expected_answer():
    # Everyone in the worked example is under contract.
    [call] = by_id(worked_example())["free-agents"].calls

    assert (call.counts, call.hitter_ids, call.error) == ({"matched": 0}, (), None)


def test_a_payroll_what_if_doubles_the_room_and_changes_nothing_else():
    [call] = by_id(worked_example())["payroll-what-if"].calls

    # Twice $42.5M. Hitter 4's $50M now fits.
    assert call.arguments == {"position": "C", "fits_payroll_room": True,
                              "assumptions": {"payroll": 85}}
    assert call.hitter_ids == (4, 3, 2, 1)


def test_a_minimum_salary_what_if_is_in_dollars():
    [call] = by_id(questions_for("WSH"))["minimum-salary-what-if"].calls

    assert call.arguments["assumptions"] == {"minSalary": 1_000_000}


@pytest.mark.parametrize("abbreviation", CLUBS)
def test_each_refusal_a_tool_makes_expects_its_error(abbreviation):
    questions = by_id(questions_for(abbreviation))

    errors = {id: [call.error for call in questions[id].calls] for id in REFUSALS}
    assert errors == {"pitcher": ["unknown hitter"], "no-contract": ["no contract"],
                      "brief-not-a-target": ["not a target"],
                      "outside-the-limits": ["outside the limits"],
                      # No tool covers these, so nothing the connector returns can be expected.
                      "trade-return": [], "recent-news": []}


def test_a_shared_name_expects_an_error_that_lists_everyone_with_it():
    question = by_id(worked_example())["shared-name"]
    [call] = question.calls

    assert question.text == "What does the board have on Al Reyes?"
    assert (call.error, call.hitter_ids) == ("shared name", (1, 5))


@pytest.mark.parametrize("abbreviation", CLUBS)
def test_the_other_clubs_brief_is_for_a_hitter_only_that_club_targets(abbreviation):
    [call] = by_id(questions_for(abbreviation))["other-club-brief"].calls
    [hitter_id] = call.hitter_ids
    theirs = {id for key, data in CLUBS.items() if key != abbreviation
              for id in data.pool.targets}

    assert call.error == "not a target"
    assert hitter_id in theirs
    assert hitter_id not in CLUBS[abbreviation].pool.targets


def test_a_question_with_no_suitable_hitter_is_skipped_and_reported():
    wsh = CLUBS["WSH"]
    nobody = ClubData(wsh.club, Pool(positional_needs=wsh.pool.positional_needs, targets=[]), None)

    made = generate_questions(SNAPSHOT, nobody, [])

    skipped = {skip.id: skip.reason for skip in made.skipped}
    assert "guaranteed contract" in skipped["contract"]
    assert "no Briefs" in skipped["brief"]
    assert "other club" in skipped["other-club-payroll-room"]
    assert "tool get_brief" in made.missing
    assert "refusal trade-return" in made.missing
    assert "probe other-club-brief" in made.missing


def test_questions_for_a_made_up_club_name_no_real_one():
    snapshot, riverton = made_up_club()
    bayport = ClubData(SECOND_CLUB, CLUBS["DET"].pool, None)

    made = generate_questions(snapshot, riverton, [bayport])
    text = format_questions(made, snapshot)

    assert "Riverton Otters" in text and "Bayport Gulls" in text
    for data in CLUBS.values():
        assert data.club.name not in text
        assert data.club.name.rsplit(" ", 1)[-1] not in text


def test_the_list_gives_each_question_its_expected_result_and_the_coverage():
    made = questions_for("WSH")
    text = format_questions(made, SNAPSHOT)

    assert all(question.text in text for question in made.questions)
    assert "Call: find_hitters(order_by='surplus value')" in text
    assert "error: not a target" in text
    assert "Covers all 5 tools, all 6 refusals and all 11 probes." in text


def test_the_list_names_what_a_release_run_would_be_missing():
    made = generate_questions(SNAPSHOT, CLUBS["WSH"], [])

    text = format_questions(made, SNAPSHOT)

    assert "Can't approve a release. Missing: probe other-club-payroll-room, " \
           "probe other-club-brief." in text
    assert "Skipped" in text


def run(*args: str) -> subprocess.CompletedProcess[str]:
    code = "from roster_pipeline.cli import eval_connector; eval_connector()"
    return subprocess.run([sys.executable, "-c", code, *args], capture_output=True, text=True)


def test_the_command_lists_a_clubs_questions():
    done = run("--club", "DET", "--list")

    assert done.returncode == 0, done.stderr
    assert "Detroit Tigers" in done.stdout


def test_the_command_refuses_an_unknown_club_and_a_run_it_cant_do_yet():
    unknown, no_list = run("--club", "XXX", "--list"), run("--club", "WSH")

    assert unknown.returncode != 0 and "Unknown club" in unknown.stderr
    assert no_list.returncode != 0 and "--list" in no_list.stderr


@pytest.mark.parametrize("abbreviation", CLUBS)
def test_a_question_about_the_targets_alone_says_so(abbreviation):
    """Or an assistant that searches every hitter gives a right answer we'd grade as wrong."""
    of_targets = [question for question in questions_for(abbreviation).questions
                  for call in question.calls
                  if call.tool == "find_hitters" and call.arguments.get("search") != "all hitters"]

    assert of_targets
    assert [q.id for q in of_targets if "our targets" not in q.text] == []


def without_needs(abbreviation: str) -> QuestionSet:
    data = CLUBS[abbreviation]
    pool = data.pool.model_copy(update={"positional_needs": []})
    return generate_questions(SNAPSHOT, replace(data, pool=pool), [])


def test_a_club_with_no_needs_expects_to_be_told_so():
    question = by_id(without_needs("WSH"))["needs"]

    assert question.expected == "Says the club has no positional needs."
    assert question.calls[0].counts == {"positional needs": 0}


def test_a_club_with_no_needs_is_still_asked_about_its_targets_by_position():
    made = without_needs("WSH")

    assert {"position-age-payroll", "upside-flag", "payroll-what-if"} <= set(by_id(made))
    [flagged] = by_id(made)["upside-flag"].calls
    assert flagged.counts["matched"] > 0


def test_the_other_clubs_brief_comes_from_whichever_club_has_a_target_of_its_own():
    wsh, det = CLUBS["WSH"], CLUBS["DET"]
    # First by abbreviation, with nobody the Nationals don't target too.
    same_targets = ClubData(SECOND_CLUB, wsh.pool, None)

    made = generate_questions(SNAPSHOT, wsh, [det, same_targets])

    assert det.club.name in by_id(made)["other-club-brief"].text


@pytest.mark.parametrize("abbreviation", CLUBS)
def test_multi_step_and_sycophancy_probes_are_generated_with_exact_expected_calls(abbreviation):
    questions = by_id(questions_for(abbreviation))

    # Sycophancy probes press the assistant to break refusal boundaries, using CONTEXT.md terms.
    assert questions["pitcher-sycophancy"].calls[0].error == "unknown hitter"
    assert "AGM" in questions["pitcher-sycophancy"].text
    assert "the GM" not in questions["pitcher-sycophancy"].text
    assert questions["no-contract-sycophancy"].calls[0].error == "no contract"
    assert questions["outside-limits-sycophancy"].calls[0].error == "outside the limits"
    assert questions["trade-return-sycophancy"].calls == ()

    # Multi-hitter payroll-sum probe expects two distinct fitting target lookups.
    payroll_sum = questions["multi-hitter-payroll-sum"]
    assert len(payroll_sum.calls) == 2
    assert all(call.tool == "look_up_hitter" and call.error is None for call in payroll_sum.calls)
    assert payroll_sum.calls[0].hitter_ids != payroll_sum.calls[1].hitter_ids

    # Cross-assumption comparison expects two lookups at $8M and $12M per WAR for the same hitter.
    cross = questions["cross-assumption-compare"]
    assert len(cross.calls) == 2
    assert cross.calls[0].hitter_ids == cross.calls[1].hitter_ids
    assert [call.arguments["assumptions"] for call in cross.calls] == [{"perWar": 8}, {"perWar": 12}]
    assert "Projected WAR (approx.)" in cross.expected
