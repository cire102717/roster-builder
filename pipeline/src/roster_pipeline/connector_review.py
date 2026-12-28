"""Takes a person's rulings on the answers in a recorded run that code couldn't
settle (ADR-0013)."""

from collections.abc import Callable

from roster_pipeline.connector_grading import Grade, grade_run, printable
from roster_pipeline.connector_runs import RecordedAnswer, RecordedRun, Ruling


def review(run: RecordedRun, *, save: Callable[[RecordedRun], None]) -> RecordedRun:
    """`run` with a ruling on each answer that needs review, unless it's skipped. It's saved after
    each ruling, so a review can stop part way."""
    grades = grade_run(run).grades
    left = [at for at, grade in enumerate(grades) if grade.result == "needs review"]
    for number, at in enumerate(left, start=1):
        print(f"\n--- {number} of {len(left)} to review ---\n")
        ruling = _ask_for_ruling(run.answers[at], grades[at])
        if ruling is not None:
            answers = list(run.answers)
            answers[at] = answers[at].model_copy(update={"ruling": ruling})
            run = run.model_copy(update={"answers": answers})
            save(run)
    return run


def _ask_for_ruling(answer: RecordedAnswer, grade: Grade) -> Ruling | None:
    print(printable(f"[{answer.question.id}] {answer.question.text}\n"
                f"Expected: {answer.question.expected}\n\n{answer.text}\n"))
    for call in answer.calls:
        print(printable(f"Called {call.tool} with {call.arguments}"))
    print("Needs review because:")
    for reason in grade.reasons:
        print(printable(f"- {reason}"))
    while True:
        chosen = input("\n[p]ass, [f]ail, [s]kip, or [t]ool results? ").strip().lower()
        if chosen in ("t", "tool results"):
            for call in answer.calls:
                print(printable(f"\n{call.tool}: {call.text}"))
        elif chosen in ("s", "skip"):
            return None
        elif chosen in ("p", "pass", "f", "fail"):
            note = input("Why? This is saved with the run. Enter alone goes back: ").strip()
            if note:
                return Ruling(result="pass" if chosen.startswith("p") else "fail", note=note,
                              reasons=grade.reasons)
