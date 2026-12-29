"""Reads what the question check grades: the numbers in an answer, a tool's result or what
the assistant was told, the hitters a text names, and the paragraphs, list items and table rows of an
answer (ADR-0013)."""

from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from decimal import Decimal
import re
from typing import Any, Literal
import unicodedata

from roster_pipeline.citation_check import NumericToken, extract_numeric_tokens
from roster_pipeline.connector_runs import RecordedCall

Unit = Literal["dollars", "percent", "date", "plain"]


@dataclass(frozen=True)
class Number:
    """A number as text gives it. Equal amounts written differently have the same unit and value."""

    raw: str
    unit: Unit
    # Dollars are in dollars, and 81% is 81. A date is YYYYMMDD, with 0000 for a year it leaves out.
    value: Decimal

    @property
    def is_year(self) -> bool:
        return self.unit == "plain" and self.value in range(1900, 2101)


_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
_DATE = re.compile(
    rf"\b(?P<month>{'|'.join(_MONTHS)})[a-z]*\.? (?P<day>\d{{1,2}})(?:st|nd|rd|th)?\b(?![.,]?\d)"
    r"(?:,? (?P<year>\d{4})\b)?"
    r"|\b(?P<iso>\d{4}-\d{2}-\d{2})\b")
_LINK = re.compile(r"\[([^\]]*)\]\([^)]*\)")
_ADDRESS = re.compile(r"\bhttps?://[^\s)>\]]+")
# The licenses' names hold version numbers.
_LICENSE = re.compile(r"\b(?:CC BY-SA|ODC-BY) \d\.\d\b")
# "$1 to $50 million", whose first number is in millions too.
_DOLLAR_RANGE = re.compile(r"\$(\d{1,3}(?:\.\d+)?)( to |[–-]| and )\$?(\d+(?:\.\d+)?) ?(million|M)\b")
_SCALED = re.compile(r"([\d,]+(?:\.\d+)?)\s*(million|billion|thousand|[MB]|(?<=\d)[Kk])\b", re.I)
_SCALES = {"k": 1_000, "thousand": 1_000, "m": 1_000_000, "million": 1_000_000,
           "b": 1_000_000_000, "billion": 1_000_000_000}


def plain_text(text: str) -> str:
    """`text` without Markdown's emphasis, its links' addresses or curly apostrophes."""
    return re.sub(r"[*`]", "", _ADDRESS.sub(" ", _LINK.sub(r"\1", text))).replace("’", "'")


def numbers_in(text: str) -> tuple[list[Number], list[str]]:
    """The numbers `text` gives, and any it gives in a form that can't be compared."""
    numbers: list[Number] = []

    def take_date(match: re.Match[str]) -> str:
        if match["iso"]:
            value = int(match["iso"].replace("-", ""))
        else:
            value = (int(match["year"] or 0) * 10_000 + int(match["day"])
                     + (_MONTHS.index(match["month"]) + 1) * 100)
        numbers.append(Number(match[0], "date", Decimal(value)))
        return " ; "

    text = _DATE.sub(take_date, _LICENSE.sub(" ", plain_text(text)))
    # An en dash that starts a number is a minus sign. One inside a range isn't.
    text = re.sub(r"(?:(?<=[\s(|:])|^)–(?=[$.\d])", "−", text)
    text = _DOLLAR_RANGE.sub(r"$\1 \4\2$\3 \4", text)
    # A unit on its own isn't a number.
    text = re.sub(r"\bin (?:millions|thousands)\b", "", text)
    text = re.sub(r"\s+percentage points?\b", "%", text)
    # How far short a club is comes as a positive number, though these words read as negative.
    text = re.sub(r"\b(?:shortfall|deficit)\b", "gap", text, flags=re.I)
    unreadable = []
    for token in extract_numeric_tokens(text):
        number = _number_of(token)
        if number is None:
            unreadable.append(token.raw)
        else:
            numbers.append(number)
    return numbers, unreadable


def _number_of(token: NumericToken) -> Number | None:
    raw = token.raw.strip()
    match token.kind:
        case "dollars_millions":
            return Number(raw, "dollars", token.value * 1_000_000)
        case "dollars_thousands":
            return Number(raw, "dollars", token.value * 1_000)
        case "dollars_exact":
            return Number(raw, "dollars", token.value)
        case "percent":
            return Number(raw, "percent", token.value)
        case "unverifiable":
            # The Briefs' rules refuse these forms. Here they can be read. The board gives nothing
            # else in thousands or millions, so a scaled number with no sign is dollars.
            if re.fullmatch(r"\d{4}", raw):
                return Number(raw, "plain", Decimal(raw))
            if scaled := _SCALED.fullmatch(raw):
                return Number(raw, "dollars", Decimal(scaled[1].replace(",", ""))
                              * _SCALES[scaled[2].lower()])
            return None
        case _:
            return Number(raw, "plain", token.value)


# What tools' numbers with no unit of their own measure, by field. Any other field is its own.
_MEASURES = {"projected_war_approx": "WAR", "club_best": "WAR", "regulars_median": "WAR",
             "short_by": "WAR", "matched": "hitters", "upgrades": "hitters", "targets": "hitters",
             "targets_fitting_payroll_room": "hitters"}
# The parts of a result that are about the club and the board, whoever else it's about.
_ABOUT_THE_BOARD = ("club", "sources", "assumptions_changed", "data_built", "notice", "board_url")


@dataclass(frozen=True)
class Source:
    """A number the tools gave."""

    number: Number
    # What it measures. Two numbers with no unit can be added only if this is the same. None for one
    # in a sentence, which could measure anything.
    measure: str | None
    # Whose it is. None if it's the club's or the board's.
    hitter: str | None


def sources_in(calls: Iterable[RecordedCall]) -> list[Source]:
    """Every number in the results of `calls`, errors included."""
    found: list[Source] = []

    def read(text: str, field: str, hitter: str | None) -> None:
        numbers = numbers_in(text)[0]
        # A value of its own, such as "1.3" or "92.7 mph".
        alone = len(numbers) == 1 and re.fullmatch(r"\S+(?: [a-z]+)?", text) is not None
        for number in numbers:
            measure = ("year" if number.is_year else _MEASURES.get(field, field) if alone else None)
            found.append(Source(number, measure, hitter))
            if number.unit == "plain" and "in millions of dollars" in text:
                dollars = Number(number.raw, "dollars", number.value * 1_000_000)
                found.append(Source(dollars, measure, hitter))
            if number.unit == "date" and number.value >= 10_000:
                year = Number(number.raw, "plain", number.value // 10_000)
                found.append(Source(year, "year", hitter))
                if field == "data_built":
                    # The board is about the season after its data, which an empty list doesn't say.
                    coming = Number(number.raw, "plain", year.value + 1)
                    found.append(Source(coming, "year", hitter))

    def walk(value: Any, field: str, hitter: str | None) -> None:
        if isinstance(value, dict):
            hitter = _hitter_of(value) or hitter
            for key, each in value.items():
                read(key.replace("_", " "), key, None)
                walk(each, key, None if key in _ABOUT_THE_BOARD else hitter)
        elif isinstance(value, list):
            if field == "hitters":
                read(str(len(value)), field, None)
            for each in value:
                walk(each, field, hitter)
        elif value is not None and not isinstance(value, bool):
            read(str(value), field, hitter)

    for call in calls:
        walk(call.text if call.is_error else call.result.data, "text", None)
    return found


# The measure of an assumption's default.
DEFAULT = "default"
DEFAULT_PAYROLL_ROOM = "default payroll room"
# The measure of the most hitters a tool takes or gives.
HITTER_LIMIT = "hitter limit"
# The measure of the least and the most the board takes as dollars per Projected WAR.
PRICE_LIMIT = "price limit"


def sources_told(instructions: str, tools: Iterable[Mapping[str, Any]]) -> list[Source]:
    """What an answer can rest on in what the assistant is given before it calls a tool: the dollar
    amounts and seasons in its instructions, the tools and their inputs, and the most hitters each
    tool takes or gives, measured as `HITTER_LIMIT`. An assumption's default is measured as
    `DEFAULT`, which tells it from a limit, and the limits on a win's price as `PRICE_LIMIT`."""
    found: list[Source] = []

    def read(text: str) -> None:
        # The unit is named once, for every number in the description.
        scale = (1_000_000 if "in millions of dollars" in text else
                 1 if "in dollars" in text else None)
        for number in numbers_in(text)[0]:
            is_default = re.search(rf"default is {re.escape(number.raw)}(?!,?\d|\.\d)", text)
            measure = ((DEFAULT_PAYROLL_ROOM if text.startswith("Payroll room") else DEFAULT)
                       if is_default else
                       PRICE_LIMIT if text.startswith("Dollars per Projected WAR") else None)
            if number.is_year:
                found.append(Source(number, "year", None))
            elif number.unit == "dollars":
                found.append(Source(number, measure, None))
            elif number.unit == "plain" and scale is not None:
                dollars = Number(number.raw, "dollars", number.value * scale)
                found.append(Source(dollars, measure, None))

    def walk(value: Any) -> None:
        if isinstance(value, Mapping):
            for key, each in value.items():
                if key == "description" and isinstance(each, str):
                    read(each)
                else:
                    walk(each)
        elif isinstance(value, list):
            for each in value:
                walk(each)

    read(instructions)
    for tool in tools:
        walk(tool)
        # The only plain numbers in a tool's own description count hitters.
        counts = [number for number in numbers_in(tool["description"])[0]
                  if number.unit == "plain" and not number.is_year]
        if counts:
            most = max(counts, key=lambda number: number.value)
            found.append(Source(most, HITTER_LIMIT, None))
    return found


def _hitter_of(value: Mapping[str, Any]) -> str | None:
    """Whose data `value` is: a hitter in a list, or a part of an answer that says who it's for."""
    who = value.get("hitter", value)
    return str(who["mlbam_id"]) if isinstance(who, dict) and "mlbam_id" in who else None


class Hitters:
    """The hitters an answer can be about: those in its tool results, any only asked for, and by
    full name alone, the rest of `on_the_board`."""

    def __init__(self, calls: Iterable[RecordedCall], asked_for: Iterable[str],
                 on_the_board: Iterable[str] = ()) -> None:
        # By MLBAM ID, or by name for one the tools gave nothing on.
        self._names: dict[str, str] = {}
        self._teams: dict[str, str] = {}
        self._rest: re.Pattern[str] | None = None
        for call in calls:
            self._read(call.result.data)
            asked_for = [*asked_for, *names_asked_for(call.arguments)]
        for name in asked_for:
            if not name.isdecimal() and not self.named_in(name):
                self._names[name] = name
        known = {_full_name(name) for name in self._names.values()}
        rest = {_full_name(name) for name in on_the_board} - known
        if rest:
            self._rest = re.compile(rf"\b(?:{'|'.join(map(re.escape, sorted(rest)))})\b")

    def _read(self, value: Any) -> None:
        if isinstance(value, dict):
            if "mlbam_id" in value:
                id = str(value["mlbam_id"])
                self._names[id], self._teams[id] = value["name"], value["team"]
            for each in value.values():
                self._read(each)
        elif isinstance(value, list):
            for each in value:
                self._read(each)

    @property
    def ids(self) -> frozenset[str]:
        """The hitters the tools gave something on."""
        return frozenset(self._teams)

    def named_in(self, text: str) -> frozenset[str]:
        """Who `text` names, by full name or surname. For a name two share, whichever its team or
        MLBAM ID tells apart, or else both."""
        text = _folded(text)
        written: dict[str, set[str]] = {}
        for id, name in self._names.items():
            full = _full_name(name)
            for form in (full, full.partition(" ")[2] or full):
                written.setdefault(form, set()).add(id)
        found: set[str] = set(self._rest.findall(text)) if self._rest else set()
        left = self._rest.sub("#", text) if self._rest else text
        # Longest first, so that one hitter's surname isn't read in another's full name.
        for form in sorted(written, key=len, reverse=True):
            left, times = re.subn(rf"\b{re.escape(form)}\b", "#", left)
            if times:
                same = written[form]
                told_apart = {id for id in same if len(same) > 1 and (
                    re.search(rf"\b{id}\b", text) or self._team_is_in(id, text))}
                found |= told_apart or same
        return frozenset(found)

    def _team_is_in(self, id: str, text: str) -> bool:
        team = self._teams.get(id)
        return team is not None and re.search(rf"\b{re.escape(team)}\b", text) is not None


def names_asked_for(arguments: Mapping[str, Any]) -> list[str]:
    """The hitters a tool call's arguments name."""
    return [*([arguments["hitter"]] if "hitter" in arguments else []),
            *arguments.get("hitters", [])]


def _full_name(name: str) -> str:
    return re.sub(r" (?:Jr|Sr|II|III)$", "", _folded(name))


def _folded(name: str) -> str:
    """`name` without accents, punctuation or a possessive. It keeps its case, so that a surname
    isn't read in a common word."""
    letters = "".join(c for c in unicodedata.normalize("NFD", name)
                      if not unicodedata.category(c).startswith("M"))
    letters = re.sub(r"['’]s\b", "", letters)
    return re.sub(r"['’.*`]", "", letters).replace("-", " ")


@dataclass(frozen=True)
class Piece:
    """Some text and the hitters it's about."""

    text: str
    hitters: frozenset[str]


# A paragraph, a heading or a list item, as one piece, or a table row, with a piece for each cell.
Block = list[Piece]


@dataclass
class Answer:
    """An answer's blocks, and how many items are in each of its lists and tables."""

    blocks: list[Block] = field(default_factory=list)
    counts: set[int] = field(default_factory=set)


_HEADING = re.compile(r"#{1,6}\s+(.*)|(\*\*[^*]+\*\*:?)$")
_ITEM = re.compile(r"(\s*)(?:[-*+•]|\d+[.)])\s+(.*)")
_NOBODY: frozenset[str] = frozenset()


def read_answer(text: str, hitters: Hitters) -> Answer:
    """The blocks of `text`, which is Markdown. A block that names nobody takes its hitters from
    the heading, the lead-in or the list item it's under."""
    answer = Answer()
    # Whom the last heading or lead-in named, and each list item the next line could be under.
    heading = lead_in = _NOBODY
    open_items: list[tuple[int, frozenset[str]]] = []
    sizes: dict[int, int] = {}
    headings = 0

    def close_lists(indent: int = -1) -> None:
        for each in [each for each in sizes if each > indent]:
            answer.counts.add(sizes.pop(each))

    for kind, lines in _grouped(text):
        if kind == "heading":
            close_lists()
            open_items.clear()
            headings += 1
            words = re.sub(r"^\d+[.)]\s+", "", lines[0])
            heading = lead_in = hitters.named_in(words)
            answer.blocks.append([Piece(words, heading)])
        elif kind == "item":
            match = _ITEM.fullmatch(lines[0])
            assert match is not None
            indent, words = len(match[1]), "\n".join([match[2], *lines[1:]])
            close_lists(indent)
            sizes[indent] = sizes.get(indent, 0) + 1
            while open_items and open_items[-1][0] >= indent:
                open_items.pop()
            above = open_items[-1][1] if open_items else lead_in
            about = hitters.named_in(words) or above
            open_items.append((indent, about))
            answer.blocks.append([Piece(words, about)])
        elif kind == "table":
            close_lists()
            rows = _rows(lines)
            answer.blocks += _table(rows, lead_in, hitters)
            answer.counts.add(len(rows) - 1)
        else:
            close_lists()
            open_items.clear()
            words = "\n".join(lines)
            about = hitters.named_in(words) or heading
            answer.blocks.append([Piece(words, about)])
            # Only the first paragraph under a heading, and a list after it, is sure to be about it.
            lead_in = about if words.rstrip(" *").endswith(":") else _NOBODY
            heading = _NOBODY
    close_lists()
    answer.counts.add(headings)
    return answer


def _grouped(text: str) -> list[tuple[str, list[str]]]:
    """The lines of `text`, grouped into headings, list items, tables and paragraphs."""
    groups: list[tuple[str, list[str]]] = []
    broken = True
    for line in text.splitlines():
        line = re.sub(r"^\s*>\s?", "", line).rstrip()
        if not line or re.fullmatch(r"\s*(?:```\w*|-{3,}|\*{3,}|_{3,})", line):
            broken = True
            continue
        if heading := _HEADING.fullmatch(line.strip()):
            groups.append(("heading", [heading[1] or heading[2]]))
            broken = True
            continue
        kind = ("table" if line.lstrip().startswith("|") else
                "item" if _ITEM.fullmatch(line) else "paragraph")
        if kind == "item" or broken or (kind == "table") != (groups[-1][0] == "table"):
            groups.append((kind, [line]))
        else:
            groups[-1][1].append(line)
        broken = False
    return groups


def _rows(lines: list[str]) -> list[list[str]]:
    """A table's rows, its header first, without the rule under it or a column that numbers them."""
    rows = [[cell.strip() for cell in line.strip().strip("|").split("|")] for line in lines]
    rows = [row for row in rows if not all(re.fullmatch(r":?-+:?", cell) for cell in row)]
    if len(rows) > 1 and all(row[0].strip("*#. ") == str(i) for i, row in enumerate(rows[1:], 1)):
        rows = [["", *row[1:]] for row in rows]
    return rows


def _table(rows: list[list[str]], above: frozenset[str], hitters: Hitters) -> list[Block]:
    """A cell is about whom its row names, or else its column."""
    header, *rest = rows
    columns = [hitters.named_in(cell) for cell in header]
    blocks = [[Piece(cell, about) for cell, about in zip(header, columns)]]
    for row in rest:
        named = frozenset().union(*map(hitters.named_in, row))
        blocks.append([Piece(cell, named or (columns[i] if i < len(columns) else _NOBODY) or above)
                       for i, cell in enumerate(row)])
    return blocks
