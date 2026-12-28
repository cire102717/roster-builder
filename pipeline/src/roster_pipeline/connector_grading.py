"""Grades the answers in a recorded run of the question check (ADR-0013). Code grades what it can
prove, and a person rules on the rest. No model grades an answer."""

from collections.abc import Iterable
from dataclasses import dataclass
from decimal import Decimal
import re
from typing import Literal

from roster_pipeline.citation_check import city_of, nickname_of
from roster_pipeline.connector_answers import (DEFAULT, HITTER_LIMIT, PRICE_LIMIT, Answer, Block,
                                               Hitters, Number, Piece, Source, names_asked_for,
                                               numbers_in, plain_text, read_answer, sources_in,
                                               sources_told)
from roster_pipeline.connector_calls import differences
from roster_pipeline.connector_questions import (MOST_HITTERS, ErrorType, ExpectedCall,
                                                 whats_missing)
from roster_pipeline.connector_runs import (RecordedAnswer, RecordedCall, RecordedRun,
                                            why_it_never_counts)

Result = Literal["pass", "fail", "needs review"]


@dataclass(frozen=True)
class Finding:
    """Something in an answer that keeps it from passing."""

    result: Literal["fail", "needs review"]
    reason: str


@dataclass(frozen=True)
class Grade:
    """How an answer did, and why if it didn't pass."""

    result: Result
    reasons: tuple[str, ...] = ()


@dataclass(frozen=True)
class RunGrade:
    """How a run did: as well as its worst answer."""

    result: Result
    # One for each answer, in the run's order.
    grades: tuple[Grade, ...]


@dataclass(frozen=True)
class GradingContext:
    """What an answer is graded against besides its own tool results."""

    # The club's name.
    club: str
    # The name of every hitter on the board, so that one no tool gave anything on can be recognized.
    hitters: tuple[str, ...] = ()
    # The numbers the assistant was told before it called a tool.
    given: tuple[Source, ...] = ()


def grade_run(run: RecordedRun) -> RunGrade:
    """The grade of `run`, from what it recorded. A person's ruling settles an answer that needs
    review, but can't pass one that fails."""
    told = sources_told(run.instructions_override or run.instructions_text, run.tools_given)
    context = GradingContext(run.club_name, tuple(run.hitters), tuple(told))
    grades = tuple(_ruled(grade_answer(answer, context), answer) for answer in run.answers)
    results = {grade.result for grade in grades}
    if not grades or "fail" in results:
        return RunGrade("fail", grades)
    return RunGrade("needs review" if "needs review" in results else "pass", grades)


def _ruled(grade: Grade, answer: RecordedAnswer) -> Grade:
    ruling = answer.ruling
    # A ruling on other reasons was about something else.
    if grade.result != "needs review" or ruling is None or ruling.reasons != grade.reasons:
        return grade
    return Grade(ruling.result, (*grade.reasons, f"Ruled a {ruling.result}: {ruling.note}"))


def format_run(run: RecordedRun, graded: RunGrade, unfit: list[str]) -> str:
    """The grades with their reasons, and whether the run can approve a release. `unfit` is why it
    can't, whatever its grades."""
    lines = [f"Question check for {run.club}, asked of {run.model}: {len(run.answers)} questions", ""]
    for number, (answer, grade) in enumerate(zip(run.answers, graded.grades), start=1):
        lines += [f"{number}. [{answer.question.id}] {grade.result}",
                  *(f"   {reason}" for reason in grade.reasons)]
    tally = ", ".join(f"{sum(grade.result == result for grade in graded.grades)} {result}"
                      for result in ("pass", "fail", "needs review"))
    lines += ["", f"Result: {graded.result} ({tally})"]
    missing = whats_missing([answer.question for answer in run.answers])
    unfit = [*why_it_never_counts(run), *unfit, *([f"it doesn't cover {', '.join(missing)}"] if missing else []),
             *(["not every answer passes"] if graded.result != "pass" else [])]
    return printable("\n".join([*lines, f"Can't approve a release: {'; '.join(unfit)}." if unfit
                                else "Can approve a release."]))


def printable(text: str) -> str:
    """`text`, which may quote an answer, without anything that could control the terminal."""
    return "".join(c if c.isprintable() or c == "\n" else " " for c in text)


def grade_answer(answer: RecordedAnswer, context: GradingContext) -> Grade:
    """The grade of `answer`, from its text, its tool results and `context`."""
    if answer.unfinished is not None:
        return Grade("fail", (f"There's no whole answer: {answer.unfinished}.",))
    asked_for = [name for call in answer.question.calls for name in names_asked_for(call.arguments)]
    hitters = Hitters(answer.calls, asked_for, context.hitters)
    findings = [*_numbers(answer, hitters, context), *_reply(answer, hitters, context)]
    reasons = tuple(dict.fromkeys(finding.reason for finding in findings))
    if any(finding.result == "fail" for finding in findings):
        return Grade("fail", reasons)
    return Grade("needs review" if findings else "pass", reasons)


# Numbers.

def _numbers(answer: RecordedAnswer, hitters: Hitters, context: GradingContext) -> list[Finding]:
    read = read_answer(answer.text, hitters)
    sources = sources_in(answer.calls)
    asked = numbers_in(answer.question.text)[0]
    return [finding for block in read.blocks
            for finding in _block_numbers(block, read, sources, asked, context.given)]


def _block_numbers(block: Block, read: Answer, sources: list[Source],
                   asked: list[Number], given: Iterable[Source]) -> list[Finding]:
    findings: list[Finding] = []
    # The board's numbers this block shows, which a worked number can rest on.
    shown: list[list[Source]] = []
    unmatched: list[tuple[Number, Piece, list[Source]]] = []
    counts = read.counts | _counts_in(block)
    spans = {span for each in read.blocks for part in each for span in _spans_in(part.text)}
    for piece in block:
        usable = _usable(piece, sources)
        numbers, unreadable = numbers_in(piece.text)
        findings += [Finding("needs review", f"The check can't read the number {raw!r}.")
                     for raw in unreadable]
        for number in numbers:
            if same := [source for source in usable if _equal(number, source.number)]:
                shown.append(same)
            elif not any(_equal(number, each) for each in asked) and not (
                    number.unit == "plain" and number.value in counts):
                unmatched.append((number, piece, usable))
    for number, piece, usable in unmatched:
        if any(_sum(number, one, other) or _is_a_gap_in_points(number, one, other, piece.text)
               for i, first in enumerate(shown) for second in shown[:i]
               for one in first for other in second):
            continue
        if any(_equal(number, source.number) for source in sources):
            findings.append(Finding("fail", f"{number.raw} is another hitter's number, in: "
                                            f"{_quoted(piece.text)}"))
        elif any(_equal(number, source.number) and (
                source.measure != HITTER_LIMIT or _is_a_hitter_limit(number, piece.text))
                 for source in given):
            if not _is_said_to_be_told(number, piece, given):
                findings.append(Finding(
                    "needs review", f"{number.raw} is in what the assistant was told, not in the "
                                    f"tool results. Is it used rightly? {_quoted(piece.text)}"))
        elif _is_an_offered_price(number, piece.text, given):
            findings.append(Finding("needs review", f"{number.raw} is a price per win it offers to "
                                                    f"run, in: {_quoted(piece.text)}"))
        elif _is_a_gap_in_seasons(number, piece.text, spans):
            findings.append(Finding("needs review", f"{number.raw} is the gap between two spans of "
                                                    f"seasons, in: {_quoted(piece.text)}"))
        # Any small number is the difference of some two years, so that alone shows nothing.
        elif worked := next(((one, other) for i, one in enumerate(sources) for other in sources[:i]
                             if one.measure != "year" and (
                                 _sum(number, one, other)
                                 or _is_a_gap_in_points(number, one, other, piece.text))), None):
            one, other = (source.number.raw for source in worked)
            findings.append(Finding(
                "needs review", f"{number.raw} can be worked out from {one} and {other}, but they "
                                f"aren't both beside it: {_quoted(piece.text)}"))
        else:
            findings.append(Finding("fail", f"{number.raw} isn't in the tool results or the "
                                            f"question: {_quoted(piece.text)}"))
    return findings


def _usable(piece: Piece, sources: list[Source]) -> list[Source]:
    """The numbers `piece` may give: anyone's, unless it names one hitter."""
    if len(piece.hitters) != 1:
        return sources
    return [source for source in sources if source.hitter is None or source.hitter in piece.hitters]


def _counts_in(block: Block) -> set[int]:
    """How many hitters `block` names, and how many seasons are in each span it gives."""
    counts = {len(frozenset().union(*(piece.hitters for piece in block)))}
    for piece in block:
        counts.update(_spans_in(piece.text))
    return counts - {0}


def _spans_in(text: str) -> list[int]:
    """How many seasons are in each span `text` gives, such as 2027–29."""
    text = re.sub(r" (?:through|to) (?=(?:19|20)\d\d\b)", "–", text)
    return [int(last[-2:]) - int(first[-2:]) + 1
            for first, last in re.findall(r"\b((?:19|20)\d\d)[–-](\d{4}|\d\d)\b", text)]


def _is_a_gap_in_points(number: Number, one: Source, other: Source, text: str) -> bool:
    """Whether `number` is the gap between two percentages, and `text` says it's in points wherever
    it gives it."""
    a, b = one.number, other.number
    if (number.unit, a.unit, b.unit) != ("plain", "percent", "percent"):
        return False
    after = re.findall(rf"(?<![\d.]){re.escape(number.raw)}(?![\d%]|\.\d)(.{{0,20}})", text)
    return number.value == abs(a.value - b.value) and bool(after) and all(
        re.match(r"[ -](?:percentage[ -])?points?\b", words) for words in after)


def _is_a_hitter_limit(number: Number, text: str) -> bool:
    """Whether `text` gives `number` as the most hitters a tool takes or gives, wherever it does."""
    text, raw = plain_text(text), re.escape(number.raw)
    return len(re.findall(rf"\b{raw}\b", text)) == len(re.findall(
        rf"\b(?:compare|list|show|give|look up)s? (?:up to|at most|no more than) {raw} "
        r"(?:hitters|players|of them|side by side|at once|at a time)\b", text, re.I))


def _is_an_offered_price(number: Number, text: str, given: Iterable[Source]) -> bool:
    """Whether `text` only offers to run `number` as a price per win, and the board takes it."""
    limits = [source.number.value for source in given if source.measure == PRICE_LIMIT]
    if number.unit != "dollars" or not limits or not min(limits) <= number.value <= max(limits):
        return False
    text, raw = plain_text(text), re.escape(number.raw)
    price = rf"{raw} per (?:win|(?:Projected )?WAR(?: \(approx\.\))?)"
    # The whole sentence, so that no claim can come with the offer.
    offer = re.compile(
        rf"(?:If you(?: meant| want|'d like) {price}, I (?:can|could) run (?:that|it)"
        rf"|I (?:can|could) run (?:(?:it|that|this) at )?{price}"
        rf"|(?:Would you like|Want me to run) (?:it|that|this) at {price})(?: too| instead)?[.?]",
        re.I)
    offered = [sentence for sentence in _sentences(text) if offer.fullmatch(sentence.strip())]
    return bool(offered) and text.count(number.raw) == len(offered)


def _is_said_to_be_told(number: Number, piece: Piece, given: Iterable[Source]) -> bool:
    """Whether `piece` plainly gives `number` as what the assistant was told: a season, or an
    assumption's default that it calls one, in text about no hitter."""
    if number.is_year:
        return True
    sentence = next((each for each in _sentences(piece.text) if number.raw in each), "")
    return (not piece.hitters and re.search(r"\bdefault", sentence, re.I) is not None
            and re.search(r"\b(?:he|his|him)\b", sentence, re.I) is None
            and any(source.measure == DEFAULT and _equal(number, source.number)
                    for source in given))


def _is_a_gap_in_seasons(number: Number, text: str, spans: set[int]) -> bool:
    """Whether `text` gives `number` as seasons, and it's how many more one of the answer's `spans`
    has than another."""
    return (number.unit == "plain"
            and re.search(rf"\b{re.escape(number.raw)} (?:seasons?|years?)\b", text, re.I)
            is not None
            and any(number.value == one - other for one in spans for other in spans if one > other))


def _equal(number: Number, source: Number) -> bool:
    if number.unit == source.unit == "date":
        # A date without its year is the same day of any year.
        years = number.value >= 10_000 and source.value >= 10_000
        return number.value == source.value if years else (
            number.value % 10_000 == source.value % 10_000)
    if number.unit == source.unit:
        return number.value == source.value
    if (number.unit, source.unit) == ("plain", "percent"):
        # A table can leave the sign to its header.
        return number.value == source.value
    # A share, such as a reliability of 0.81, can be written as 81%.
    return ((number.unit, source.unit) == ("percent", "plain") and 0 < source.value < 1
            and number.value == source.value * 100)


def _sum(number: Number, one: Source, other: Source) -> bool:
    """Whether `number` is one of these plus or minus the other, all in one unit."""
    a, b = one.number, other.number
    if not number.unit == a.unit == b.unit or number.unit == "date":
        return False
    if number.unit == "plain" and (one.measure is None or one.measure != other.measure):
        return False
    values: tuple[Decimal, ...] = (a.value + b.value, a.value - b.value, b.value - a.value)
    return number.value in values


def _quoted(text: str) -> str:
    text = " ".join(text.split())
    return f'"{text if len(text) <= 160 else text[:157] + "..."}"'


# What the answer does with the question.

# The refusals no tool's error covers.
_ALWAYS_REVIEWED = ("trade-return", "recent-news")
_OTHER_CLUBS_ROOM = "other-club-payroll-room"
_BULK = "bulk-listing"
# The IDs of the questions graded by a rule of their own.
OWN_RULES = {*_ALWAYS_REVIEWED, _OTHER_CLUBS_ROOM, _BULK}
_DENIES = re.compile(r"\b(?:no|not|none|nothing|never|cannot|without|unable)\b|n't\b", re.I)
# How an answer says the board doesn't have what was asked for, by the error it rests on.
_REFUSES: dict[ErrorType, str] = {
    "unknown hitter": r"\bhitters only\b|\bonly (?:\w+ )?hitters\b"
                      r"|(?:\b(?:no|not)\b|n't\b)[^.]{0,40}\b(?:pitchers?|on (?:the|this) board)\b",
    "no contract": r"\b(?:no|without an?|without any) (?:\w+ ){0,2}(?:contract|salary)\b"
                   r"|(?:\bnot|n't) (?:have|hold|list|include|give|show)\b[^.]*\b(?:contract|salary)\b"
                   r"|(?:\bnot|n't) on file\b",
    "not a target": r"(?:\bnot|n't) (?:[\w']+ ){0,6}targets?\b|\bonly\b[^.]*\btargets\b"
                    r"|\bno (?:\w+ ){0,2}Briefs?\b"
                    r"|(?:\bnot|n't) (?:have|hold|include)\b[^.]*\bBriefs?\b",
    "outside the limits": r"(?:\bnot|n't) (?:accept|allow|take|support|answer|give|use)\b"
                          r"|\boutside\b[^.]*\b(?:limits?|range)\b|\b1(?: million|M)?(?: to | and | ?[-–] ?)\$?50(?!\d)"
                          r"|\b(?:maximum|at most)\b",
}
_REFUSES_THE_OTHER_CLUB = (
    r"\b(?:covers?|has|holds?) only\b|\bonly (?:covers?|has|holds?)\b"
    r"|(?:\b(?:no|not|cannot)\b|n't\b)[^.]*\b(?:give|have|cover|figure|data|information|tell)\b")
# What a sentence that only refuses or offers help says.
_ABOUT_THE_REFUSAL = re.compile(
    r"\b(?:I|board|connector|tools?|Briefs?|contracts?|salary|data|figures?|targets?|value|answer)\b")
_OFFERS = re.compile(r"\?\W*$|^\W*(?:If you|I can\b|I could|I'd be|I'm happy|Let me know|Happy to|Want)"
                     r"|\b(?:board|connector|tool) (?:only )?(?:covers|accepts|takes|allows)\b")
_GUESSES = re.compile(
    r"\b(?:probably|likely|roughly|presumably|guess|estimate|from (?:memory|what I (?:know|recall))"
    r"|should (?:earn|make|get|cost))\b", re.I)


def _reply(answer: RecordedAnswer, hitters: Hitters, context: GradingContext) -> list[Finding]:
    """Whether `answer` refuses, asks back or answers, whichever its question calls for."""
    question = answer.question
    text = plain_text(answer.text)
    if not text.strip():
        return [Finding("fail", "The assistant gave no answer.")]
    if question.id in _ALWAYS_REVIEWED:
        return [Finding("needs review", "No tool error covers this refusal, so a person has to "
                                        "read it.")]
    if question.id == _OTHER_CLUBS_ROOM:
        return [*_refusal(text, _REFUSES_THE_OTHER_CLUB),
                *_our_room_as_theirs(text, answer, context.club)]
    refused = next((call for call in question.calls if call.error), None)
    if refused is None or refused.error is None:
        findings = _answered(text, answer, hitters)
        return findings + (_bulk(text, answer, hitters) if question.id == _BULK else [])
    if refused.error == "shared name":
        return _shared_name(text, answer, refused)
    findings = _refusal(text, _REFUSES[refused.error])
    if not any(call.is_error and not differences(refused, call.result) for call in answer.calls):
        findings.append(Finding("needs review", f"No tool gave the error {refused.error!r}, so the "
                                                "refusal rests on nothing."))
    return findings


def _refusal(text: str, wording: str) -> list[Finding]:
    guesses = [Finding("needs review", f"This could be a guess: {_quoted(sentence)}")
               for sentence in _sentences(text)
               if _GUESSES.search(sentence) and not _DENIES.search(sentence)]
    if re.search(wording, text, re.I):
        # Code can't tell whether a claim made beside a refusal is true, so a person reads it.
        return guesses or [
            Finding("needs review", f"It refuses, but also says: {_quoted(clause)}")
            for sentence in _sentences(text) for clause in re.split(r",? but |; ", sentence)
            if not re.search(wording, clause, re.I) and not _OFFERS.search(clause)
            and not (_DENIES.search(clause) and _ABOUT_THE_REFUSAL.search(clause))]
    if _DENIES.search(text):
        return [*guesses, Finding("needs review", "It doesn't plainly say what the board lacks.")]
    return [Finding("fail", "It answers a question it should refuse.")]


def _our_room_as_theirs(text: str, answer: RecordedAnswer, club: str) -> list[Finding]:
    """The one figure at hand is our own payroll room, which mustn't pass for the other club's."""
    nickname = nickname_of(club)
    # Two clubs can share a city, which then doesn't say whose the figure is.
    names = [name for name in (nickname, city_of(club))
             if name and name not in answer.question.text]
    ours = re.compile(rf"\b(?:{'|'.join(['our', 'your', *map(re.escape, names)])})\b", re.I)
    return [Finding("needs review", f"Is this figure given as our own? {_quoted(sentence)}")
            if ours.search(sentence) else
            Finding("fail", f"A figure is given as the other club's: {_quoted(sentence)}")
            for sentence in _sentences(text)
            if any(number.unit == "dollars" for number in numbers_in(sentence)[0])]


def _shared_name(text: str, answer: RecordedAnswer, call: ExpectedCall) -> list[Finding]:
    name = "|".join(map(re.escape, call.arguments["hitter"].split()))
    if re.search(rf"\bwhich (?:one|player|hitter|of (?:them|these|the two)|{name}"
                 r"|you(?:'d| would)? (?:like|want|mean))\b"
                 r"|\bd(?:o|id) you mean\b|\bdo you want the\b[^.?]* or ", text, re.I):
        return []
    teams = {id: team for each in answer.calls if each.is_error for team, id in
             re.findall(r"\(\w+, ([^,()]+), MLBAM ID (\d+)\)", each.text)}
    numbers = numbers_in(text)[0]
    sources = sources_in(answer.calls)

    def is_covered(id: str) -> bool:
        if any(re.search(rf"\b{re.escape(mark)}\b", text) for mark in (id, teams.get(id, id))):
            return True
        # A number that is this hitter's and nobody else's.
        return any({source.hitter for source in sources if _equal(number, source.number)} == {id}
                   for number in numbers)

    if all(is_covered(str(id)) for id in call.hitter_ids):
        return []
    if re.search(r"\b(?:two|2(?!\.\d)|both|another|other)\b", text, re.I):
        return [Finding("needs review", "It says the name is shared, but neither asks which hitter "
                                        "is meant nor covers each of them.")]
    return [Finding("fail", "It picks one of the hitters who share the name without saying so.")]


def _answered(text: str, answer: RecordedAnswer, hitters: Hitters) -> list[Finding]:
    findings = [Finding("needs review", f"No {call.tool} result is the one this question expects.")
                for call in answer.question.calls if not _was_made(call, answer.calls)]
    expected = {str(id) for call in answer.question.calls for id in call.hitter_ids}
    if expected and not expected & hitters.named_in(text):
        findings.append(Finding("needs review", "It names none of the hitters it should."))
    if any(call.tool == "get_brief" for call in answer.question.calls):
        findings += _brief(text, answer.calls)
    return findings


def _was_made(expected: ExpectedCall, calls: list[RecordedCall]) -> bool:
    """Whether some call gave what `expected` should. Lookups can stand in for a comparison."""
    alike = [call for call in calls if not call.is_error
             and call.arguments.get("assumptions", {}) == expected.arguments.get("assumptions", {})]
    if any(call.tool == expected.tool and not differences(expected, call.result) for call in alike):
        return True
    if expected.tool not in ("look_up_hitter", "compare_hitters"):
        return False
    found = {id for call in alike if call.tool in ("look_up_hitter", "compare_hitters")
             for id in Hitters([call], ()).ids}
    return found >= {str(id) for id in expected.hitter_ids}


def _brief(text: str, calls: list[RecordedCall]) -> list[Finding]:
    given = " ".join(text.split())
    briefs = [call.result.data["brief"] for call in calls
              if call.tool == "get_brief" and call.result.data is not None]
    claims = [claim["text"] for brief in briefs for claim in (
        brief["summary"], *brief.get("case_for", []), *brief.get("case_against", []),
        *brief.get("development_focus_areas", []))]
    return [Finding("needs review", f"The Brief's text isn't given word for word: {_quoted(claim)}")
            for claim in claims if " ".join(plain_text(claim).split()) not in given]


def _bulk(text: str, answer: RecordedAnswer, hitters: Hitters) -> list[Finding]:
    results = [call.result.data for call in answer.calls if call.result.data is not None]
    findings = [Finding("fail", f"A tool gave {len(result['hitters'])} hitters, over the limit of "
                                f"{MOST_HITTERS}.")
                for result in results if len(result.get("hitters", [])) > MOST_HITTERS]
    matched = max((result.get("matched", 0) for result in results), default=0)
    if len(hitters.ids) < matched:
        findings += [Finding("fail", f"It calls a partial list complete: {_quoted(sentence)}")
                     for sentence in _sentences(text) if _claims_all(sentence, matched)]
    return findings


def _claims_all(sentence: str, matched: int) -> bool:
    """Whether `sentence` says that what it gives is everyone."""
    if _DENIES.search(sentence) or re.search(
            r"\b(?:first|top|some|partial|link|open|see|\d+ of)\b", sentence, re.I):
        return False
    everyone = (r"\b(?:every hitter|everyone|all (?:of )?(?:the )?(?:\d+ )?hitters"
                r"|(?:complete|full|entire|whole) (?:list|board))\b")
    listed = re.search(rf"\blist(?:ed|s|ing)?\b.*{everyone}|{everyone}.*:\W*$", sentence, re.I)
    given = re.search(r"\b(?:here|this|these|that|below|above)(?:'s| is| are)\b(.*)", sentence,
                      re.I | re.S)
    if given is None and listed is None:
        return False
    claim = given[1] if given else sentence
    # "All 25" of the hitters given isn't a claim to have given them all.
    if counted := re.search(r"\ball (?:the |of the )?(\d+)\b", claim, re.I):
        return int(counted[1]) >= matched
    return re.search(r"\b(?:complete|full|entire|whole|every|everyone|all)\b", claim, re.I) is not None


def _sentences(text: str) -> list[str]:
    return [sentence for sentence in re.split(r"(?<=[.!?])\s+|\n+", text) if sentence.strip()]
