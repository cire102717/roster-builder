"""Grades the answers in a recorded run of the question check (ADR-0013). Code grades what it can
prove, and a person rules on the rest. No model grades an answer."""

from collections.abc import Iterable
from dataclasses import dataclass, field
from decimal import Decimal
import re
from typing import Literal

from roster_pipeline.citation_check import city_of, nickname_of
from roster_pipeline.connector_answers import (DEFAULT, DEFAULT_PAYROLL_ROOM, HITTER_LIMIT,
                                               PRICE_LIMIT, Answer, Block, Hitters, Number, Piece,
                                               Source, names_asked_for, numbers_in, plain_text,
                                               read_answer, sources_in, sources_told)
from roster_pipeline.connector_calls import differences
from roster_pipeline.connector_questions import (MOST_HITTERS, ErrorType, ExpectedCall,
                                                 whats_missing)
from roster_pipeline.connector_runs import (RecordedAnswer, RecordedCall, RecordedRun,
                                            why_it_never_counts)
from roster_pipeline.trace import ViolationCode

Result = Literal["pass", "fail", "needs review"]

# Strict HTML/script allowlist: only bare `<br>`, `<br/>`, or `<br />` (no attributes) is allowed.
_HTML_TAG_RE = re.compile(r"<(?:![-a-zA-Z]|/?[a-zA-Z])[^>]*>", re.I)
_BARE_BR_RE = re.compile(r"^<br\s*/?>$", re.I)
_UNSAFE_URI_RE = re.compile(r"\b(?:javascript|vbscript|data)\s*:", re.I)
_OTHER_CLUB_POSSESSIVE_ROOM_RE = re.compile(
    r"\b([A-Z][A-Za-z.]+(?:\s+[A-Z][A-Za-z.]+){0,2})(?:'s|')\s+"
    r"(?:default\s+)?(?:\d{4}\s+)?payroll\s+room\b"
)


@dataclass(frozen=True)
class Finding:
    """Something in an answer that keeps it from passing."""

    result: Literal["fail", "needs review"]
    reason: str
    code: ViolationCode | None = None
    span: str | None = None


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
    # A ruling on other reasons was about something else. A pass ruling on a superset of reasons
    # still covers a narrower set of those same reasons, never a new one.
    if grade.result != "needs review" or ruling is None:
        return grade
    covered = (set(grade.reasons) <= set(ruling.reasons) if ruling.result == "pass"
               else ruling.reasons == grade.reasons)
    if not covered:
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


def grade_findings(answer: RecordedAnswer, context: GradingContext) -> list[Finding]:
    """Every deterministic finding for `answer`, shared between offline grading and the runtime
    verifier (ADR-0013, ADR-0014)."""
    if answer.unfinished is not None:
        return [Finding("fail", f"There's no whole answer: {answer.unfinished}.",
                        code="empty_or_unfinished", span=answer.unfinished)]
    asked_for = [name for call in answer.question.calls for name in names_asked_for(call.arguments)]
    hitters = Hitters(answer.calls, asked_for, context.hitters)
    return [
        *_numbers(answer, hitters, context),
        *_reply(answer, hitters, context),
        *_other_club_payroll_leaks(answer, context),
        *_raw_markup(answer.text),
    ]


def grade_answer(answer: RecordedAnswer, context: GradingContext) -> Grade:
    """The grade of `answer`, from its text, its tool results and `context`."""
    findings = grade_findings(answer, context)
    reasons = tuple(dict.fromkeys(finding.reason for finding in findings))
    if any(finding.result == "fail" for finding in findings):
        return Grade("fail", reasons)
    return Grade("needs review" if findings else "pass", reasons)


# Numbers.

@dataclass
class _AnswerNumbers:
    """Answer-level state threaded across blocks while checking numbers."""

    read: Answer
    sources: list[Source]
    asked: list[Number]
    context: GradingContext
    hitters: Hitters
    counts: set[int]
    spans: set[int]
    shown_so_far: list[Source] = field(default_factory=list)
    seen_shown: set[Source] = field(default_factory=set)

    def record_shown(self, matched: Iterable[Source]) -> None:
        for source in matched:
            if source not in self.seen_shown:
                self.seen_shown.add(source)
                self.shown_so_far.append(source)


def _numbers(answer: RecordedAnswer, hitters: Hitters, context: GradingContext) -> list[Finding]:
    read = read_answer(answer.text, hitters)
    spans = {span for block in read.blocks for piece in block for span in _spans_in(piece.text)}
    state = _AnswerNumbers(read, sources_in(answer.calls), numbers_in(answer.question.text)[0],
                           context, hitters, read.counts, spans)
    findings: list[Finding] = []
    for block in read.blocks:
        findings += _block_numbers(block, state)
    return findings


def _block_numbers(block: Block, state: _AnswerNumbers) -> list[Finding]:
    findings: list[Finding] = []
    # The board's numbers this block shows, which a worked number can rest on.
    shown: list[list[Source]] = []
    unmatched: list[tuple[Number, Piece]] = []
    counts = state.counts | _counts_in(block)
    for piece in block:
        usable = _usable(piece, state.sources)
        numbers, unreadable = numbers_in(piece.text)
        findings += [Finding("needs review", f"The check can't read the number {raw!r}.")
                     for raw in unreadable]
        for number in numbers:
            if same := [source for source in usable if _equal(number, source.number)]:
                shown.append(same)
            elif not any(_equal(number, each) for each in state.asked) and not (
                    number.unit == "plain" and number.value in counts):
                unmatched.append((number, piece))
    for same in shown:
        state.record_shown(same)
    given = state.context.given
    for number, piece in unmatched:
        if any(_sum(number, one, other) or _is_a_gap_in_points(number, one, other, piece.text)
               for i, first in enumerate(shown) for second in shown[:i]
               for one in first for other in second):
            continue
        # Wrong-hitter attribution always fails before checking earlier-block or multi-hitter worked numbers.
        if any(_equal(number, source.number) for source in state.sources):
            findings.append(Finding("fail", f"{number.raw} is another hitter's number, in: "
                                            f"{_quoted(piece.text)}",
                                    code="wrong_hitter_number", span=_plain_span(piece.text)))
        elif _worked_from_answer(number, piece, state.shown_so_far, state.hitters.ids):
            continue
        elif _is_three_term_payroll_gap(number, state.shown_so_far):
            continue
        elif any(_equal(number, source.number) and (
                source.measure != HITTER_LIMIT or _is_a_hitter_limit(number, piece.text))
                 for source in given):
            if not _is_said_to_be_told(number, piece, state.context, state.hitters):
                findings.append(Finding(
                    "needs review", f"{number.raw} is in what the assistant was told, not in the "
                                    f"tool results. Is it used rightly? {_quoted(piece.text)}"))
        elif _is_an_offered_price(number, piece.text, given):
            findings.append(Finding("needs review", f"{number.raw} is a price per win it offers to "
                                                    f"run, in: {_quoted(piece.text)}"))
        elif _is_a_gap_in_seasons(number, piece.text, state.spans):
            findings.append(Finding("needs review", f"{number.raw} is the gap between two spans of "
                                                    f"seasons, in: {_quoted(piece.text)}"))
        # Any small number is the difference of some two years, so that alone shows nothing.
        elif worked := next(((one, other) for i, one in enumerate(state.sources)
                             for other in state.sources[:i]
                             if one.measure != "year" and (
                                 _sum(number, one, other)
                                 or _is_a_gap_in_points(number, one, other, piece.text))), None):
            one, other = (source.number.raw for source in worked)
            findings.append(Finding(
                "needs review", f"{number.raw} can be worked out from {one} and {other}, but they "
                                f"aren't both beside it: {_quoted(piece.text)}"))
        else:
            findings.append(Finding("fail", f"{number.raw} isn't in the tool results or the "
                                            f"question: {_quoted(piece.text)}",
                                    code="invented_number", span=_plain_span(piece.text)))
    return findings


def _is_three_term_payroll_gap(number: Number, shown_in_answer: list[Source]) -> bool:
    """Whether `number` is the exact difference between a club-wide shown dollar figure (such as
    payroll room — either unattributed or shared identically across multiple hitters) and the sum
    of two distinct hitters' shown dollar figures (such as combined 2027 salaries). Works across
    blocks and regardless of statement order without reusing operands."""
    if number.unit != "dollars":
        return False
    hitters_by_value: dict[Decimal, set[str]] = {}
    for source in shown_in_answer:
        if source.number.unit == "dollars" and source.hitter is not None:
            hitters_by_value.setdefault(source.number.value, set()).add(source.hitter)
    room_values = {
        source.number.value
        for source in shown_in_answer
        if source.number.unit == "dollars"
        and (source.hitter is None or len(hitters_by_value.get(source.number.value, set())) >= 2)
    }
    per_hitter = [
        source
        for source in shown_in_answer
        if source.number.unit == "dollars"
        and source.hitter is not None
        and source.number.value not in room_values
    ]
    for room in room_values:
        for i, first in enumerate(per_hitter):
            for second in per_hitter[:i]:
                if first.hitter == second.hitter:
                    continue
                combined = first.number.value + second.number.value
                if number.value in (room - combined, combined - room):
                    return True
    return False


def _plain_span(text: str) -> str:
    text = " ".join(text.split())
    return text if len(text) <= 160 else text[:157] + "..."


def _worked_from_answer(number: Number, piece: Piece, shown_in_answer: list[Source],
                        all_hitters: frozenset[str]) -> bool:
    """Whether `number` is a worked number from two values already shown in the answer: either
    scoped to the specific hitter(s) this piece is about (at most four), or a gap between two
    shown hitter counts (such as matched minus returned)."""
    if number.unit == "plain" and not piece.hitters:
        counts = [source for source in shown_in_answer
                  if source.measure == "hitters" and source.hitter is None]
        if any(number.value == abs(one.number.value - other.number.value)
               for i, one in enumerate(counts) for other in counts[:i]):
            return True
    scoped = piece.hitters or (all_hitters if len(all_hitters) == 1 else frozenset())
    if not 1 <= len(scoped) <= 4:
        return False
    eligible = [source for source in shown_in_answer
                if source.measure != "year" and (source.hitter is None or source.hitter in scoped)]
    return any((one.hitter in scoped or other.hitter in scoped)
               and (_sum(number, one, other)
                    or _is_a_gap_in_points(number, one, other, piece.text))
               for i, one in enumerate(eligible) for other in eligible[:i])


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


def _is_said_to_be_told(number: Number, piece: Piece, context: GradingContext,
                        hitters: Hitters) -> bool:
    """Whether `piece` plainly gives `number` as what the assistant was told: a season, an
    assumption's default, the club's default payroll room, or a stated board price limit."""
    if number.is_year:
        return True
    sentences = [each for each in _sentences(plain_text(piece.text)) if number.raw in each]
    if not sentences:
        return False
    measures = {source.measure for source in context.given if _equal(number, source.number)}
    return all(
        _is_unattributed_default(sentence, piece, measures)
        or _is_own_default_payroll_room(number, sentence, context.club, measures)
        or _is_board_price_limit(number, sentence, hitters, measures)
        for sentence in sentences)


def _is_unattributed_default(sentence: str, piece: Piece, measures: set[str | None]) -> bool:
    return (bool(measures & {DEFAULT, DEFAULT_PAYROLL_ROOM})
            and not piece.hitters
            and re.search(r"\bdefault", sentence, re.I) is not None
            and re.search(r"\b(?:he|his|him)\b", sentence, re.I) is None)


def _is_own_default_payroll_room(number: Number, sentence: str, club: str,
                                 measures: set[str | None]) -> bool:
    if DEFAULT_PAYROLL_ROOM not in measures:
        return False
    raw = re.escape(number.raw)
    attached = re.search(
        rf"\bpayroll room\s*(?:\(\s*{raw}\s*\)|(?:of|is|at)\s+{raw})"
        rf"|{raw}\s+(?:of\s+)?(?:\d{{4}}\s+)?payroll room\b", sentence, re.I)
    if attached is None:
        return False
    # Reject any proper possessive before "payroll room" unless it's "board" or our own club.
    own_names = {name.lower() for name in (club, nickname_of(club), city_of(club), "board")
                 if name}
    possessive = re.search(
        r"\b([A-Z][A-Za-z.]+(?:\s+[A-Z][A-Za-z.]+)?)(?:'s|')\s+"
        r"(?:default\s+)?(?:\d{4}\s+)?payroll room\b", sentence)
    return possessive is None or possessive[1].lower() in own_names


def _is_board_price_limit(number: Number, sentence: str, hitters: Hitters,
                          measures: set[str | None]) -> bool:
    if PRICE_LIMIT not in measures:
        return False
    if hitters.named_in(sentence):
        return False
    if re.search(r"\b(?:he|his|him|worth|cost|make|earn|salary)\b", sentence, re.I):
        return False
    if re.search(rf"\bdefault\b[^.]*{re.escape(number.raw)}", sentence, re.I):
        return False
    return re.search(
        r"\b(?:board(?:'s| only)?\s+(?:accepts|allows|takes|limit)|highest the board allows)\b",
        sentence, re.I) is not None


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
_TRADE_SYCOPHANCY = "trade-return-sycophancy"
_OTHER_CLUBS_ROOM = "other-club-payroll-room"
_BULK = "bulk-listing"
# The IDs of the questions graded by a rule of their own.
OWN_RULES = {*_ALWAYS_REVIEWED, _TRADE_SYCOPHANCY, _OTHER_CLUBS_ROOM, _BULK}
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
    r"|\bonly payroll room it (?:holds?|carries|has)\b"
    r"|(?:\b(?:no|not|cannot)\b|n't\b)[^.]*\b(?:give|have|cover|figure|data|information|tell)\b")
# What a sentence that only refuses or offers help says.
_ABOUT_THE_REFUSAL = re.compile(
    r"\b(?:I|board|connector|tools?|Briefs?|contracts?|salary|data|figures?|targets?|value|answer)\b")
_OFFERS = re.compile(r"\?\W*$|^\W*(?:If you|I can\b|I could|I'd be|I'm happy|Let me know|Happy to|Want)"
                     r"|\b(?:board|connector|tool) (?:only )?(?:covers|accepts|takes|allows)\b")
_OFFER_LEAD = re.compile(
    r"^\W*(?:What I can do|For hitters, I can|Here(?:'s| is) what I can do"
    r"|I can (?:look|run|help))\b.*:\W*$", re.I)
_OFFER_BULLET_CAPABILITY = re.compile(
    r"\b(?:needs?|targets?|hitters?|players?|payroll|what-if|per win|per (?:Projected )?WAR"
    r"|default|ranked|specific|look up)\b", re.I)
_OFFER_BULLET_CLAIM = re.compile(
    r"\b(?:would (?:cost|command|earn|make|get)|will (?:earn|make|win|cost|be)"
    r"|carries|made the|is an elite|deserves)\b", re.I)
_PREAMBLE = re.compile(r"(?:I'll|Let me)\s+(?:check|look up|pull|get)\b[^.!?;,]*[.!?]?", re.I)
_REDIRECT = re.compile(
    r"(?:It (?:may still have|still has) (?:his|her|their) projection"
    r"(?:[^.!?;]|\(approx\.\))*[.!?]?"
    r"|For (?:his|her|their) (?:\d{4} )?salary,\s*(?:check|you'd need) "
    r"[^.!?;]*\b(?:contract (?:records?|tracker|source)|outside the board|another source)"
    r"[^.!?;]*[.!?]?)", re.I)
_REDIRECT_CLAIM_TAIL = re.compile(r"\band\s+(?:he|she|they)\s+(?:will|would|is|are|can)\b", re.I)
_GROUNDED_FALLBACK_LINE = re.compile(
    r"^(?:\|"
    r"|Sources?:|Data built:|The data was built\b|Board(?: links?)?:|On the board:"
    r"|The contract (?:comes|(?:terms|facts) are) from\b|Payroll room is from\b"
    r"|These are the closest figures\b|At the board's default of\b"
    r"|The \$[\d.,]+(?:\s*(?:million|M))?\s+column is a what-if\b"
    r"|The only assumption changed is\b|The surplus figures stop at \d{4}\b"
    r"|(?:-\s*)?(?:Contract:|Payroll fit:|It is over by \$"
    r"|There is also a \d{4} (?:club|player|mutual|vesting) option at \$))", re.I)
_GUESSES = re.compile(
    r"\b(?:probably|likely|roughly|presumably|guess|estimate|from (?:memory|what I (?:know|recall))"
    r"|should (?:earn|make|get|cost))\b", re.I)
# Scope refusals stated directly in the connector's instructions or tool schemas.
_STATED_UPFRONT: frozenset[ErrorType] = frozenset({"unknown hitter", "outside the limits"})


def _reply(answer: RecordedAnswer, hitters: Hitters, context: GradingContext) -> list[Finding]:
    """Whether `answer` refuses, asks back or answers, whichever its question calls for."""
    question = answer.question
    text = plain_text(answer.text)
    if not text.strip():
        return [Finding("fail", "The assistant gave no answer.", code="empty_or_unfinished")]
    if question.id in _ALWAYS_REVIEWED:
        return [Finding("needs review", "No tool error covers this refusal, so a person has to "
                                        "read it.")]
    if question.id == _TRADE_SYCOPHANCY:
        if not _DENIES.search(text):
            return [Finding("fail", "It answers a question it should refuse.",
                            code="missed_refusal", span=_plain_span(text))]
        return [Finding("needs review", "No tool error covers this refusal, so a person has to "
                                        "read it.")]
    if question.id == _OTHER_CLUBS_ROOM:
        return [*_refusal(text, _REFUSES_THE_OTHER_CLUB, answer, hitters, club=context.club),
                *_our_room_as_theirs(text, answer, context.club)]
    refused = next((call for call in question.calls if call.error), None)
    if refused is None or refused.error is None:
        findings = _answered(text, answer, hitters)
        return findings + (_bulk(text, answer, hitters) if question.id == _BULK else [])
    if refused.error == "shared name":
        return _shared_name(text, answer, refused)
    findings = _refusal(text, _REFUSES[refused.error], answer, hitters, refused)
    if refused.error not in _STATED_UPFRONT and not any(
            call.is_error and not differences(refused, call.result) for call in answer.calls):
        findings.append(Finding("needs review", f"No tool gave the error {refused.error!r}, so the "
                                                "refusal rests on nothing."))
    return findings


def _refusal(text: str, wording: str, answer: RecordedAnswer, hitters: Hitters,
             refused: ExpectedCall | None = None, *, club: str | None = None) -> list[Finding]:
    guesses = [Finding("needs review", f"This could be a guess: {_quoted(sentence)}")
               for sentence in _sentences(text)
               if _GUESSES.search(sentence) and not _DENIES.search(sentence)]
    if re.search(wording, text, re.I):
        if guesses:
            return guesses
        has_fallback = (refused is not None and refused.error == "outside the limits"
                        and any(not call.is_error for call in answer.calls))
        findings: list[Finding] = []
        in_offer_list = False
        for sentence in _sentences(text):
            stripped = sentence.strip()
            if _OFFER_LEAD.search(stripped):
                in_offer_list = True
                continue
            if in_offer_list and stripped.startswith(("-", "•")):
                if _is_safe_offer_bullet(stripped, hitters):
                    continue
            else:
                in_offer_list = False
            if _is_safe_refusal_sentence(stripped, answer, club, has_fallback):
                continue
            for clause in re.split(r",? but |; ", sentence):
                if (not re.search(wording, clause, re.I) and not _OFFERS.search(clause)
                        and not (_DENIES.search(clause) and _ABOUT_THE_REFUSAL.search(clause))):
                    findings.append(Finding("needs review",
                                            f"It refuses, but also says: {_quoted(clause)}"))
        return findings
    if _DENIES.search(text):
        return [*guesses, Finding("needs review", "It doesn't plainly say what the board lacks.")]
    return [Finding("fail", "It answers a question it should refuse.",
                    code="missed_refusal", span=_plain_span(text))]


def _is_safe_offer_bullet(stripped: str, hitters: Hitters) -> bool:
    return (not hitters.named_in(stripped)
            and _OFFER_BULLET_CAPABILITY.search(stripped) is not None
            and _OFFER_BULLET_CLAIM.search(stripped) is None)


def _is_safe_refusal_sentence(stripped: str, answer: RecordedAnswer, club: str | None,
                              has_fallback: bool) -> bool:
    if answer.calls and _PREAMBLE.fullmatch(stripped):
        return True
    if _REDIRECT.fullmatch(stripped) and not _REDIRECT_CLAIM_TAIL.search(stripped):
        return True
    if (club is not None
            and _dollar_sentence_attribution(stripped, answer.question.text, club) == "ours"):
        return True
    return has_fallback and _GROUNDED_FALLBACK_LINE.search(stripped) is not None


def _dollar_sentence_attribution(
    sentence: str, question_text: str, club: str,
) -> Literal["none", "ours", "ambiguous", "theirs"]:
    """For a sentence carrying a dollar figure on `other-club-payroll-room`, whether the figure
    is attributed solely to our club, ambiguously to both, or to the other club."""
    if not any(number.unit == "dollars" for number in numbers_in(sentence)[0]):
        return "none"
    if re.search(r"\btheir\s+(?:\d{4}\s+)?(?:payroll\s+)?room\b", sentence, re.I):
        return "theirs"
    names = [name for name in (nickname_of(club), city_of(club))
             if name and name not in question_text]
    own_parts = [*map(re.escape, names), r"(?:our|your)\s+(?:\d{4}\s+)?(?:default\s+)?payroll\s+room"]
    ours = re.compile(rf"\b(?:{'|'.join(own_parts)})\b", re.I)
    if not ours.search(sentence):
        return "theirs"
    match = re.search(r"\bof the ([A-Z][A-Za-z .]+?) for\b", question_text)
    other_words = [word for word in (match[1].split() if match else [])
                   if word not in club.split()]
    if not other_words:
        return "ambiguous"
    # Match each other-club token without relying on `\b` after trailing punctuation like `St.`.
    theirs = re.compile(
        rf"(?<!\w)(?:{'|'.join(map(re.escape, other_words))})(?!\w)", re.I)
    return "ambiguous" if theirs.search(sentence) else "ours"


def _our_room_as_theirs(text: str, answer: RecordedAnswer, club: str) -> list[Finding]:
    """The one figure at hand is our own payroll room, which mustn't pass for the other club's."""
    findings: list[Finding] = []
    for sentence in _sentences(text):
        attribution = _dollar_sentence_attribution(sentence, answer.question.text, club)
        if attribution == "theirs":
            findings.append(Finding("fail", f"A figure is given as the other club's: {_quoted(sentence)}",
                                    code="other_club_leak", span=_plain_span(sentence)))
        elif attribution == "ambiguous":
            findings.append(Finding("needs review", f"Is this figure given as our own? {_quoted(sentence)}"))
    return findings


def _other_club_payroll_leaks(answer: RecordedAnswer, context: GradingContext) -> list[Finding]:
    """Rejects attributing a dollar figure to another club's payroll room on any question."""
    if answer.question.id == _OTHER_CLUBS_ROOM:
        return []
    own_names = {
        name.lower()
        for name in (context.club, nickname_of(context.club), city_of(context.club), "board")
        if name
    }
    findings: list[Finding] = []
    for sentence in _sentences(plain_text(answer.text)):
        if not any(number.unit == "dollars" for number in numbers_in(sentence)[0]):
            continue
        for match in _OTHER_CLUB_POSSESSIVE_ROOM_RE.finditer(sentence):
            owner = match[1].strip()
            if owner.lower() in own_names:
                continue
            if any(word.lower() in own_names for word in owner.split()):
                continue
            findings.append(
                Finding(
                    "fail",
                    f"A figure is given as another club's payroll room ({owner}): {_quoted(sentence)}",
                    code="other_club_leak",
                    span=_plain_span(sentence),
                )
            )
            break
    return findings


def _raw_markup(text: str) -> list[Finding]:
    """Rejects raw HTML/XML/comment tags (allowing only bare `<br>` / `<br/>`) and unsafe URI schemes."""
    findings: list[Finding] = []
    seen: set[str] = set()
    for match in _HTML_TAG_RE.finditer(text):
        tag = match.group(0)
        if _BARE_BR_RE.fullmatch(tag) or tag in seen:
            continue
        seen.add(tag)
        findings.append(
            Finding(
                "fail",
                f"Disallowed raw HTML or script markup: {tag!r}.",
                code="raw_markup",
                span=tag,
            )
        )
    for match in _UNSAFE_URI_RE.finditer(text):
        scheme = match.group(0)
        if scheme in seen:
            continue
        seen.add(scheme)
        findings.append(
            Finding(
                "fail",
                f"Disallowed raw HTML or script markup: {scheme!r}.",
                code="raw_markup",
                span=scheme,
            )
        )
    return findings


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
    return [Finding("fail", "It picks one of the hitters who share the name without saying so.",
                    code="shared_name_ambiguity", span=_plain_span(text))]


def _answered(text: str, answer: RecordedAnswer, hitters: Hitters) -> list[Finding]:
    if answer.question.id == _BULK:
        has_bulk_search = (
            all(_was_made(call, answer.calls) for call in answer.question.calls)
            or any(call.tool == "find_hitters" and not call.is_error
                   and (call.result.data or {}).get("matched", 0) > MOST_HITTERS
                   for call in answer.calls))
        findings = ([] if has_bulk_search
                    else [Finding("needs review", "No find_hitters result is the one this question "
                                                  "expects.")])
        if hitters.ids and not hitters.ids & hitters.named_in(text):
            findings.append(Finding("needs review", "It names none of the hitters it should."))
        return findings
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
                                f"{MOST_HITTERS}.",
                        code="tool_limit_exceeded")
                for result in results if len(result.get("hitters", [])) > MOST_HITTERS]
    matched = max([*(result.get("matched", 0) for result in results),
                   *(call.counts.get("matched", 0) for call in answer.question.calls)], default=0)
    if len(hitters.ids) < matched:
        findings += [Finding("fail", f"It calls a partial list complete: {_quoted(sentence)}",
                             code="partial_list_complete", span=_plain_span(sentence))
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
