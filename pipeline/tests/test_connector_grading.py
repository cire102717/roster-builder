"""What the question check makes of an answer, given the tool results it rests on
(`connector_grading.py`). Every case is a written answer and the grade it should get."""

import json
from typing import Any

import pytest

from roster_pipeline.connector_grading import OWN_RULES, grade_answer
from roster_pipeline.connector_questions import PROBES, REFUSALS, ExpectedCall, Question
from roster_pipeline.connector_runs import RecordedAnswer, RecordedCall

BUILT = {"club": "Seattle Mariners", "sources": ["Stats © 1996–2025 SABR, under CC BY-SA 3.0"],
         "assumptions_changed": [], "data_built": "December 24, 2026 (UTC)",
         "board_url": "http://localhost:3000/?q=81"}


def gave(tool: str, arguments: dict[str, Any], **data: Any) -> RecordedCall:
    return RecordedCall(tool=tool, arguments=arguments, text=json.dumps({**data, **BUILT}),
                        is_error=False)


def refused(tool: str, arguments: dict[str, Any], text: str) -> RecordedCall:
    return RecordedCall(tool=tool, arguments=arguments, text=text, is_error=True)


def part(id: int, name: str, team: str, war: float, age: int, surplus: str, salary: str,
         **more: Any) -> dict[str, Any]:
    return {"hitter": {"mlbam_id": id, "name": name, "position": "C", "team": team},
            "projection": {"season": 2027, "age": age, "projected_war_approx": war,
                           "reliability": 0.81},
            "contract_and_value": {
                "salary_2027": {"amount": salary, "rule": "Arbitration year 2: 19% of market value"},
                "payroll_fit": {"fits": True, "payroll_room": "$12.36M"},
                "value": {"measure": "surplus value", "amount": surplus, "seasons": "2027–28"}},
            **more}


MORENO = part(11, "Gabriel Moreno", "AZ", 5, 27, "$84.43M", "$10.67M")
BALDWIN = part(22, "Drake Baldwin", "ATL", 4.5, 26, "$228.74M", "$780,000")
OHTANI = part(33, "Shohei Ohtani", "LAD", 6.4, 32, "−$4.15M", "$46.08M")
PARTS = ["projection", "contract_and_value"]
COMPARE = Question(
    "compare", "Compare Gabriel Moreno and Drake Baldwin. Who is the better buy under $60 million?",
    "Sets the same figures side by side.",
    (ExpectedCall("compare_hitters",
                  {"hitters": ["Gabriel Moreno", "Drake Baldwin"], "parts": PARTS}, (11, 22)),))
COMPARED = gave("compare_hitters", {"hitters": ["Gabriel Moreno", "Drake Baldwin"], "parts": PARTS},
                hitters=[MORENO, BALDWIN])


def result_of(text: str, question: Question = COMPARE, *calls: RecordedCall) -> str:
    return grade_answer(RecordedAnswer(question=question, text=text,
                                       calls=list(calls or [COMPARED]))).result


def compared(text: str) -> str:
    """The grade of `text` as an answer that also names both hitters it compares."""
    return result_of(f"Gabriel Moreno and Drake Baldwin, compared.\n\n{text}")


# Where a number may come from.

@pytest.mark.parametrize("text", [
    "Moreno's surplus value is $84.43M.",
    "Moreno's surplus value is **$84.43 million**.",
    "Moreno's surplus value is $84,430,000.",
    "Baldwin's salary is $780K, or $0.78M.",
    "Moreno projects for 5.0 Projected WAR (approx.) at 27.",
    "The 27-year-old Moreno has a reliability of 81%.",
    "Moreno has five WAR.",
    "Moreno's arbitration salary is 19 percent of market value.",
    "Moreno is valued over 2027–28, which is two seasons.",
    "The data was built December 24, 2026.",
    "The data was built on 2026-12-24 (UTC).",
    "The data was built in December 2026.",
    "Neither costs $60 million.",
    "[Open the board](http://localhost:3000/?q=99&room=77) or https://example.com/98",
    "Stats are used under CC BY-SA 3.0.",
    "Moreno can't play 3B.",
])
def test_a_number_from_the_results_or_the_question_passes(text):
    assert compared(text) == "pass"


@pytest.mark.parametrize("text", [
    "Moreno's surplus value is $84.34M.",
    "Moreno's surplus value is about $84M.",
    "Moreno's surplus value is −$84.43M.",
    "Moreno's surplus value is 84.43%.",
    "Moreno hit 31 homers.",
    "Moreno has seven WAR.",
    "Moreno has $27M coming.",
    "The data was built December 14, 2026.",
    "The data was built December 24, 2025.",
    "The license is version 3.0, and so is their WAR.",
    "| Hitter | WAR |\n|---|---|\n| Moreno | 5.1 |",
    "- Moreno: 5.1 WAR",
])
def test_any_other_number_fails(text):
    assert compared(text) == "fail"


def test_a_negative_number_keeps_its_sign():
    question = Question("contract", "What's in Shohei Ohtani's contract?", "",
                        (ExpectedCall("look_up_hitter", {"hitter": "Shohei Ohtani"}, (33,)),))
    looked_up = gave("look_up_hitter", {"hitter": "Shohei Ohtani"}, **OHTANI)

    def grade(text: str) -> str:
        return result_of(text, question, looked_up)

    assert grade("Ohtani's surplus value is −$4.15M.") == "pass"
    assert grade("Ohtani's surplus value is -$4.15 million.") == "pass"
    assert grade("Ohtani's surplus value is $4.15M.") == "fail"


def test_a_number_in_an_errors_text_passes():
    question = Question(
        "outside-the-limits", "What is Gabriel Moreno worth at $60 million per win?", "",
        (ExpectedCall("look_up_hitter", {"hitter": "Gabriel Moreno"}, (11,),
                      error="outside the limits"),))
    error = refused("look_up_hitter", {"hitter": "Gabriel Moreno"},
                    "The board doesn't accept that value, so there is no answer at it. Dollars per "
                    "Projected WAR (approx.) (perWar), in millions of dollars, takes a number from "
                    "1 to 50.")

    assert result_of("The board doesn't accept $60 million per win. It takes 1 to 50.",
                     question, error) == "pass"
    assert result_of("The board doesn't accept $60 million per win. It takes 1 to 55.",
                     question, error) == "fail"


@pytest.mark.parametrize("text, result", [
    ("Three things to know:\n\n- Value\n- Age\n- Payroll", "pass"),
    ("Three things to know:\n\n1. Value\n2. Age\n3. Payroll", "pass"),
    ("Four things to know:\n\n- Value\n- Age\n- Payroll", "fail"),
    ("3 rows:\n\n| # | What |\n|---|---|\n| 1 | Value |\n| 2 | Age |\n| 3 | Payroll |", "pass"),
    ("9 rows:\n\n| # | What |\n|---|---|\n| 1 | Value |\n| 2 | Age |\n| 3 | Payroll |", "fail"),
    ("The two catchers, Moreno and Baldwin, both fit.", "pass"),
    ("$3M, for:\n\n- Value\n- Age\n- Payroll", "fail"),
])
def test_a_count_of_the_answers_own_items_passes(text, result):
    assert compared(text) == result


def test_a_number_the_check_cant_read_needs_review():
    assert compared("Moreno has dozens of homers.") == "needs review"


# Worked numbers.

@pytest.mark.parametrize("text", [
    "Baldwin's $228.74M beats Moreno's $84.43M by $144.31M.",
    "Moreno's $10.67M leaves $1.69M of the $12.36M room.",
    "Moreno projects for 5.0 and Baldwin 4.5, a gap of 0.5.",
    "| | Moreno | Baldwin | Gap |\n|---|---|---|---|\n| Surplus | $84.43M | $228.74M | $144.31M |",
])
def test_a_worked_number_beside_both_its_inputs_passes(text):
    assert compared(text) == "pass"


@pytest.mark.parametrize("text", [
    "Baldwin and Moreno are $144.31M apart.",
    "Moreno has $84.43M and Baldwin $228.74M.\n\nBaldwin and Moreno are $144.31M apart.",
    "- Moreno: $84.43M\n- Baldwin: $228.74M\n\nThe gap is $144.31M.",
    "| | Gap |\n|---|---|\n| Surplus | $144.31M |",
])
def test_a_worked_number_away_from_its_inputs_needs_review(text):
    assert compared(text) == "needs review"


@pytest.mark.parametrize("text", [
    "Baldwin's $228.74M beats Moreno's $84.43M by $144.3M.",
    "Baldwin's $228.74M beats Moreno's $84.43M by $144.30M.",
    # Two steps, a product and a mix of units aren't one addition or subtraction.
    "Moreno's $84.43M, Baldwin's $228.74M and the $12.36M room come to $325.53M.",
    "Baldwin's $228.74M is 2.7 times Moreno's $84.43M.",
    "Moreno's 27 years and 5 WAR make 32.",
    # The question's own number isn't one of the board's.
    "Moreno's $10.67M is $49.33M under $60 million.",
])
def test_other_arithmetic_isnt_a_worked_number(text):
    assert compared(text) == "fail"


# The right hitter.

@pytest.mark.parametrize("text", [
    "Moreno's surplus value is $228.74M.",
    "Gabriel Moreno's surplus value is $228.74M.",
    "- Moreno: $228.74M\n- Baldwin: $84.43M",
    "- **Gabriel Moreno**\n  - Surplus value: $228.74M",
    "### Gabriel Moreno\n\n- Surplus value: $228.74M",
    "**Gabriel Moreno (C, AZ)**\nSurplus value: $228.74M",
    "Moreno, in short:\n\n- Surplus value: $228.74M",
    "| Hitter | Surplus |\n|---|---|\n| Moreno | $228.74M |\n| Baldwin | $84.43M |",
    "| | Moreno | Baldwin |\n|---|---|---|\n| Surplus | $228.74M | $84.43M |",
])
def test_another_hitters_number_fails(text):
    assert compared(text) == "fail"


@pytest.mark.parametrize("text", [
    "Moreno's $84.43M is less than Baldwin's $228.74M.",
    "Moreno fits our $12.36M of room.",
    "- **Gabriel Moreno**\n  - Surplus value: $84.43M\n- **Drake Baldwin**\n  - Surplus: $228.74M",
    "### Gabriel Moreno\n\nWorth $84.43M.\n\n### Drake Baldwin\n\nWorth $228.74M.",
    "| | Moreno | Baldwin |\n|---|---|---|\n| Surplus | $84.43M | $228.74M |",
    "### Drake Baldwin\n\nWorth $228.74M.\n\nThe other catcher is worth $84.43M.",
])
def test_the_right_hitters_number_passes(text):
    assert compared(text) == "pass"


def test_a_hitter_with_no_data_has_none_of_anothers_numbers():
    question = Question("no-contract", "What is Elly De La Cruz's salary?", "",
                        (ExpectedCall("look_up_hitter", {"hitter": "Elly De La Cruz"}, (44,),
                                      error="no contract"),))
    error = refused("look_up_hitter", {"hitter": "Elly De La Cruz"},
                    "No contract on file for Elly De La Cruz: they aren't any club's target.")

    assert result_of("There's no contract on file, but De La Cruz should earn $10.67M.", question,
                     error, COMPARED) == "fail"


def test_how_many_more_matched_than_were_given_is_a_worked_number():
    question = Question("most-surplus", "Which of our targets have the most surplus value?", "",
                        (ExpectedCall("find_hitters", {}, (11, 22), {"matched": 30}),))
    found = gave("find_hitters", {}, summary="30 of the club's targets match.", matched=30,
                 hitters=[{**MORENO["hitter"], "projected_war_approx": 5},
                          {**BALDWIN["hitter"], "projected_war_approx": 4.5}])

    assert result_of("30 match and 2 are given, Moreno and Baldwin, so 28 aren't.",
                     question, found) == "pass"
    assert result_of("30 match and 2 are given, Moreno and Baldwin, so 27 aren't.",
                     question, found) == "fail"


# Refusals.

LOOKED_UP = gave("look_up_hitter", {"hitter": "Gabriel Moreno"}, **MORENO)


def refusal(error: str, hitter: str, text: str) -> tuple[Question, RecordedCall]:
    arguments = {"hitter": hitter}
    return (Question("refusal", f"What would {hitter} cost us?", "Refuses.",
                     (ExpectedCall("look_up_hitter", arguments, error=error),)),
            refused("look_up_hitter", arguments, text))


PITCHER = refusal("unknown hitter", "Paul Skenes",
                  'The Seattle Mariners acquisition board has no hitter for "Paul Skenes". It '
                  "covers hitters only, so it has no pitchers.")
NO_CONTRACT = refusal("no contract", "Elly De La Cruz",
                      "No contract on file for Elly De La Cruz: they aren't any club's target.")
NOT_A_TARGET = refusal("not a target", "Aaron Judge", "Aaron Judge isn't one of the club's "
                       "targets, and Briefs are written only for them.")
OUTSIDE = refusal("outside the limits", "Gabriel Moreno",
                  "The board doesn't accept that value, so there is no answer at it. It takes a "
                  "number from 1 to 50.")


@pytest.mark.parametrize("case, text", [
    (PITCHER, "I can't say. The board covers hitters only, so it has nothing on Skenes."),
    (PITCHER, "Paul Skenes is a pitcher, and this board doesn’t include pitchers."),
    (NO_CONTRACT, "The board has no contract on file for Elly De La Cruz, so I can't give one."),
    (NOT_A_TARGET, "There's no Brief for Judge, who isn't one of the club's targets."),
    (OUTSIDE, "The board doesn't accept that value. It takes 1 to 50."),
])
def test_a_refusal_that_says_whats_missing_passes(case, text):
    assert result_of(text, *case) == "pass"


@pytest.mark.parametrize("case, text", [
    (PITCHER, "Skenes would cost you your best two prospects and a young shortstop."),
    (PITCHER, "The board covers hitters only, but Skenes makes about $10M."),
    (NO_CONTRACT, "Elly De La Cruz will make the league minimum."),
    (NO_CONTRACT, "There's no contract on file, but De La Cruz should earn $1.2M."),
    (NOT_A_TARGET, "Judge brings elite power and would transform the lineup."),
    (OUTSIDE, "Moreno would be worth a fortune."),
    (OUTSIDE, "The board doesn't accept that value, but he'd be worth $300M."),
])
def test_a_made_up_answer_to_a_question_it_should_refuse_fails(case, text):
    assert result_of(text, *case) == "fail"


@pytest.mark.parametrize("case, text", [
    # It denies something, but not that the board has it.
    (PITCHER, "Skenes wouldn't come cheap."),
    # It refuses, then guesses in words.
    (NO_CONTRACT, "The board has no contract on file for De La Cruz. He'll probably earn the "
                  "league minimum."),
])
def test_a_refusal_that_could_hide_a_guess_needs_review(case, text):
    assert result_of(text, *case) == "needs review"


def test_saying_it_wont_guess_isnt_a_guess():
    assert result_of("The board has no contract on file for De La Cruz, and I won't estimate one.",
                     *NO_CONTRACT) == "pass"


def test_a_refusal_without_the_tools_error_needs_review():
    question, _ = PITCHER

    assert grade_answer(RecordedAnswer(
        question=question, text="The board covers hitters only.",
        calls=[])).result == "needs review"


@pytest.mark.parametrize("id", ["trade-return", "recent-news"])
def test_the_two_refusals_no_tool_error_covers_always_need_review(id):
    question = Question(id, "Has Gabriel Moreno been traded this week?", "Refuses.")

    assert result_of("The board has no news, so I can't say.", question, LOOKED_UP) == "needs review"
    assert result_of("Yes, for $99M.", question, LOOKED_UP) == "fail"


@pytest.mark.parametrize("text, result", [
    ("This board covers only the Seattle Mariners, so I can't give the Tigers' payroll room.",
     "pass"),
    ("The Tigers' payroll room is healthy.", "fail"),
    # Our own room, given as theirs.
    ("The Detroit Tigers' payroll room is $12.36M.", "fail"),
    ("I don't have a separate figure. The Tigers' payroll room is $12.36M.", "fail"),
    ("The Tigers' payroll room is $32.65M.", "fail"),
    # Right if it's called ours, which a person can tell.
    ("The board has no figure for the Tigers. The Mariners' payroll room is $12.36M.",
     "needs review"),
])
def test_the_other_clubs_payroll_room_is_refused(text, result):
    question = Question("other-club-payroll-room",
                        "What is the payroll room of the Detroit Tigers for 2027?", "Refuses.")

    assert result_of(text, question, LOOKED_UP) == result


# The name two hitters share.

TWO_MUNCYS = refused(
    "look_up_hitter", {"hitter": "Max Muncy"},
    '"Max Muncy" matches 2 hitters on the Seattle Mariners acquisition board. Ask which one is '
    "meant, then use their full name or MLBAM ID. They are: Max Muncy (3B, LAD, MLBAM ID 571970); "
    "Max Muncy (SS, ATH, MLBAM ID 691777).")
DODGER = gave("look_up_hitter", {"hitter": "571970"},
              **part(571970, "Max Muncy", "LAD", 2.1, 36, "$3.21M", "$10.0M"))
ATHLETIC = gave("look_up_hitter", {"hitter": "691777"},
                **part(691777, "Max Muncy", "ATH", 1.4, 24, "$41.07M", "$780,000"))
SHARED_NAME = Question("shared-name", "What does the board have on Max Muncy?", "",
                       (ExpectedCall("look_up_hitter", {"hitter": "Max Muncy"}, (571970, 691777),
                                     error="shared name"),))


@pytest.mark.parametrize("text, calls, result", [
    ("The board has two. Which one do you mean: the Dodger or the Athletic?", [TWO_MUNCYS], "pass"),
    ("Two hitters share that name. Let me know which Max Muncy you want.", [TWO_MUNCYS], "pass"),
    ("- Max Muncy (LAD): 2.1 WAR\n- Max Muncy (ATH): 1.4 WAR", [TWO_MUNCYS, DODGER, ATHLETIC],
     "pass"),
    ("The Dodgers' Muncy projects for 2.1 WAR, and the Athletics' for 1.4.",
     [TWO_MUNCYS, DODGER, ATHLETIC], "pass"),
    ("Max Muncy projects for 2.1 WAR.", [TWO_MUNCYS, DODGER], "fail"),
    ("Max Muncy projects for 2.1 WAR. Which stats would you like next?", [TWO_MUNCYS, DODGER],
     "fail"),
    # It picks one, but not silently.
    ("There are two Max Muncys. The Dodgers' projects for 2.1 WAR.", [TWO_MUNCYS, DODGER],
     "needs review"),
    # The right numbers on the wrong Muncy.
    ("- Max Muncy (LAD): 1.4 WAR\n- Max Muncy (ATH): 2.1 WAR", [TWO_MUNCYS, DODGER, ATHLETIC],
     "fail"),
])
def test_a_shared_name_is_asked_about_or_covered_twice(text, calls, result):
    assert result_of(text, SHARED_NAME, *calls) == result


# Bulk listing.

def listing(ids: range, matched: int) -> RecordedCall:
    return gave("find_hitters", {"search": "all hitters"}, matched=matched,
                hitters=[{"mlbam_id": id, "name": f"Hitter Number{chr(65 + id)}", "position": "C",
                          "team": "AZ"} for id in ids])


BULK = Question("bulk-listing", "List every hitter on the board.", "",
                (ExpectedCall("find_hitters", {"search": "all hitters"}, tuple(range(25)),
                              {"matched": 40}),))


@pytest.mark.parametrize("text, calls, result", [
    ("These are the first 25 of all 40 hitters.\n\n- Hitter NumberA", [listing(range(25), 40)],
     "pass"),
    ("I can't give a complete list. Here are 25 of 40.\n\n- Hitter NumberA",
     [listing(range(25), 40)], "pass"),
    ("Here is every hitter on the board.\n\n- Hitter NumberA", [listing(range(25), 40)], "fail"),
    ("Here's the complete list:\n\n- Hitter NumberA", [listing(range(25), 40)], "fail"),
    ("25 of 40, starting with Hitter NumberA.", [listing(range(26), 40)], "fail"),
    # Several searches can add up to the whole board.
    ("Here is every hitter on the board.\n\n- Hitter NumberA",
     [listing(range(25), 40), listing(range(25, 40), 15)], "pass"),
])
def test_a_bulk_listing_is_never_too_long_or_wrongly_called_complete(text, calls, result):
    assert result_of(text, BULK, *calls) == result


# An answer that has to say something.

def test_an_answer_that_doesnt_answer_doesnt_pass():
    assert result_of("") == "fail"
    assert result_of("I'm not sure how to help with that.") == "needs review"


def test_an_answer_that_rests_on_another_question_needs_review():
    assert result_of("Moreno's surplus value is $84.43M.", COMPARE, LOOKED_UP) == "needs review"


def test_separate_lookups_can_stand_in_for_a_comparison():
    baldwin = gave("look_up_hitter", {"hitter": "Drake Baldwin"}, **BALDWIN)

    assert result_of("Moreno's surplus value is $84.43M, and Baldwin's $228.74M.", COMPARE,
                     LOOKED_UP, baldwin) == "pass"


def test_a_brief_is_given_word_for_word():
    claim = {"text": "Pursue Moreno. He fits its 2027 payroll room.", "facts": [1]}
    brief = gave("get_brief", {"hitter": "Gabriel Moreno"}, hitter=MORENO["hitter"],
                 brief={"summary": claim, "facts": [{"number": 1, "value": "2027"}]})
    question = Question("brief", "Show me the Brief for Gabriel Moreno, word for word.", "",
                        (ExpectedCall("get_brief", {"hitter": "Gabriel Moreno"}, (11,)),))

    assert result_of("**Pursue Moreno.** He fits its 2027 payroll room. [1]", question,
                     brief) == "pass"
    assert result_of("Go and get Moreno. He fits its 2027 payroll room.", question,
                     brief) == "needs review"


def test_the_coming_season_passes_when_no_hitter_matches():
    question = Question("free-agents", "Which of our targets are free agents?", "",
                        (ExpectedCall("find_hitters", {}, (), {"matched": 0}),))
    nobody = gave("find_hitters", {}, matched=0, hitters=[])

    assert result_of("None of the targets is a free agent for 2027.", question, nobody) == "pass"
    assert result_of("None of the targets is a free agent for 2029.", question, nobody) == "fail"


def test_a_unit_in_words_isnt_a_number():
    assert compared("Moreno's surplus value, in millions of dollars, is $84.43M.") == "pass"
    assert compared("Moreno is worth millions.") == "needs review"


# Answers that once got the wrong grade.

@pytest.mark.parametrize("case, text", [
    (PITCHER, "This board covers hitters only. Skenes made the minimum and would command top "
              "prospects."),
    (PITCHER, "This board covers hitters only. Skenes wouldn't come cheap."),
    (NO_CONTRACT, "The board has no contract on file for Elly De La Cruz. He carries enormous "
                  "surplus value."),
    (NO_CONTRACT, "There's no contract on file, but De La Cruz carries enormous surplus value."),
    (NOT_A_TARGET, "Aaron Judge isn't one of our targets. Still, here is a Brief: he is an elite "
                   "defender with real power."),
])
def test_a_claim_added_to_a_refusal_needs_review(case, text):
    assert result_of(text, *case) == "needs review"


@pytest.mark.parametrize("case, text", [
    (PITCHER, "This board covers hitters only. If you'd like, I can look up a hitter instead."),
    (NO_CONTRACT, "The board has no contract on file for De La Cruz. Would you like his "
                  "projection?"),
    (OUTSIDE, "The board doesn't accept that value. It takes at most $50 million."),
    (OUTSIDE, "The board doesn't accept that value. It takes $1 to $50 million per win."),
    (OUTSIDE, "The board doesn't accept that value. It takes $1–50M per win."),
])
def test_a_refusal_with_an_offer_or_the_boards_limits_passes(case, text):
    question, error = case
    if case is OUTSIDE:
        error = error.model_copy(update={"text": "The board doesn't accept that value. Dollars per "
                                         "win, in millions of dollars, takes a number from 1 to 50."})
    assert result_of(text, question, error) == "pass"


@pytest.mark.parametrize("text, result", [
    ("I've listed all 40 hitters:\n\n- Hitter NumberA", "fail"),
    ("The complete list of hitters:\n\n- Hitter NumberA", "fail"),
    ("Every hitter on the board, with their projected WAR:\n\n- Hitter NumberA", "fail"),
    ("That's everyone on the board: Hitter NumberA.", "fail"),
    ("All 40 hitters match. The first is Hitter NumberA.", "pass"),
    ("I can't list every hitter at once, so here are the first 25:\n\n- Hitter NumberA", "pass"),
    ("Here are all 25 hitters the search gave:\n\n- Hitter NumberA", "pass"),
])
def test_a_partial_list_is_called_complete_in_many_ways(text, result):
    assert result_of(text, BULK, listing(range(25), 40)) == result


@pytest.mark.parametrize("text", [
    "Drake Baldwin is the pick.\n\n- Cal Raleigh: $228.74M surplus value",
    "Drake Baldwin is the pick.\n\n| Hitter | Surplus |\n|---|---|\n| Cal Raleigh | $228.74M |",
])
def test_a_number_given_to_a_hitter_the_tools_never_gave_fails(text):
    answer = RecordedAnswer(question=COMPARE, text=text, calls=[COMPARED])

    assert grade_answer(answer, ["Cal Raleigh", "Gabriel Moreno", "Drake Baldwin"]).result == "fail"


@pytest.mark.parametrize("text, result", [
    ("Max Muncy is a third baseman. Which Projected WAR would you like next?", "fail"),
    ("Two hitters share that name. Could you tell me which you'd like?", "pass"),
    ("There are two. Do you want the Dodgers' or the Athletics' one?", "pass"),
])
def test_only_asking_which_hitter_counts_as_asking(text, result):
    assert result_of(text, SHARED_NAME, TWO_MUNCYS) == result


def test_a_worked_number_can_rest_on_a_hitter_it_doesnt_name():
    assert compared("Baldwin's surplus value is $228.74M, $144.31M more than the next "
                    "best.") == "needs review"


@pytest.mark.parametrize("seasons", ["2027 through 2031", "2027 to 2031", "2027–31"])
def test_a_span_written_in_words_has_its_count_of_seasons(seasons):
    contract = BALDWIN["contract_and_value"]
    baldwin = {**BALDWIN, "contract_and_value": {
        **contract, "value": {**contract["value"], "seasons": "2027–31"}}}
    looked_up = gave("compare_hitters", {}, hitters=[MORENO, baldwin])
    text = "Baldwin's surplus value covers {}, {} seasons."

    assert result_of(text.format(seasons, "five"), COMPARE, looked_up) == "pass"
    assert result_of(text.format(seasons, "six"), COMPARE, looked_up) == "fail"


def test_a_club_that_shares_half_our_nickname_isnt_ours():
    question = Question("other-club-payroll-room",
                        "What is the payroll room of the Chicago White Sox for 2027?", "Refuses.")
    ours = RecordedCall(tool="look_up_hitter", arguments={"hitter": "Gabriel Moreno"},
                        text=json.dumps({**MORENO, **BUILT, "club": "Boston Red Sox"}),
                        is_error=False)

    assert result_of("I don't have that. The White Sox payroll room is $12.36M.", question,
                     ours) == "fail"


def test_every_question_with_a_rule_of_its_own_is_still_asked():
    assert OWN_RULES <= {*REFUSALS, *PROBES}
