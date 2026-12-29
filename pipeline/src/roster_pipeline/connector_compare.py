"""Sets two recorded runs of the same questions side by side, to judge a change by (ADR-0013). It
names no winner: a person decides what a difference is worth."""

from collections import Counter
from collections.abc import Sequence

from roster_pipeline.connector_grading import grade_run
from roster_pipeline.connector_questions import Question
from roster_pipeline.connector_runs import RecordedRun

# An answer can differ each time it's asked for, so one of each would show little.
TIMES = 3


def repeated(questions: Sequence[Question]) -> list[Question]:
    """The questions as a comparison asks them: the whole list, then again."""
    return list(questions) * TIMES


def why_not_comparable(run: RecordedRun) -> str | None:
    """Why `run` can't be compared with any other. None if it can."""
    if run.stopped is not None:
        return f"it stopped early: {run.stopped}"
    if set(Counter(question.id for question in run.questions).values()) != {TIMES}:
        return "it doesn't ask each question three times"
    return None


def why_unlike(run: RecordedRun, data: str, questions: Sequence[Question]) -> str | None:
    """Why `run` can't be compared with a run of `questions` on `data`. None if it can."""
    if run.data != data:
        return "it was asked on different data"
    if run.questions != list(questions):
        return "it asks different questions"
    return None


def format_comparison(runs: Sequence[tuple[str, RecordedRun]]) -> str:
    """How each question did in the two runs, each given with its name. They must be comparable."""
    any_verified = any(run.verified for _, run in runs)
    lines = []
    for letter, (name, run) in zip("AB", runs):
        given = ("the connector's instructions" if run.instructions_override is None
                 else "other instructions")
        mode = (", verified" if run.verified else ", unverified") if any_verified else ""
        lines.append(f"{letter}: {name}, {run.model}, {given}{mode}")
    (_, first), (_, second) = runs
    lines += [f"The connector's {what} differ between them." for what, differ in (
        ("instructions", first.instructions != second.instructions),
        ("tools", first.tools != second.tools)) if differ]
    # For each run, how many of each result each question got.
    tallies = [{id: Counter() for id in dict.fromkeys(q.id for q in run.questions)}
               for _, run in runs]
    for tally, (_, run) in zip(tallies, runs):
        for question, grade in zip(run.questions, grade_run(run).grades):
            tally[question.id][grade.result] += 1
    lines.append("")
    lines += [f"[{id}]  {_side_by_side([tally[id] for tally in tallies])}" for id in tallies[0]]
    totals = [sum(tally.values(), Counter()) for tally in tallies]
    lines += ["", f"All answers  {_side_by_side(totals)}"]
    if any_verified:
        summary = "  ".join(
            f"{letter} caught {sum(a.verifier_catches for a in run.answers)}, "
            f"recovered {sum(a.verifier_recovered for a in run.answers)}"
            for letter, (_, run) in zip("AB", runs)
            if run.verified
        )
        lines.append(f"Verifier: {summary}")
    return "\n".join(lines)


def _side_by_side(tallies: Sequence[Counter[str]]) -> str:
    return "  ".join(f"{letter}: " + ", ".join(
        f"{tally[result]} {result}" for result in ("pass", "fail", "needs review") if tally[result])
        for letter, tally in zip("AB", tallies))
