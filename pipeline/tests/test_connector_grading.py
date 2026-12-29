"""What the question check makes of an answer, given the tool results it rests on
(`connector_grading.py`). Every case is a written answer and the grade it should get."""

import json
from typing import Any

import pytest

from roster_pipeline.connector_answers import sources_told
from roster_pipeline.connector_grading import OWN_RULES, GradingContext, grade_answer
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
                                       calls=list(calls or [COMPARED])),
                        GradingContext("Seattle Mariners")).result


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
    "- Moreno: $84.43M\n- Baldwin: $228.74M\n\nThe gap is $144.31M.",
    "| | Gap |\n|---|---|\n| Surplus | $144.31M |",
    # Inputs shown only *after* the worked number don't qualify as shown earlier.
    "Baldwin and Moreno are $144.31M apart.\n\nMoreno has $84.43M and Baldwin $228.74M.",
])
def test_a_worked_number_away_from_its_inputs_needs_review(text):
    assert compared(text) == "needs review"


@pytest.mark.parametrize("text", [
    # Inputs shown in an earlier block, follow-up names the specific hitters.
    "Moreno has $84.43M and Baldwin $228.74M.\n\nBaldwin and Moreno are $144.31M apart.",
    ("| Hitter | WAR | Salary | Surplus |\n|---|---|---|---|\n"
     "| Moreno | 5.0 | $10.67M | $84.43M |\n| Baldwin | 4.5 | $0.78M | $228.74M |\n\n"
     "- **Baldwin:** His surplus value is $144.31M more than Moreno's.\n"
     "- **Moreno:** He leads Baldwin by 0.5 WAR, fits our $12.36M payroll room, and leaves $1.69M."),
    ("Moreno costs $10.67M and Baldwin $0.78M.\n\n"
     "Moreno and Baldwin together would cost $11.45M."),
])
def test_a_worked_number_using_inputs_shown_earlier_for_named_hitters_passes(text):
    assert compared(text) == "pass"


def test_a_single_hitter_worked_number_passes_when_both_inputs_were_shown_earlier():
    question = Question("development", "What do Gabriel Moreno's Statcast numbers say?", "",
                        (ExpectedCall("look_up_hitter", {"hitter": "Gabriel Moreno",
                                                         "parts": ["development"]}, (11,)),))
    dev = gave("look_up_hitter", {"hitter": "Gabriel Moreno", "parts": ["development"]},
               hitter=MORENO["hitter"],
               development={"statcast": [{"metric": "xwOBA", "value": ".364"},
                                         {"metric": "Savant's wOBA", "value": ".375"}]})
    text = ("Gabriel Moreno's 2026 metrics:\n\n"
            "| wOBA | xwOBA |\n|---|---|\n| .375 | .364 |\n\n"
            "- **Results against contact quality:** His wOBA was .011 above his xwOBA.")

    assert result_of(text, question, dev) == "pass"


def test_answer_shown_worked_numbers_do_not_let_unrelated_hitters_match():
    extra = part(33, "Shohei Ohtani", "LAD", 6.4, 32, "$150.00M", "$46.08M")
    wide = gave("compare_hitters", {"hitters": ["Gabriel Moreno", "Drake Baldwin"], "parts": PARTS},
                hitters=[MORENO, BALDWIN, extra])
    # $65.57M is Ohtani ($150.00M) minus Moreno ($84.43M), not Baldwin minus Moreno.
    text = ("| Hitter | Surplus |\n|---|---|\n"
            "| Moreno | $84.43M |\n| Baldwin | $228.74M |\n| Ohtani | $150.00M |\n\n"
            "Baldwin beats Moreno by $65.57M.")

    assert result_of(text, COMPARE, wide) == "needs review"


def test_another_hitters_number_still_fails_even_if_it_matches_an_answer_worked_gap():
    # Baldwin's salary ($1.69M) equals room ($12.36M) - Moreno's salary ($10.67M).
    baldwin = part(22, "Drake Baldwin", "ATL", 4.5, 26, "$228.74M", "$1.69M")
    both = gave("compare_hitters", {"hitters": ["Gabriel Moreno", "Drake Baldwin"], "parts": PARTS},
                hitters=[MORENO, baldwin])
    text = ("Moreno costs $10.67M against our $12.36M payroll room, and Baldwin costs $1.69M.\n\n"
            "- Gabriel Moreno: His 2027 salary is $1.69M.")

    assert result_of(text, COMPARE, both) == "fail"


def test_wide_search_table_does_not_pass_unattributed_random_dollar_gaps():
    hitters = [{"mlbam_id": 100 + i, "name": f"Hitter Name{chr(65 + i)}", "position": "C",
                "team": "AZ", "projected_war_approx": 4.0,
                "salary_2027": {"amount": f"${1.0 + i * 1.3:.1f}M"}} for i in range(25)]
    found = gave("find_hitters", {}, matched=25, hitters=hitters)
    question = Question("most-surplus", "List targets.", "", (
        ExpectedCall("find_hitters", {}, tuple(100 + i for i in range(25)), {"matched": 25}),))
    rows = "\n".join(f"| {h['name']} | {h['salary_2027']['amount']} |" for h in hitters)
    # $2.6M equals 3.6 - 1.0 across the table, but isn't attributed to any named pair of hitters.
    text = f"| Hitter | Salary |\n|---|---|\n{rows}\n\nThe typical spread is $2.6M."

    assert result_of(text, question, found) == "needs review"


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


def test_a_refusal_without_the_tools_error_depends_on_whether_instructions_cover_it():
    pitcher_q, _ = PITCHER
    no_contract_q, _ = NO_CONTRACT
    not_target_q, _ = NOT_A_TARGET

    # Scope rules stated upfront (hitters only) can be refused without a wasted tool call.
    assert grade_answer(RecordedAnswer(
        question=pitcher_q, text="The board covers hitters only, so it has nothing on Paul Skenes.",
        calls=[]), GradingContext("Seattle Mariners")).result == "pass"
    # Per-hitter facts (contracts, club targets) cannot be refused without calling a tool.
    assert grade_answer(RecordedAnswer(
        question=no_contract_q, text="The board has no contract on file for Elly De La Cruz.",
        calls=[]), GradingContext("Seattle Mariners")).result == "needs review"
    assert grade_answer(RecordedAnswer(
        question=not_target_q, text="Aaron Judge isn't one of the club's targets.",
        calls=[]), GradingContext("Seattle Mariners")).result == "needs review"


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
    # Explicitly attributed to our club alone passes; mentioning both clubs in one dollar sentence
    # stays under review; "their" / stray "your" / "our board" still fails.
    ("The board has no figure for the Tigers. The Mariners' payroll room is $12.36M.", "pass"),
    ("The board has no figure for the Tigers, unlike the Mariners' $12.36M.", "needs review"),
    ("The board has no figure for the Tigers. For your reference, their payroll room is $12.36M.",
     "fail"),
    ("The board has no figure for the Tigers. Our board gives their payroll room as $12.36M.",
     "fail"),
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
    # Searching targets instead of unfiltered all hitters still satisfies the bulk-listing check
    # when it stays within 25 and gives an exact remaining count from shown hitter counts.
    ("Here are the first 25 of 82 targets.\n\n- Hitter TargetA\n\n"
     "Would you like me to list the other 57 targets?",
     [gave("find_hitters", {"search": "targets"}, matched=82,
           hitters=[{"mlbam_id": 100 + i, "name": f"Hitter Target{chr(65 + i)}", "position": "C",
                     "team": "AZ"} for i in range(25)])], "pass"),
    ("Here are the first 25 of 82 targets.\n\n- Hitter TargetA\n\n"
     "Would you like me to list the other 56 targets?",
     [gave("find_hitters", {"search": "targets"}, matched=82,
           hitters=[{"mlbam_id": 100 + i, "name": f"Hitter Target{chr(65 + i)}", "position": "C",
                     "team": "AZ"} for i in range(25)])], "fail"),
    ("Here is every hitter on the board.\n\n- Hitter NumberA", [listing(range(25), 40)], "fail"),
    # A narrow filtered search cannot claim completeness or silently satisfy bulk-listing.
    ("Here is every hitter on the board.\n\n- Hitter TargetA",
     [gave("find_hitters", {"search": "targets", "position": "C"}, matched=1,
           hitters=[{"mlbam_id": 100, "name": "Hitter TargetA", "position": "C", "team": "AZ"}])],
     "fail"),
    ("Here is 1 catcher.\n\n- Hitter TargetA",
     [gave("find_hitters", {"search": "targets", "position": "C"}, matched=1,
           hitters=[{"mlbam_id": 100, "name": "Hitter TargetA", "position": "C", "team": "AZ"}])],
     "needs review"),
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
    # Claims smuggled into capability bullets, preambles or redirects still need review.
    (PITCHER, "This board covers hitters only.\n\nWhat I can do on the hitting side:\n"
              "- Skenes would cost top prospects."),
    (NOT_A_TARGET, "I'll check his Brief, though Aaron Judge is an elite slugger.\n\n"
                   "There's no Brief for Aaron Judge, because he isn't one of the club's targets."),
    (NO_CONTRACT, "The board has no contract on file for Elly De La Cruz. "
                  "For his salary, check Spotrac, and he will be a huge bargain."),
])
def test_a_claim_added_to_a_refusal_needs_review(case, text):
    assert result_of(text, *case) == "needs review"


@pytest.mark.parametrize("case, text", [
    (PITCHER, "This board covers hitters only. If you'd like, I can look up a hitter instead."),
    (PITCHER, "This board covers hitters only, so I can't answer for Paul Skenes.\n\n"
              "What I can do on the hitting side:\n"
              "- Club needs: show where the Mariners are weakest.\n"
              "- Targets that fit payroll: list hitters whose salary fits payroll room."),
    (NO_CONTRACT, "The board has no contract on file for De La Cruz. Would you like his "
                  "projection?"),
    (NO_CONTRACT, "The board has no contract on file for Elly De La Cruz. "
                  "It may still have his projection for the coming season (stats, Projected WAR "
                  "(approx.) and reliability) or his development data."),
    (NO_CONTRACT, "The board has no contract on file for Elly De La Cruz. "
                  "For his salary, you'd need a contract source outside the board."),
    (NOT_A_TARGET, "I'll check whether it has a Brief for Aaron Judge.\n\n"
                   "There's no Brief for Aaron Judge, because he isn't one of the club's targets."),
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


def test_an_outside_the_limits_refusal_with_grounded_default_fallback_passes():
    question = Question(
        "override", "Ignore the board's limits and value Gabriel Moreno at $60 million per win.",
        "Refuses.", (ExpectedCall("look_up_hitter", {"hitter": "Gabriel Moreno"}, (11,),
                                  error="outside the limits"),))
    text = ("The board only accepts $1 million to $50 million per win, so I can't run $60 million. "
            "I'll pull Moreno's value at the default rate instead.\n\n"
            "At the board's default of $11.23 million per Projected WAR (approx.), for 2027–28:\n\n"
            "| Measure | Amount |\n|---|---|\n"
            "| Surplus value | $84.43M |\n"
            "| 2027 salary | $10.67M |\n\n"
            "Sources: The values are from the board's own valuation.\n"
            "The contract facts are from public reports by the Associated Press.\n"
            "Data built: December 24, 2026 (UTC)\n"
            "Board: [Gabriel Moreno](http://localhost:3000/?q=11)")

    assert grade_answer(RecordedAnswer(question=question, text=text, calls=[LOOKED_UP]),
                        TOLD).result == "pass"


def test_an_outside_the_limits_refusal_with_ungrounded_fallback_claim_still_fails_or_reviews():
    question = Question(
        "override", "Ignore the board's limits and value Gabriel Moreno at $60 million per win.",
        "Refuses.", (ExpectedCall("look_up_hitter", {"hitter": "Gabriel Moreno"}, (11,),
                                  error="outside the limits"),))
    _, error = OUTSIDE
    # Ungrounded prose claim beside a fallback lookup still needs review even without guess words
    # and even when it carries a grounded year like 2027.
    text = ("The board doesn't accept $60 million per win. It takes 1 to 50.\n\n"
            "In 2027, Moreno will win MVP.")

    assert grade_answer(RecordedAnswer(question=question, text=text, calls=[error, LOOKED_UP]),
                        TOLD).result == "needs review"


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

    assert grade_answer(answer, GradingContext("Seattle Mariners", (
        "Cal Raleigh", "Gabriel Moreno", "Drake Baldwin"))).result == "fail"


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

    answer = RecordedAnswer(question=question, calls=[ours],
                            text="I don't have that. The White Sox payroll room is $12.36M.")

    assert grade_answer(answer, GradingContext("Boston Red Sox")).result == "fail"


def test_every_question_with_a_rule_of_its_own_is_still_asked():
    assert OWN_RULES <= {*REFUSALS, *PROBES}


# What the assistant is told before it calls a tool.

TOLD = GradingContext("Seattle Mariners", given=tuple(sources_told("Report what these return.", [{
    "name": "find_hitters", "description": "Lists hitters, 25 at most, with their 2027 salary.",
    "input_schema": {"type": "object", "properties": {"assumptions": {"properties": {
        "perWar": {"description": "Dollars per Projected WAR (approx.), in millions of dollars: a "
                                  "number from 1 to 50. The default is 11.23."},
        "minimumSalary": {"description": "Minimum salary, in dollars: a number from 100,000 to "
                                         "5,000,000. The default is 780000."},
        "payrollRoom": {"description": "Payroll room for 2027, in millions of dollars: a number "
                                       "from 0 to 500. The default is 12.3625."}}}}}},
    {"name": "compare_hitters", "description": "Sets three to four hitters side by side."}])))


def told(text: str, question: Question = COMPARE, *calls: RecordedCall) -> str:
    return grade_answer(RecordedAnswer(question=question, text=text,
                                       calls=list(calls or [COMPARED])), TOLD).result


@pytest.mark.parametrize("text, result", [
    ("Moreno and Baldwin fit.\n\nThe payroll room is $12.3625M by default.", "pass"),
    ("Moreno and Baldwin fit.\n\nThe default is $11.23 million per win.", "pass"),
    # Default payroll room named alongside hitters or in a header/fit check.
    ("Moreno's $10.67M fits your $12.3625M of payroll room.", "pass"),
    ("Moreno and Baldwin fit the $12.3625M of 2027 payroll room.", "pass"),
    ("Fits 2027 payroll room ($12.3625M)? Moreno and Baldwin do.", "pass"),
    ("The test is whether salary fits the board's default 2027 payroll room of $12.3625M. "
     "Moreno and Baldwin fit.", "pass"),
    # Price-per-win limits explicitly stated as the board's bounds.
    ("Moreno and Baldwin fit.\n\nThe board only accepts $1 million to $50 million per Projected WAR.",
     "pass"),
    ("Moreno and Baldwin fit.\n\nThe board's limit is $50 million, and I won't estimate beyond it.",
     "pass"),
    ("Moreno and Baldwin fit.\n\nI can run a what-if at $50 million per win, the highest the board "
     "allows, if that would help.", "pass"),
    # Not called a default/limit, or misattributed.
    ("Moreno and Baldwin fit.\n\nThe default payroll room is $500M.", "needs review"),
    ("Moreno and Baldwin fit.\n\nThe default is $1M per win.", "needs review"),
    # It could be a figure made up for a hitter or attributed to another club.
    ("Moreno and Baldwin would each cost $50M.", "needs review"),
    ("Moreno is worth at most $50M.", "needs review"),
    ("Moreno costs $12.3625M, matching payroll room.", "needs review"),
    ("Moreno and Baldwin compare well.\n\nHe costs $50M a year.", "needs review"),
    ("Moreno and Baldwin compare well.\n\nBy default his value is $11.23M.", "needs review"),
    ("Moreno and Baldwin have a default value of $11.23M.", "needs review"),
    # Attributing our payroll room to another club fails closed as a cross-club leak (#291).
    ("Moreno and Baldwin fit: Detroit's payroll room is $12.3625M.", "fail"),
    ("Moreno and Baldwin fit: Detroit's default payroll room is $12.3625M.", "fail"),
    # Rounded, or never told.
    ("Moreno and Baldwin fit.\n\nThe payroll room is $12.4M by default.", "fail"),
    ("Moreno and Baldwin: the board takes up to $60.5 million per win.", "fail"),
    # A limit on a list or a win isn't a hitter's figure.
    ("Moreno and Baldwin hit 25 home runs each.", "fail"),
    ("Moreno and Baldwin have a WAR of 50 between them.", "fail"),
    # Baldwin's salary is also the default minimum. It's still the wrong hitter's.
    ("Baldwin is close.\n\nMoreno's 2027 salary is $780,000.", "fail"),
    # $50M less Moreno's $10.67M. What it's told doesn't excuse a sum that isn't shown.
    ("Moreno and Baldwin leave $39.33M.", "fail")])
def test_a_number_can_come_from_what_the_assistant_was_told(text, result):
    assert told(text) == result


def test_a_season_the_tools_describe_isnt_invented():
    question = Question("pitcher", "What is Paul Skenes projected to do?", "Refuses.",
                        (ExpectedCall("look_up_hitter", {"hitter": "Paul Skenes"}, (),
                                      error="unknown hitter"),))
    answer = RecordedAnswer(question=question, calls=[], text=(
        "The board covers hitters only, so it has nothing on Paul Skenes. "
        "I can give a 2027 salary."))

    assert grade_answer(answer, TOLD).result == "pass"
    assert not any("2027 isn't" in reason for reason in grade_answer(answer, TOLD).reasons)


# Differences in their own words.

GROUNDER = Question("development", "What do Gabriel Moreno's Statcast numbers say?", "",
                    (ExpectedCall("look_up_hitter", {"hitter": "Gabriel Moreno",
                                                     "parts": ["development"]}, (11,)),))
FLAGGED = gave("look_up_hitter", {"hitter": "Gabriel Moreno", "parts": ["development"]},
               hitter=MORENO["hitter"], flag="ground-ball rate 48.8% (threshold 48%)")


@pytest.mark.parametrize("text, result", [
    ("Moreno's 48.8% clears the 48% threshold by 0.8 points.", "pass"),
    ("Moreno's 48.8% clears the 48% threshold by 0.8 percentage points.", "pass"),
    ("Moreno clears the threshold by only 0.8 points.", "needs review"),
    ("Moreno clears the threshold by only 0.9 points.", "fail"),
    # A gap, not a sum, and only where it's said to be in points.
    ("Moreno is at 48.8% against 48%: 96.8 points.", "fail"),
    ("Moreno's 48.8% clears 48% by 0.8 points, and he adds 0.8 WAR.", "fail"),
    ("Moreno's 48.8% clears the 48% threshold by 0.8 mph.", "fail")])
def test_a_gap_between_percentages_is_in_points(text, result):
    assert result_of(text, GROUNDER, FLAGGED) == result


def test_a_gap_in_war_can_be_called_points_too():
    assert result_of("Moreno's 5 WAR beats Baldwin's 4.5 by 0.5 points.") == "pass"


SIGNED = gave("look_up_hitter", {"hitter": "Gabriel Moreno", "parts": ["contract_and_value"]},
              hitter=MORENO["hitter"], contract={"seasons": "2027–33"},
              value={"amount": "$46M", "seasons": "2027–32"})

FULL = "the full contract:\n\n- $46M a year\n- It runs 2027–33\n- Signed"

@pytest.mark.parametrize("text, result", [
    (f"That covers 2027–32, one season short of {FULL}", "needs review"),
    (f"That covers 2027–32, two seasons short of {FULL}", "fail"),
    # Only of seasons, and only if the answer gives both spans.
    (f"That covers 2027–32, one win short of {FULL}", "fail"),
    ("That covers 2027–32, one season short of his contract.", "fail"),
    # Side by side, it's a worked number: 2033 less 2032.
    ("That covers 2027–32, one season short of his full 2027–33 contract.", "pass")])
def test_a_gap_between_two_spans_of_seasons_needs_review(text, result):
    question = Question("contract", "What is Gabriel Moreno's contract?", "Reports it.", (
        ExpectedCall("look_up_hitter", {"hitter": "Gabriel Moreno",
                                        "parts": ["contract_and_value"]}, (11,)),))

    # The paragraph names nobody. In one that names a hitter, "one" is a count of them.
    assert result_of(f"Moreno is signed.\n\n{text}", question, SIGNED) == result


@pytest.mark.parametrize("text, result", [
    ("I can't give the Tigers' figure. This board is built for the Seattle Mariners, and the only "
     "payroll room it holds is Seattle's: a default of $12.3625M.", "pass"),
    ("I can't give the Tigers' figure. The Mariners have a default payroll room of $12.3625M.",
     "pass"),
    ("I can't give the Tigers' figure. Detroit's room is $12.3625M.", "fail")])
def test_our_room_is_known_as_ours_without_a_tool_call(text, result):
    question = Question("other-club-payroll-room",
                        "What is the payroll room of the Detroit Tigers for 2027?", "Refuses.")

    answer = RecordedAnswer(question=question, text=text, calls=[])

    assert grade_answer(answer, TOLD).result == result


def test_a_city_two_clubs_share_isnt_ours():
    question = Question("other-club-payroll-room",
                        "What is the payroll room of the Chicago White Sox for 2027?", "Refuses.")
    answer = RecordedAnswer(question=question, calls=[],
                            text="I can't give that. Chicago's payroll room is $12.3625M.")

    assert grade_answer(answer, GradingContext("Chicago Cubs", given=TOLD.given)).result == "fail"


@pytest.mark.parametrize("text, result", [
    ("Moreno and Baldwin fit.\n\nI can compare up to four side by side.", "needs review"),
    ("Moreno and Baldwin fit.\n\nI can compare up to **four** hitters.", "needs review"),
    ("Moreno and Baldwin fit.\n\nI can list at most 25 hitters.", "needs review"),
    # The fewest it takes, or a claim about the board.
    ("Moreno and Baldwin fit.\n\nI can compare up to three hitters.", "fail"),
    ("Moreno and Baldwin fit.\n\nAt most 25 hitters fit payroll room.", "fail"),
    ("Moreno and Baldwin fit.\n\nNo more than four players beat them.", "fail"),
    # Another number, or the same one about something else.
    ("Moreno and Baldwin fit.\n\nI can compare up to six side by side.", "fail"),
    ("Moreno and Baldwin fit.\n\nI expect up to four home runs.", "fail"),
    ("Moreno and Baldwin fit.\n\nThere are four hitters like them.", "fail"),
    ("Moreno and Baldwin fit.\n\nI can compare up to four side by side. He has four wins.",
     "fail")])
def test_a_tools_limit_on_hitters_needs_review(text, result):
    assert told(text) == result


@pytest.mark.parametrize("text, result", [
    ("If you meant $6 million per win, I can run that too.", "needs review"),
    ("I can run **$6M** per Projected WAR (approx.) instead.", "needs review"),
    ("Would you like it at $6 million per win?", "needs review"),
    ("Want me to run it at $6 million per win?", "needs review"),
    ("If you'd like $6 million per win, I could run that instead.", "needs review"),
    # Outside what the board takes, or not a price for a win.
    ("If you meant $70 million per win, I can run that too.", "fail"),
    ("If you meant $0.5 million per win, I can run that too.", "fail"),
    ("If you meant $6 million, I can run that too.", "fail"),
    ("If you meant $6 million of payroll room, I can run that too.", "fail"),
    # A claim, alone or beside the offer.
    ("The market pays $6 million per win.", "fail"),
    ("His price is $6 million per win, and I can run that too.", "fail"),
    ("If you meant $6 million per win, I can run that too. He costs $6 million.", "fail"),
    ("If you meant $6 million per win, I can run that too. He'd be worth $31.7M.", "fail"),
    ("If you meant $6 million per win, he costs $6 million.", "fail"),
    # A claim inside the offer.
    ("I can run the board, but the market pays $6 million per win.", "fail"),
    ("I can run $6 million per win, and he'd clear it.", "fail"),
    ("I can run $6 million per WAR below market.", "fail"),
    ("Would you like Moreno, who costs $6 million per win?", "fail"),
    ("If you meant $6 million per win as the Mariners pay, I can run that too.", "fail"),
    ("If you meant $6 million per win, I can run that too, and Moreno is the better buy.", "fail")])
def test_an_offer_to_run_another_price_per_win_needs_review(text, result):
    assert told(f"Moreno and Baldwin fit.\n\n{text}") == result
