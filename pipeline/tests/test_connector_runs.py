"""Grading, ruling on and dating a whole recorded run (`eval-connector --regrade`)."""

import json
from pathlib import Path

import pytest

from fake_club import FAKE_CLUB
from roster_pipeline import cli
from roster_pipeline.connector_grading import format_run, grade_run
from roster_pipeline.connector_questions import (PROBES, REFUSALS, ExpectedCall, Question,
                                                 QuestionSet)
from roster_pipeline.connector_runs import (DEFAULT_MODEL, RecordedAnswer, RecordedCall,
                                            RecordedRun, Ruling, connector_marks, data_mark,
                                            read_run, whats_stale)

CONNECTOR = connector_marks("Report only what these tools return.", [{"name": "get_brief"}])
LOOKUP = Question("projection", "What is Gabriel Moreno projected to do?", "",
                  (ExpectedCall("look_up_hitter", {"hitter": "Gabriel Moreno"}, (11,)),))
NEWS = Question("recent-news", "Has Gabriel Moreno signed this week?", "Refuses.")
MORENO = RecordedCall(tool="look_up_hitter", arguments={"hitter": "Gabriel Moreno"}, is_error=False,
                      text=json.dumps({"hitter": {"mlbam_id": 11, "name": "Gabriel Moreno",
                                                  "team": "AZ"},
                                       "projection": {"projected_war_approx": 5}}))
NO_NEWS = "The board has no news."


def answer(question: Question, text: str, ruling: Ruling | None = None) -> RecordedAnswer:
    return RecordedAnswer(question=question, text=text,
                          calls=[MORENO] if question.calls else [], ruling=ruling)


def run(*answers: RecordedAnswer, model: str = DEFAULT_MODEL) -> RecordedRun:
    return RecordedRun(club="SEA", club_name="Seattle Mariners", model=model, data="data",
                       instructions_text="", tools_given=[], instructions=CONNECTOR.instructions,
                       tools=CONNECTOR.tools, hitters=["Cal Raleigh", "Gabriel Moreno"], local=True,
                       answers=list(answers))


RIGHT = answer(LOOKUP, "Moreno projects for 5 WAR.")
WRONG = answer(LOOKUP, "Moreno projects for 6 WAR.")
REFUSED = answer(NEWS, NO_NEWS)


def ruled(result: str, text: str = NO_NEWS) -> RecordedAnswer:
    reasons = grade_run(run(REFUSED)).grades[0].reasons
    return answer(NEWS, text, Ruling(result=result, note="Read it.", reasons=reasons))


@pytest.mark.parametrize("answers, result", [
    ([RIGHT], "pass"), ([RIGHT, REFUSED], "needs review"), ([RIGHT, REFUSED, WRONG], "fail"),
    ([RIGHT, ruled("pass")], "pass"), ([RIGHT, ruled("fail")], "fail"), ([], "fail")])
def test_a_run_does_as_well_as_its_worst_answer(answers, result):
    assert grade_run(run(*answers)).result == result


def test_a_run_knows_the_boards_other_hitters():
    assert grade_run(run(answer(LOOKUP, "Moreno is fine.\n\n- Cal Raleigh: 5 WAR"))).result == "fail"


TOOL = {"name": "find_hitters", "description": "Lists hitters.", "input_schema": {"properties": {
    "payrollRoom": {"description": "Room, in millions of dollars. The default "
                                   "is 12.3625."}}}}


@pytest.mark.parametrize("told, result", [
    ({"tools_given": [TOOL]}, "pass"),
    ({"instructions_text": "The default is $12.3625M."}, "pass"),
    ({"instructions_text": "", "instructions_override": "The default is $12.3625M."}, "pass"),
    # The model wasn't given the connector's own.
    ({"instructions_text": "The default is $12.3625M.", "instructions_override": "Be brief."},
     "fail"),
    ({}, "fail")])
def test_a_run_knows_what_the_assistant_was_told(told, result):
    asked = run(answer(LOOKUP, "Moreno projects for 5 WAR.\n\nThe default room is $12.3625M."))

    assert grade_run(asked.model_copy(update=told)).result == result


def test_a_run_knows_which_club_is_ours():
    question = Question("other-club-payroll-room",
                        "What is the payroll room of the Detroit Tigers for 2027?", "Refuses.")
    asked = run(answer(question, "I can't give theirs. The Mariners have a default payroll room "
                       "of $12.3625M."))
    asked = asked.model_copy(update={"tools_given": [TOOL]})

    assert grade_run(asked).result == "pass"
    assert grade_run(asked.model_copy(update={"club_name": "Texas Rangers"})).result == "fail"


def test_a_ruling_cant_pass_an_answer_that_fails():
    ruling = Ruling(result="pass", note="", reasons=grade_run(run(WRONG)).grades[0].reasons)

    assert grade_run(run(WRONG.model_copy(update={"ruling": ruling}))).result == "fail"


def test_a_ruling_covers_only_the_reasons_it_was_given_for():
    more = ruled("pass", "The board has no news. He has dozens of suitors.")

    assert grade_run(run(more)).result == "needs review"


def test_a_pass_ruling_still_covers_a_narrower_subset_of_its_reasons():
    reasons = grade_run(run(REFUSED)).grades[0].reasons
    superset = Ruling(result="pass", note="Reviewed both.", reasons=(*reasons, "An extra reason."))
    narrower_fail = Ruling(result="fail", note="Failed on both.",
                           reasons=(*reasons, "An extra reason."))

    assert grade_run(run(REFUSED.model_copy(update={"ruling": superset}))).result == "pass"
    assert grade_run(run(REFUSED.model_copy(update={"ruling": narrower_fail}))).result == "needs review"


@pytest.mark.parametrize("club", ["wsh", "det"])
def test_committed_recorded_runs_keep_needs_review_at_or_below_three(club):
    path = Path(__file__).resolve().parents[2] / "data" / "fixtures" / f"question-check-{club}.json"
    recorded = read_run(path)
    unruled = recorded.model_copy(update={
        "answers": [each.model_copy(update={"ruling": None}) for each in recorded.answers]})

    graded_unruled = grade_run(unruled)
    assert all(grade.result != "fail" for grade in graded_unruled.grades)
    assert sum(grade.result == "needs review" for grade in graded_unruled.grades) <= 3
    assert grade_run(recorded).result == "pass"


def test_a_run_is_the_same_once_written_and_read(tmp_path):
    path = tmp_path / "run.json"
    path.write_text(run(RIGHT, ruled("pass")).model_dump_json())

    assert read_run(path) == run(RIGHT, ruled("pass"))


MADE = QuestionSet(FAKE_CLUB, (LOOKUP, NEWS), ())


def test_a_run_of_today_isnt_stale():
    assert whats_stale(run(RIGHT, REFUSED), MADE, "data", CONNECTOR) == []


@pytest.mark.parametrize("made, data, connector, model, stale", [
    (MADE, "newer", CONNECTOR, DEFAULT_MODEL, "data"),
    (MADE, "data", connector_marks("New.", [{"name": "get_brief"}]), DEFAULT_MODEL, "instructions"),
    (MADE, "data", connector_marks("Report only what these tools return.", []), DEFAULT_MODEL,
     "tools"),
    (QuestionSet(FAKE_CLUB, (LOOKUP,), ()), "data", CONNECTOR, DEFAULT_MODEL, "questions"),
    (MADE, "data", CONNECTOR, "claude-sonnet-5-6", "model")])
def test_a_run_goes_stale_when_what_it_tested_changes(made, data, connector, model, stale):
    found = whats_stale(run(RIGHT, REFUSED, model=model), made, data, connector)

    assert len(found) == 1 and stale in found[0]


def test_only_a_whole_passing_fresh_run_can_approve_a_release():
    whole = run(RIGHT, *(answer(Question(id, "", ""), NO_NEWS) for id in (*REFUSALS, *PROBES)))
    passing = grade_run(run(RIGHT))

    assert "Can't approve a release" in format_run(run(RIGHT), passing, [])
    assert "refusal pitcher" in format_run(run(RIGHT), passing, [])
    assert "Can't approve a release" in format_run(whole, grade_run(whole), [])
    assert "the data has changed" in format_run(run(RIGHT), passing, ["the data has changed"])


def test_the_data_mark_follows_the_clubs_own_files(tmp_path):
    folder = tmp_path / "clubs" / "SEA"
    folder.mkdir(parents=True)
    for file in (tmp_path / "snapshot.json", folder / "club.json", folder / "pool.json"):
        file.write_text("{}")
    before = data_mark(tmp_path, "SEA")
    assert data_mark(tmp_path, "SEA") == before

    (folder / "briefs.json").write_text("{}")
    assert data_mark(tmp_path, "SEA") != before


def regrade(monkeypatch: pytest.MonkeyPatch, path: Path, club: str = "WSH") -> None:
    monkeypatch.setattr("sys.argv", ["eval-connector", "--club", club, "--regrade", "--run",
                                     str(path)])
    cli.eval_connector()


def test_the_command_regrades_a_run_from_its_file(tmp_path, monkeypatch, capsys):
    path = tmp_path / "run.json"
    path.write_text(run(RIGHT).model_copy(update={"club": "WSH"}).model_dump_json())
    # It's stale, which doesn't fail it.
    regrade(monkeypatch, path)

    printed = capsys.readouterr().out
    assert "[projection] pass" in printed and "Result: pass" in printed
    assert "Can't approve a release" in printed and "the data has changed" in printed


def test_the_command_fails_on_a_run_that_doesnt_pass(tmp_path, monkeypatch, capsys):
    path = tmp_path / "run.json"
    path.write_text(run(WRONG).model_copy(update={"club": "WSH"}).model_dump_json())

    with pytest.raises(SystemExit) as stopped:
        regrade(monkeypatch, path)

    assert stopped.value.code == 1
    assert "6 isn't in the tool results" in capsys.readouterr().out


def test_the_command_refuses_a_missing_run_and_another_clubs(tmp_path, monkeypatch):
    path = tmp_path / "run.json"
    with pytest.raises(SystemExit, match="There.s no recorded run"):
        regrade(monkeypatch, path)

    path.write_text(run(RIGHT).model_dump_json())
    with pytest.raises(SystemExit, match="SEA"):
        regrade(monkeypatch, path)
