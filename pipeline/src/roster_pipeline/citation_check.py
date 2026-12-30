"""Deterministic fail-closed citation check for Acquisition & Development Briefs (ADR-0007).

Rejects any Brief draft that contains:
  - a missing or under/over-populated section
  - a claim citing no facts or an unknown fact ID
  - a numeric token that does not match any fact cited by that claim under explicit
    rounding and sign rules
  - raw HTML, XML, Markdown or URI markup
  - another committed club's name (case-insensitive)
  - prose exceeding per-field or total one-page print ceilings, or too many distinct facts

Also exposes the draft structures (`DraftClaim`, `DraftFocusArea`, `BriefDraft`) checked
before constructing a `PublishedBrief`."""

from collections.abc import Sequence
from dataclasses import dataclass, replace
from decimal import Decimal, InvalidOperation, ROUND_HALF_EVEN, ROUND_HALF_UP
import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from roster_pipeline.brief_models import (
    BriefFailureCode,
    CLAIM_MAX_CHARS,
    Claim,
    DevelopmentFocusArea,
    FOCUS_AREA_TITLE_MAX_CHARS,
    Fact,
    MAX_BRIEF_PROSE_CHARS,
    MAX_CITED_FACTS,
    MAX_SECTION_ITEMS,
    MIN_SECTION_ITEMS,
)
from roster_pipeline.facts import FactSheet
from roster_pipeline.models import ClubProfile


class DraftClaim(BaseModel):
    """Unchecked claim produced by a model client before the citation check."""

    model_config = ConfigDict(extra="forbid")

    text: str = ""
    fact_ids: list[str] = Field(default_factory=list)


class DraftFocusArea(BaseModel):
    """Unchecked development focus area produced by a model client."""

    model_config = ConfigDict(extra="forbid")

    area: str = ""
    text: str = ""
    fact_ids: list[str] = Field(default_factory=list)


class BriefDraft(BaseModel):
    """Structured model output checked by `check_citations` before publication."""

    model_config = ConfigDict(extra="forbid")

    summary: DraftClaim | None = None
    case_for: list[DraftClaim] = Field(default_factory=list)
    case_against: list[DraftClaim] = Field(default_factory=list)
    development_focus_areas: list[DraftFocusArea] = Field(default_factory=list)


@dataclass(frozen=True)
class CitationFailure:
    """One deterministic citation-check failure."""

    code: BriefFailureCode
    message: str


@dataclass(frozen=True)
class CitationCheckResult:
    """Result of checking a `BriefDraft` against a `FactSheet`."""

    failures: tuple[CitationFailure, ...]
    cited_facts: tuple[Fact, ...]

    @property
    def ok(self) -> bool:
        return len(self.failures) == 0

    @property
    def codes(self) -> list[BriefFailureCode]:
        return sorted({f.code for f in self.failures})

    @property
    def messages(self) -> list[str]:
        return [f"[{f.code}] {f.message}" for f in self.failures]


TokenKind = Literal[
    "dollars_millions",
    "dollars_thousands",
    "dollars_exact",
    "percent",
    "season",
    "points",
    "decimal",
    "number",
    "unverifiable",
]


@dataclass(frozen=True)
class NumericToken:
    """A numeric claim extracted from Brief prose."""

    raw: str
    kind: TokenKind
    value: Decimal
    decimals: int
    explicit_negative: bool


# Markup patterns: HTML/XML, every Markdown form, URLs and script/data URIs.
_MARKUP_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("HTML/XML tag", re.compile(r"<[a-zA-Z!/]")),
    ("HTML entity", re.compile(r"&(?:[a-zA-Z][a-zA-Z0-9]*|#\d+|#x[0-9a-fA-F]+);")),
    ("Markdown link or image", re.compile(r"\[[^\]]*\]\s?[\[(]")),
    ("Markdown emphasis", re.compile(r"\*\S|~~|(?<!\w)_{1,3}\S(?:[^_]*\S)?_{1,3}(?!\w)")),
    ("Markdown list", re.compile(r"(?m)^\s*(?:[-*+]|\d+[.)])\s+")),
    ("Markdown quote", re.compile(r"(?m)^\s*>")),
    ("Markdown table", re.compile(r"\|")),
    ("URL", re.compile(r"(?i)\bhttps?:|\bwww\.")),
    ("Markdown heading", re.compile(r"(?m)^\s*#{1,6}\s+")),
    ("Markdown code fence or backtick", re.compile(r"`")),
    ("Unsafe URI scheme", re.compile(r"(?i)\b(?:javascript|data|vbscript)\s*:")),
)

# Priority-ordered numeric token matcher.
# Branch 1 skips baseball position codes (1B, 2B, 3B) so they are never treated as numbers,
# unless the words around one make it billions of dollars. Branch 2 catches a scaled number with
# no dollar sign ("3B dollars", "94 million"), which no rounding rule covers.
_TOKEN_RE = re.compile(
    r"""
    (?P<pos>(?<![Ww]orth\ )(?<![Cc]osts\ )\b[123]B\b(?!\s+(?:[Dd]ollars?|USD)\b))
    | (?P<scaled>(?<![\d.,$])(?<!\$[−-])\b\d[\d,]*(?:\.\d+)?\s*(?:[KkMmBb]|[Tt]housand|[Mm]illion|[Bb]illion|[Tt]rillion)\b)
    | (?P<neg_m1>(?<![A-Za-z0-9])[−-]|−)?\$(?P<neg_m2>[−-])?(?P<val_m>\d+(?:,\d{3})*(?:\.\d+)?)\s*(?:[Mm]\b|[Mm]illion\b)
    | (?P<neg_k1>(?<![A-Za-z0-9])[−-]|−)?\$(?P<neg_k2>[−-])?(?P<val_k>\d+(?:,\d{3})*(?:\.\d+)?)\s*(?:[Kk]\b|[Tt]housand\b)
    | (?P<neg_d1>(?<![A-Za-z0-9])[−-]|−)?\$(?P<neg_d2>[−-])?(?P<val_d>\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)
    | (?P<sign_p>(?<![A-Za-z0-9])[+−-]|[+−])?(?P<val_p>\d+(?:\.\d+)?)(?:\s*%|\s+[Pp]ercent\b)
    | (?P<span_start>\b(?:19|20)\d{2})[–-](?P<span_end>\d{2,4})\b
    | (?P<sign_pt>(?<![A-Za-z0-9])[+−-]|[+−])?(?P<val_pt>\d{1,3})\s+(?:points?\b(?!\s+to\b)|pts\b)
    | (?<![\d.])(?P<sign_bd>(?<![A-Za-z0-9])[+−-]|[+−])?(?P<val_bd>\.\d+)
    | (?P<sign_n>(?<![A-Za-z0-9])[+−-]|[+−])?(?P<val_n>\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)
    """,
    re.VERBOSE,
)

_YEAR_IN_TEXT_RE = re.compile(r"\b((?:19|20)\d{2})\b")
_SEASON_SPAN_RE = re.compile(r"\b((?:19|20)\d{2})[–-](\d{2,4})\b")

# Numbers written as words.
_UNITS = ("one two three four five six seven eight nine ten eleven twelve thirteen fourteen "
          "fifteen sixteen seventeen eighteen nineteen").split()
_TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split()
_WORD_VALUES = {
    "zero": 0,
    **{word: value for value, word in enumerate(_UNITS, start=1)},
    **{word: value * 10 for value, word in enumerate(_TENS, start=2)},
}
# Scale words need arithmetic the check doesn't do, so prose has to use digits for them.
_SCALE_WORDS = ("dozen", "hundred", "thousand", "million", "billion", "trillion")
_NUMBER_WORD = "|".join([*_WORD_VALUES, *(f"{word}s?" for word in _SCALE_WORDS)])
_NUMBER_WORDS_RE = re.compile(
    rf"(?i)\b(?:{_NUMBER_WORD})(?:(?:\s+and\s+|\s+|-)(?:{_NUMBER_WORD}))*\b")

_STAT_NOUN = (r"(?:homers?|home\s+runs?|hits?|doubles|triples|walks|strikeouts|steals|runs?|wins?|"
              r"WAR|PAs?|plate\s+appearances|at-bats|games|points|mph|degrees|dollars|percent)")
# "One" is usually a pronoun, so on its own it's a number only when it counts something.
_ONE_COUNTS_RE = re.compile(rf"(?i)(?:\s+|-)(?:more\s+)?(?:{_STAT_NOUN}|seasons?|years?)\b")
# "2026 homers" is a count, not a season, unless a possessive or the sentence's start says
# otherwise ("his 2026 homers", "2026 WAR of 4.1").
_COUNTED_YEAR_RE = re.compile(rf"(?i)\s+{_STAT_NOUN}\b(?!\s+to\b)")
_SEASON_LEAD_IN_RE = re.compile(r"(?i)(?:^|[.!?;:]\s+|\b(?:his|her|their|its|the|a|whose)\s+|['’]s?\s+)$")

# Words that make the number beside them negative, such as "negative surplus of $12.5M".
_NEGATIVE_BEFORE_RE = re.compile(
    r"""(?ix)
    \b(?:
        (?:negative|minus)
        (?:\s+(?:surplus|value|payroll|room|projected|fielding|baserunning|batting|runs|WAR))*
      | overpa(?:y|ys|id|ying|yment)
      | deficit | shortfall | loss
      | (?:lose|loses|losing|lost)(?:\s+(?:the\s+)?(?:club|team))?
    )
    (?:\s+(?:of|at|by|is))?(?:\s+(?:about|around|roughly|nearly|approximately))?\s+$
    """)
_NEGATIVE_AFTER_RE = re.compile(
    r"(?i)^\s+(?:(?:overpay(?:ment)?|deficit|shortfall|loss)\b|(?:of|in)\s+negative\b|in\s+the\s+red\b)")

_TWO_WORD_NICKNAMES = ("Blue Jays", "Red Sox", "White Sox")


def find_markup(text: str) -> list[str]:
    """Returns labels of disallowed HTML/XML, Markdown, URL, or unsafe URI markup found in `text`."""
    return [label for label, pattern in _MARKUP_PATTERNS if pattern.search(text)]


def match_other_club_names(text: str, other_club_names: Sequence[str]) -> list[str]:
    """Returns any name from `other_club_names` that appears in `text`."""
    return [name for name in other_club_names if name.strip() and _club_name_pattern(name).search(text)]


def names_of_other_clubs(club: ClubProfile, clubs: Sequence[ClubProfile]) -> list[str]:
    """Every name a Brief for `club` can't use: each other club's full name, nickname, city and
    abbreviation, leaving out any `club` shares, such as New York."""
    own = set(_club_names(club))
    return [name for other in clubs if other.abbreviation != club.abbreviation
            for name in _club_names(other) if name not in own]


def nickname_of(club_name: str) -> str:
    return next((n for n in _TWO_WORD_NICKNAMES if club_name.endswith(f" {n}")),
                club_name.rsplit(" ", 1)[-1])


def city_of(club_name: str) -> str:
    return club_name.removesuffix(nickname_of(club_name)).strip()


def _club_names(club: ClubProfile) -> list[str]:
    nickname = nickname_of(club.name)
    names = [club.name, nickname, city_of(club.name), club.abbreviation]
    return [name for name in dict.fromkeys(names) if name]


def _club_name_pattern(name: str) -> re.Pattern[str]:
    # Any case and spacing, except that an abbreviation has to be in capitals.
    flags = re.NOFLAG if name.isupper() and len(name) <= 3 else re.IGNORECASE
    return re.compile(r"\b" + r"\s+".join(map(re.escape, name.split())) + r"\b", flags)


def extract_numeric_tokens(text: str) -> list[NumericToken]:
    """Extracts every numeric token in `text` that must match a cited fact."""
    tokens: list[NumericToken] = []
    for match in _TOKEN_RE.finditer(text):
        found = len(tokens)
        if match.group("pos") is not None:
            continue
        if match.group("scaled") is not None:
            tokens.append(_unverifiable(match.group(0)))
        elif match.group("val_m") is not None:
            neg = bool(match.group("neg_m1") or match.group("neg_m2"))
            val, dec = _parse_decimal(match.group("val_m"), negative=neg)
            tokens.append(NumericToken(match.group(0), "dollars_millions", val, dec, neg))
        elif match.group("val_k") is not None:
            neg = bool(match.group("neg_k1") or match.group("neg_k2"))
            val, dec = _parse_decimal(match.group("val_k"), negative=neg)
            tokens.append(NumericToken(match.group(0), "dollars_thousands", val, dec, neg))
        elif match.group("val_d") is not None:
            neg = bool(match.group("neg_d1") or match.group("neg_d2"))
            val, dec = _parse_decimal(match.group("val_d"), negative=neg)
            tokens.append(NumericToken(match.group(0), "dollars_exact", val, dec, neg))
        elif match.group("val_p") is not None:
            neg = match.group("sign_p") in ("-", "−")
            val, dec = _parse_decimal(match.group("val_p"), negative=neg)
            tokens.append(NumericToken(match.group(0), "percent", val, dec, neg))
        elif match.group("span_start") is not None:
            start_s = match.group("span_start")
            end_s = match.group("span_end")
            start_yr = int(start_s)
            end_yr = _expand_span_end(start_yr, end_s)
            tokens.append(NumericToken(start_s, "season", Decimal(start_yr), 0, False))
            tokens.append(NumericToken(end_s, "season", Decimal(end_yr), 0, False))
        elif match.group("val_pt") is not None:
            neg = match.group("sign_pt") in ("-", "−")
            val, dec = _parse_decimal(match.group("val_pt"), negative=neg)
            tokens.append(NumericToken(match.group(0), "points", val, dec, neg))
        elif match.group("val_bd") is not None:
            neg = match.group("sign_bd") in ("-", "−")
            val, dec = _parse_decimal("0" + match.group("val_bd"), negative=neg)
            tokens.append(NumericToken(match.group(0), "decimal", val, dec, neg))
        elif match.group("val_n") is not None:
            neg = match.group("sign_n") in ("-", "−")
            val, dec = _parse_decimal(match.group("val_n"), negative=neg)
            if _YEAR_IN_TEXT_RE.fullmatch(match.group(0)) and _is_counted_year(text, match):
                tokens.append(_unverifiable(match.group(0)))
            else:
                tokens.append(NumericToken(match.group(0), "number", val, dec, neg))
        if _is_negative_in_words(text, match.start(), match.end()):
            tokens[found:] = [_as_negative(token) for token in tokens[found:]]
    # A scale word already read with its digits ("$12.36 million") isn't read again.
    tokens.extend(_number_word_tokens(_TOKEN_RE.sub(lambda m: "#" * len(m.group(0)), text)))
    # Superscripts, fractions and other numerals that aren't digits.
    tokens.extend(_unverifiable(char) for char in text if char.isnumeric() and not char.isdecimal())
    return tokens


def _unverifiable(raw: str) -> NumericToken:
    """A number in a form no rounding rule covers, so it never matches a fact."""
    return NumericToken(raw, "unverifiable", Decimal(0), 0, False)


def _is_counted_year(text: str, match: re.Match[str]) -> bool:
    return (_COUNTED_YEAR_RE.match(text, match.end()) is not None
            and _SEASON_LEAD_IN_RE.search(text[:match.start()]) is None)


def _is_negative_in_words(text: str, start: int, end: int) -> bool:
    return (_NEGATIVE_BEFORE_RE.search(text[:start]) is not None
            or _NEGATIVE_AFTER_RE.search(text[end:]) is not None)


def _as_negative(token: NumericToken) -> NumericToken:
    if token.kind in ("season", "unverifiable") or _YEAR_IN_TEXT_RE.fullmatch(token.raw):
        return token
    return replace(token, value=-abs(token.value), explicit_negative=True)


def _number_word_tokens(text: str) -> list[NumericToken]:
    tokens: list[NumericToken] = []
    for match in _NUMBER_WORDS_RE.finditer(text):
        raw = match.group(0)
        words = re.split(r"[\s-]+", raw.lower())
        if words == ["one"] and _ONE_COUNTS_RE.match(text, match.end()) is None:
            continue
        values = [_WORD_VALUES.get(word) for word in words]
        if len(values) == 1 and values[0] is not None:
            value = values[0]
        elif (len(values) == 2 and words[0] in _TENS and words[1] in _UNITS[:9]):
            value = values[0] + values[1]
        else:
            tokens.append(_unverifiable(raw))
            continue
        token = NumericToken(raw, "number", Decimal(value), 0, False)
        if _is_negative_in_words(text, match.start(), match.end()):
            token = _as_negative(token)
        tokens.append(token)
    return tokens


def _parse_decimal(raw_number: str, *, negative: bool) -> tuple[Decimal, int]:
    cleaned = raw_number.replace(",", "")
    decimals = len(cleaned.split(".", 1)[1]) if "." in cleaned else 0
    val = Decimal(cleaned)
    if negative:
        val = -val
    return val, decimals


def _expand_span_end(start_year: int, end_str: str) -> int:
    if len(end_str) == 4:
        return int(end_str)
    century = (start_year // 100) * 100
    candidate = century + int(end_str)
    if candidate < start_year:
        candidate += 100
    return candidate


def _matches_rounded(token_val: Decimal, fact_val: Decimal, decimals: int) -> bool:
    """Checks sign consistency and equality under ROUND_HALF_UP or ROUND_HALF_EVEN."""
    if fact_val < 0 and token_val > 0:
        return False
    if fact_val > 0 and token_val < 0:
        return False
    quant = Decimal("1") if decimals == 0 else Decimal(f"1e-{decimals}")
    half_up = fact_val.quantize(quant, rounding=ROUND_HALF_UP)
    half_even = fact_val.quantize(quant, rounding=ROUND_HALF_EVEN)
    return token_val == half_up or token_val == half_even


def _authorized_scope_years(fact: Fact) -> set[int]:
    """4-digit season years inherent to a fact's deterministic ID, label or season span."""
    years: set[int] = set()
    for part in fact.id.split(":"):
        if len(part) == 4 and part.isdigit() and part.startswith(("19", "20")):
            years.add(int(part))
        elif part.startswith("cost_") and len(part) == 9 and part[5:].isdigit():
            years.add(int(part[5:]))
    for match in _YEAR_IN_TEXT_RE.finditer(fact.label):
        years.add(int(match.group(1)))
    if fact.unit == "text" and isinstance(fact.value, str):
        for match in _SEASON_SPAN_RE.finditer(fact.value):
            start = int(match.group(1))
            years.add(start)
            years.add(_expand_span_end(start, match.group(2)))
    return years


def token_matches_fact(token: NumericToken, fact: Fact) -> bool:
    """Returns True iff `token` matches `fact` under the explicit unit rounding rules."""
    if token.kind == "unverifiable":
        return False

    # Any 4-digit season token matching the cited fact's deterministic scope year is grounded.
    if token.kind in ("number", "season") and token.decimals == 0 and not token.explicit_negative:
        try:
            as_int = int(token.value)
        except (ValueError, OverflowError):
            as_int = -1
        if as_int in _authorized_scope_years(fact):
            return True

    if fact.unit in ("boolean", "text"):
        return False

    if isinstance(fact.value, bool) or not isinstance(fact.value, int | float):
        return False

    try:
        fact_val = Decimal(str(fact.value))
    except InvalidOperation:
        return False

    # Strict sign check on negative facts: prevents flipping a negative figure positive.
    if fact_val < 0 and not token.explicit_negative and token.value != 0:
        return False

    unit = fact.unit
    if unit == "dollars":
        if token.kind == "dollars_millions":
            if abs(fact_val) < Decimal("1000000") or token.decimals > 2:
                return False
            return _matches_rounded(token.value, fact_val / Decimal("1000000"), token.decimals)
        if token.kind == "dollars_thousands":
            if abs(fact_val) < Decimal("1000") or token.decimals > 1:
                return False
            return _matches_rounded(token.value, fact_val / Decimal("1000"), token.decimals)
        if token.kind == "dollars_exact":
            if token.decimals != 0:
                return False
            return _matches_rounded(token.value, fact_val, 0)
        return False

    if unit == "percent":
        if token.kind != "percent" or token.decimals > 1:
            return False
        return _matches_rounded(token.value, fact_val, token.decimals)

    if unit == "rate":
        if token.kind == "points":
            return _matches_rounded(token.value, fact_val * Decimal("1000"), 0)
        if token.kind in ("decimal", "number") and token.decimals in (2, 3):
            return _matches_rounded(token.value, fact_val, token.decimals)
        return False

    if unit in ("war", "runs"):
        if token.kind != "number" or token.decimals > 2:
            return False
        if token.decimals == 0:
            # Whole-number WAR/runs only matches when the underlying value is an exact integer.
            return fact_val == fact_val.to_integral_value() and token.value == fact_val
        return _matches_rounded(token.value, fact_val, token.decimals)

    if unit in ("mph", "degrees"):
        if token.kind != "number" or token.decimals > 1:
            return False
        return _matches_rounded(token.value, fact_val, token.decimals)

    if unit in ("count", "season", "years"):
        if token.kind not in ("number", "season") or token.decimals != 0:
            return False
        return token.value == fact_val

    return False


def check_citations(
    draft: BriefDraft | None,
    fact_sheet: FactSheet,
    *,
    other_club_names: Sequence[str],
) -> CitationCheckResult:
    """Runs the full deterministic fail-closed citation check on `draft`."""
    if draft is None:
        return CitationCheckResult(
            failures=(CitationFailure("malformed_response", "Model returned no structured Brief draft."),),
            cited_facts=(),
        )

    failures: list[CitationFailure] = []
    fact_map = fact_sheet.fact_map()
    cited_ids: set[str] = set()
    prose_segments: list[tuple[str, str]] = []

    # 1. Section structure checks.
    if draft.summary is None or not draft.summary.text.strip():
        failures.append(CitationFailure("missing_section", "Missing or blank summary section."))
    else:
        prose_segments.append(("summary", draft.summary.text))
        if len(draft.summary.text) > CLAIM_MAX_CHARS:
            failures.append(CitationFailure(
                "overlong_brief",
                f"summary is {len(draft.summary.text)} chars (max {CLAIM_MAX_CHARS}).",
            ))

    for section_name, items in (
        ("case_for", draft.case_for),
        ("case_against", draft.case_against),
    ):
        if not (MIN_SECTION_ITEMS <= len(items) <= MAX_SECTION_ITEMS):
            failures.append(CitationFailure(
                "missing_section",
                f"{section_name} has {len(items)} claims (expected {MIN_SECTION_ITEMS}–{MAX_SECTION_ITEMS}).",
            ))
        for idx, claim in enumerate(items):
            if not claim.text.strip():
                failures.append(CitationFailure(
                    "missing_section",
                    f"{section_name}[{idx}] is blank.",
                ))
            else:
                prose_segments.append((f"{section_name}[{idx}]", claim.text))
                if len(claim.text) > CLAIM_MAX_CHARS:
                    failures.append(CitationFailure(
                        "overlong_brief",
                        f"{section_name}[{idx}] is {len(claim.text)} chars (max {CLAIM_MAX_CHARS}).",
                    ))

    if not (MIN_SECTION_ITEMS <= len(draft.development_focus_areas) <= MAX_SECTION_ITEMS):
        failures.append(CitationFailure(
            "missing_section",
            f"development_focus_areas has {len(draft.development_focus_areas)} items "
            f"(expected {MIN_SECTION_ITEMS}–{MAX_SECTION_ITEMS}).",
        ))
    for idx, focus in enumerate(draft.development_focus_areas):
        if not focus.area.strip() or not focus.text.strip():
            failures.append(CitationFailure(
                "missing_section",
                f"development_focus_areas[{idx}] has a blank area or text.",
            ))
        if focus.area.strip():
            prose_segments.append((f"development_focus_areas[{idx}].area", focus.area))
            if len(focus.area) > FOCUS_AREA_TITLE_MAX_CHARS:
                failures.append(CitationFailure(
                    "overlong_brief",
                    f"development_focus_areas[{idx}].area is {len(focus.area)} chars "
                    f"(max {FOCUS_AREA_TITLE_MAX_CHARS}).",
                ))
        if focus.text.strip():
            prose_segments.append((f"development_focus_areas[{idx}].text", focus.text))
            if len(focus.text) > CLAIM_MAX_CHARS:
                failures.append(CitationFailure(
                    "overlong_brief",
                    f"development_focus_areas[{idx}].text is {len(focus.text)} chars "
                    f"(max {CLAIM_MAX_CHARS}).",
                ))

    # 2. Total one-page length ceiling.
    total_chars = sum(len(text) for _, text in prose_segments)
    if total_chars > MAX_BRIEF_PROSE_CHARS:
        failures.append(CitationFailure(
            "overlong_brief",
            f"Total Brief prose is {total_chars} chars (max {MAX_BRIEF_PROSE_CHARS} for one page).",
        ))

    # 3. Markup check and other-club-name check across every string in the Brief.
    for location, text in prose_segments:
        if markup := find_markup(text):
            failures.append(CitationFailure(
                "markup_detected",
                f"{location} contains disallowed markup ({markup[0]}).",
            ))
        for club_name in match_other_club_names(text, other_club_names):
            failures.append(CitationFailure(
                "other_club_name",
                f"{location} names another club ({club_name}).",
            ))

    # 4. Citation ID and numeric grounding check per claim / development focus area.
    claim_entries: list[tuple[str, str, list[str]]] = []
    if draft.summary is not None:
        claim_entries.append(("summary", draft.summary.text, draft.summary.fact_ids))
    for idx, claim in enumerate(draft.case_for):
        claim_entries.append((f"case_for[{idx}]", claim.text, claim.fact_ids))
    for idx, claim in enumerate(draft.case_against):
        claim_entries.append((f"case_against[{idx}]", claim.text, claim.fact_ids))
    for idx, focus in enumerate(draft.development_focus_areas):
        combined = f"{focus.area} {focus.text}".strip()
        claim_entries.append((f"development_focus_areas[{idx}]", combined, focus.fact_ids))

    for location, text, fact_ids in claim_entries:
        if not fact_ids:
            failures.append(CitationFailure(
                "missing_citations",
                f"{location} cites no fact IDs.",
            ))
            continue
        resolved_facts: list[Fact] = []
        for fact_id in fact_ids:
            fact = fact_map.get(fact_id)
            if fact is None:
                failures.append(CitationFailure(
                    "unknown_fact_id",
                    f"{location} cites unknown fact ID {fact_id!r}.",
                ))
            else:
                resolved_facts.append(fact)
                cited_ids.add(fact_id)
        for token in extract_numeric_tokens(text):
            if not any(token_matches_fact(token, fact) for fact in resolved_facts):
                failures.append(CitationFailure(
                    "ungrounded_number",
                    f"{location} uses number {token.raw!r} that matches none of its cited facts "
                    f"({', '.join(fact_ids)}).",
                ))

    # 5. Distinct cited facts ceiling (keeps printed Facts & sources index compact on 1 page).
    if len(cited_ids) > MAX_CITED_FACTS:
        failures.append(CitationFailure(
            "overlong_brief",
            f"Brief cites {len(cited_ids)} distinct facts (max {MAX_CITED_FACTS} for one page).",
        ))

    cited_facts = tuple(fact_map[fid] for fid in sorted(cited_ids))
    return CitationCheckResult(failures=tuple(failures), cited_facts=cited_facts)


def checked_sections(
    draft: BriefDraft,
) -> tuple[Claim, list[Claim], list[Claim], list[DevelopmentFocusArea]]:
    """Converts a draft that passed `check_citations` into strict `PublishedBrief` sections."""
    assert draft.summary is not None
    summary = Claim(text=draft.summary.text.strip(), fact_ids=_dedup_order(draft.summary.fact_ids))
    case_for = [
        Claim(text=c.text.strip(), fact_ids=_dedup_order(c.fact_ids)) for c in draft.case_for
    ]
    case_against = [
        Claim(text=c.text.strip(), fact_ids=_dedup_order(c.fact_ids)) for c in draft.case_against
    ]
    focus_areas = [
        DevelopmentFocusArea(
            area=f.area.strip(),
            text=f.text.strip(),
            fact_ids=_dedup_order(f.fact_ids),
        )
        for f in draft.development_focus_areas
    ]
    return summary, case_for, case_against, focus_areas


def _dedup_order(items: Sequence[str]) -> list[str]:
    seen: set[str] = set()
    ordered: list[str] = []
    for item in items:
        if item not in seen:
            seen.add(item)
            ordered.append(item)
    return ordered
