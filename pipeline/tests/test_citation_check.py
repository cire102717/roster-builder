"""Seam 1: deterministic citation check (`citation_check.py`) and retry/block flow
(`brief_client.py`) with `RecordedModelClient`."""

from datetime import UTC, datetime
import pytest

from roster_pipeline.brief_client import ModelResponse, RecordedModelClient, produce_brief
from roster_pipeline.brief_models import (
    BlockedBrief,
    CLAIM_MAX_CHARS,
    Fact,
    PublishedBrief,
)
from roster_pipeline.citation_check import (
    BriefDraft,
    DraftClaim,
    DraftFocusArea,
    extract_numeric_tokens,
    names_of_other_clubs,
    token_matches_fact,
    check_citations,
)
from roster_pipeline.facts import FactSheet
from roster_pipeline.models import ClubProfile


def _sample_fact_sheet() -> FactSheet:
    facts = (
        Fact(
            id="606466:age:2027",
            label="Projected 2027 age",
            value=33,
            unit="count",
            display="33",
            source="Snapshot (Chadwick register)",
        ),
        Fact(
            id="606466:projected_war:2027",
            label="2027 Projected WAR (approx.)",
            value=4.1,
            unit="war",
            display="4.1 WAR",
            source="Snapshot (Marcel projection)",
        ),
        Fact(
            id="606466:projected_batting_runs:2027",
            label="2027 projected batting runs",
            value=18.4,
            unit="runs",
            display="+18.4 runs",
            source="Snapshot (Marcel projection)",
        ),
        Fact(
            id="606466:projected_fielding_runs:2027",
            label="2027 projected fielding runs",
            value=-4.1,
            unit="runs",
            display="−4.1 runs",
            source="Snapshot (Marcel projection)",
        ),
        Fact(
            id="606466:projected_pa:2027",
            label="2027 projected PA",
            value=540,
            unit="count",
            display="540",
            source="Snapshot (Marcel projection)",
        ),
        Fact(
            id="606466:reliability:projection",
            label="Marcel projection reliability",
            value=0.86,
            unit="rate",
            display="0.86",
            source="Snapshot (Marcel projection)",
        ),
        Fact(
            id="606466:savant_woba:2026",
            label="2026 Savant wOBA",
            value=0.345,
            unit="rate",
            display=".345",
            source="Snapshot (Baseball Savant Statcast, 2026)",
        ),
        Fact(
            id="606466:savant_xwoba:2026",
            label="2026 Savant xwOBA",
            value=0.381,
            unit="rate",
            display=".381",
            source="Snapshot (Baseball Savant Statcast, 2026)",
        ),
        Fact(
            id="606466:xwoba_lead:2026",
            label="2026 xwOBA minus Savant wOBA",
            value=0.036,
            unit="rate",
            display="+.036",
            source="Snapshot (Baseball Savant Statcast, 2026)",
        ),
        Fact(
            id="606466:hard_hit_pct:2026",
            label="2026 hard-hit rate",
            value=48.2,
            unit="percent",
            display="48.2%",
            source="Snapshot (Baseball Savant Statcast, 2026)",
        ),
        Fact(
            id="606466:gb_pct:2026",
            label="2026 ground-ball rate",
            value=49.6,
            unit="percent",
            display="49.6%",
            source="Snapshot (Baseball Savant Statcast, 2026)",
        ),
        Fact(
            id="606466:chase_pct:2026",
            label="2026 chase rate",
            value=31.4,
            unit="percent",
            display="31.4%",
            source="Snapshot (Baseball Savant Statcast, 2026)",
        ),
        Fact(
            id="606466:exit_velocity:2026",
            label="2026 average exit velocity",
            value=92.4,
            unit="mph",
            display="92.4 mph",
            source="Snapshot (Baseball Savant Statcast, 2026)",
        ),
        Fact(
            id="606466:launch_angle:2026",
            label="2026 average launch angle",
            value=12.5,
            unit="degrees",
            display="12.5°",
            source="Snapshot (Baseball Savant Statcast, 2026)",
        ),
        Fact(
            id="606466:horizon_seasons:valuation",
            label="Played seasons in valuation horizon",
            value=3,
            unit="years",
            display="3 years",
            source="Default-assumptions valuation",
        ),
        Fact(
            id="606466:salary:2027",
            label="2027 salary (sourced)",
            value=15_000_000,
            unit="dollars",
            display="$15.0M",
            source="Contract row (MLB.com)",
        ),
        Fact(
            id="606466:surplus_value:valuation",
            label="Surplus value at default assumptions",
            value=64_210_000,
            unit="dollars",
            display="$64.21M",
            source="Default-assumptions valuation",
        ),
        Fact(
            id="606466:negative_surplus:valuation",
            label="Negative surplus example",
            value=-30_670_000,
            unit="dollars",
            display="−$30.67M",
            source="Default-assumptions valuation",
        ),
        Fact(
            id="606466:minimum_example:2027",
            label="Minimum salary example",
            value=780_000,
            unit="dollars",
            display="$780,000",
            source="Default-assumptions valuation",
        ),
        Fact(
            id="EXM:606466:payroll_room",
            label="Example Club default 2027 payroll room",
            value=12_362_500,
            unit="dollars",
            display="$12.36M",
            source="Club profile (The Banner)",
        ),
        Fact(
            id="EXM:606466:payroll_fit",
            label="Fits Example Club default 2027 payroll room",
            value=False,
            unit="boolean",
            display="Does not fit payroll room",
            source="Default-assumptions valuation",
        ),
        Fact(
            id="EXM:606466:competitive_window",
            label="Example Club competitive window",
            value="2027–30",
            unit="text",
            display="2027–30",
            source="Club profile (MLB.com)",
        ),
        Fact(
            id="EXM:606466:fills_positional_need",
            label="Fills a Example Club positional need (2B)",
            value=True,
            unit="boolean",
            display="Fills 2B need",
            source="Club pool (ADR-0009)",
        ),
        Fact(
            id="EXM:606466:war_upgrade",
            label="2027 Projected WAR (approx.) upgrade over Example Club best at 2B",
            value=2.0,
            unit="war",
            display="+2.0 WAR",
            source="Club pool (ADR-0009)",
        ),
    )
    return FactSheet(
        club_abbreviation="EXM",
        club_name="Example Club",
        mlbam_id=606466,
        player_name="Sample Target",
        position="2B",
        snapshot_built_at=datetime(2026, 12, 24, tzinfo=UTC),
        facts=tuple(sorted(facts, key=lambda f: f.id)),
        context_notes={},
    )


def _valid_draft() -> BriefDraft:
    return BriefDraft(
        summary=DraftClaim(
            text="Sample Target upgrades 2B by 2.0 WAR in 2027 with $64.21M in surplus value across the 2027–30 window.",
            fact_ids=[
                "EXM:606466:fills_positional_need",
                "EXM:606466:war_upgrade",
                "606466:surplus_value:valuation",
                "EXM:606466:competitive_window",
            ],
        ),
        case_for=[
            DraftClaim(
                text="Marcel projects 4.1 WAR in 540 PA for 2027 at 0.86 reliability.",
                fact_ids=[
                    "606466:projected_war:2027",
                    "606466:projected_pa:2027",
                    "606466:reliability:projection",
                ],
            ),
            DraftClaim(
                text="In 2026 his .381 xwOBA ran 36 points ahead of his .345 wOBA on a 48.2% hard-hit rate.",
                fact_ids=[
                    "606466:savant_xwoba:2026",
                    "606466:xwoba_lead:2026",
                    "606466:savant_woba:2026",
                    "606466:hard_hit_pct:2026",
                ],
            ),
        ],
        case_against=[
            DraftClaim(
                text="His $15.0M salary in 2027 exceeds Example Club's $12.36M default payroll room.",
                fact_ids=[
                    "606466:salary:2027",
                    "EXM:606466:payroll_room",
                    "EXM:606466:payroll_fit",
                ],
            ),
            DraftClaim(
                text="Entering age-33 with −4.1 projected fielding runs introduces defensive risk at 2B.",
                fact_ids=[
                    "606466:age:2027",
                    "606466:projected_fielding_runs:2027",
                ],
            ),
        ],
        development_focus_areas=[
            DraftFocusArea(
                area="Lift hard contact off the ground",
                text="At 92.4 mph exit velocity and a 49.6% ground-ball rate in 2026, raising his 12.5° launch angle unlocks extra-base damage.",
                fact_ids=[
                    "606466:exit_velocity:2026",
                    "606466:gb_pct:2026",
                    "606466:launch_angle:2026",
                ],
            ),
            DraftFocusArea(
                area="Trim out-of-zone chases",
                text="Cutting a 31.4% chase rate in 2026 would preserve his +18.4 projected batting runs as he ages.",
                fact_ids=[
                    "606466:chase_pct:2026",
                    "606466:projected_batting_runs:2027",
                ],
            ),
        ],
    )


def test_valid_brief_passes_citation_check():
    sheet = _sample_fact_sheet()
    result = check_citations(_valid_draft(), sheet, other_club_names=["Rival Club"])

    assert result.ok, result.messages
    assert result.failures == ()
    assert [f.id for f in result.cited_facts] == sorted(f.id for f in result.cited_facts)
    assert len(result.cited_facts) == 21


def test_made_up_number_and_uncited_fact_number_are_rejected():
    sheet = _sample_fact_sheet()
    draft = _valid_draft()
    # 5.5 WAR is invented; 540 PA is real in the sheet, but NOT cited in case_for[1]!
    draft.case_for[0].text = "Marcel projects 5.5 WAR in 540 PA for 2027 at 0.86 reliability."

    result = check_citations(draft, sheet, other_club_names=["Rival Club"])
    assert not result.ok
    assert "ungrounded_number" in result.codes
    assert any("5.5" in msg for msg in result.messages)

    # Number exists in the fact sheet (age=33) but is NOT cited by this claim.
    draft2 = _valid_draft()
    draft2.case_for[0].text = "At age 33, Marcel projects 4.1 WAR in 540 PA for 2027 at 0.86 reliability."
    result2 = check_citations(draft2, sheet, other_club_names=["Rival Club"])
    assert not result2.ok
    assert "ungrounded_number" in result2.codes
    assert any("33" in msg for msg in result2.messages)


def test_unknown_fact_id_and_missing_citations_are_rejected():
    sheet = _sample_fact_sheet()
    draft = _valid_draft()
    draft.case_for[0].fact_ids.append("606466:nonexistent_metric:2027")
    result = check_citations(draft, sheet, other_club_names=["Rival Club"])
    assert not result.ok
    assert "unknown_fact_id" in result.codes

    draft2 = _valid_draft()
    draft2.case_against[0].fact_ids = []
    result2 = check_citations(draft2, sheet, other_club_names=["Rival Club"])
    assert not result2.ok
    assert "missing_citations" in result2.codes


@pytest.mark.parametrize(
    ("fact_id", "accepted_texts", "rejected_texts"),
    [
        # Dollars: exact, millions (2dp, 1dp, 0dp), thousands, negative sign matching
        (
            "EXM:606466:payroll_room",
            ["$12,362,500", "$12.36M", "$12.4M", "$12M", "$12.36 million", "2027"],
            ["$12.37M", "$12.5M", "$13M", "12.36", "-$12.36M", "$12,362,501"],
        ),
        (
            "606466:minimum_example:2027",
            ["$780,000", "$780K", "$780.0K", "$780 thousand"],
            ["$0.78M", "$781K", "$779,999"],
        ),
        (
            "606466:negative_surplus:valuation",
            ["−$30.67M", "-$30.67M", "−$30.7M", "-$31M", "-$30,670,000"],
            ["$30.67M", "$30.7M", "-$30.68M"],
        ),
        # Rates: 3dp, 2dp, points
        (
            "606466:xwoba_lead:2026",
            [".036", "0.036", "+.036", "+0.036", "36 points", "36 pts", "2026"],
            [".037", "36", "35 points", "-.036", "2025"],
        ),
        (
            "606466:reliability:projection",
            ["0.86", ".86"],
            ["0.85", "86%", "86"],
        ),
        # Percents: 1dp and whole percent (also ensures "in 2026 points to" parses 2026 as a year, not points)
        (
            "606466:hard_hit_pct:2026",
            ["48.2%", "48%", "48.2 percent", "in 2026 points to real power"],
            ["48.3%", "49%", "48.2"],
        ),
        # WAR & runs: exact 1dp, exact integer only when whole, sign match
        (
            "606466:projected_war:2027",
            ["4.1", "4.10", "2027"],
            ["4", "4.2", "-4.1"],
        ),
        (
            "EXM:606466:war_upgrade",
            ["2.0", "+2.0", "2"],
            ["2.1", "3", "-2.0"],
        ),
        (
            "606466:projected_fielding_runs:2027",
            ["−4.1", "-4.1"],
            ["4.1", "-4", "-4.2"],
        ),
        # Speed (mph) & angle (degrees): 1dp and whole
        (
            "606466:exit_velocity:2026",
            ["92.4", "92"],
            ["92.5", "93"],
        ),
        (
            "606466:launch_angle:2026",
            ["12.5", "12", "13"],  # half-even (12) and half-up (13) both valid at .5
            ["12.6", "14"],
        ),
        # Counts & years: exact integer only
        (
            "606466:projected_pa:2027",
            ["540", "2027"],
            ["541", "540.0", "539"],
        ),
        (
            "606466:horizon_seasons:valuation",
            ["3"],
            ["3.0", "4", "2"],
        ),
        # Season span in text fact
        (
            "EXM:606466:competitive_window",
            ["2027–30", "2027-2030", "2027", "2030"],
            ["2028", "2031"],
        ),
        # Boolean fact authorizes no numbers
        (
            "EXM:606466:fills_positional_need",
            ["fills a clear need at 1B, 2B and 3B"],
            ["1", "2", "2027"],
        ),
    ],
)
def test_each_rounding_rule(fact_id, accepted_texts, rejected_texts):
    fact = _sample_fact_sheet().fact_map()[fact_id]
    for text in accepted_texts:
        tokens = extract_numeric_tokens(text)
        for token in tokens:
            assert token_matches_fact(token, fact), f"Expected {token.raw!r} to match {fact_id}"
    for text in rejected_texts:
        tokens = extract_numeric_tokens(text)
        assert tokens, f"Expected numeric token in {text!r}"
        assert not all(
            token_matches_fact(token, fact) for token in tokens
        ), f"Expected {text!r} to be rejected for {fact_id}"


@pytest.mark.parametrize(
    "bad_text",
    [
        "Strong fit with <b>4.1</b> WAR in 2027.",
        "Strong fit <script>alert(1)</script> at 4.1 WAR.",
        "Strong fit &lt;4.1&gt; WAR in 2027.",
        "See [MLB.com](https://mlb.com) for 4.1 WAR.",
        "# Headline: 4.1 WAR in 2027.",
        "Projected `4.1` WAR in 2027.",
        "Check javascript:alert(1) for 4.1 WAR.",
    ],
)
def test_markup_is_rejected(bad_text):
    sheet = _sample_fact_sheet()
    draft = _valid_draft()
    draft.case_for[0] = DraftClaim(text=bad_text, fact_ids=["606466:projected_war:2027"])

    result = check_citations(draft, sheet, other_club_names=["Rival Club"])
    assert not result.ok
    assert "markup_detected" in result.codes


def test_another_clubs_name_is_rejected_case_insensitively():
    sheet = _sample_fact_sheet()
    draft = _valid_draft()
    draft.case_for[0].text = "Better fit here than for the rival club with 4.1 WAR in 540 PA at 0.86 reliability."

    result = check_citations(draft, sheet, other_club_names=["Rival Club"])
    assert not result.ok
    assert "other_club_name" in result.codes


def test_missing_or_oversized_sections_are_rejected():
    sheet = _sample_fact_sheet()

    no_summary = _valid_draft()
    no_summary.summary = None
    assert "missing_section" in check_citations(no_summary, sheet, other_club_names=[]).codes

    one_case_for = _valid_draft()
    one_case_for.case_for = one_case_for.case_for[:1]
    assert "missing_section" in check_citations(one_case_for, sheet, other_club_names=[]).codes

    four_focus = _valid_draft()
    four_focus.development_focus_areas.extend(four_focus.development_focus_areas)
    assert "missing_section" in check_citations(four_focus, sheet, other_club_names=[]).codes

    blank_area = _valid_draft()
    blank_area.development_focus_areas[0].area = "   "
    assert "missing_section" in check_citations(blank_area, sheet, other_club_names=[]).codes


def test_overlong_claim_title_and_total_prose_are_rejected():
    sheet = _sample_fact_sheet()

    # Single claim over CLAIM_MAX_CHARS
    long_claim = _valid_draft()
    long_claim.summary.text = (
        "Sample Target upgrades 2B by 2.0 WAR in 2027 with $64.21M in surplus value across 2027–30 "
        + ("very compelling " * 12)
    )
    assert len(long_claim.summary.text) > CLAIM_MAX_CHARS
    assert "overlong_brief" in check_citations(long_claim, sheet, other_club_names=[]).codes

    # Focus area title over 60 chars
    long_title = _valid_draft()
    long_title.development_focus_areas[0].area = "A" * 61
    assert "overlong_brief" in check_citations(long_title, sheet, other_club_names=[]).codes

    # Every individual claim within limit (<= 200 chars), but 3+3+3+1 claims exceed 1800 total chars
    padded = "x" * 195
    over_total = BriefDraft(
        summary=DraftClaim(text=padded, fact_ids=["EXM:606466:fills_positional_need"]),
        case_for=[
            DraftClaim(text=padded, fact_ids=["EXM:606466:fills_positional_need"]) for _ in range(3)
        ],
        case_against=[
            DraftClaim(text=padded, fact_ids=["EXM:606466:payroll_fit"]) for _ in range(3)
        ],
        development_focus_areas=[
            DraftFocusArea(
                area="y" * 55,
                text=padded,
                fact_ids=["EXM:606466:fills_positional_need"],
            )
            for _ in range(3)
        ],
    )
    assert "overlong_brief" in check_citations(over_total, sheet, other_club_names=[]).codes

    # Too many distinct cited facts (> MAX_CITED_FACTS)
    many_facts = tuple(
        Fact(
            id=f"606466:extra_{i}:2027",
            label=f"Extra fact {i}",
            value=i,
            unit="count",
            display=str(i),
            source="Snapshot",
        )
        for i in range(1, 26)
    )
    big_sheet = FactSheet(
        club_abbreviation=sheet.club_abbreviation,
        club_name=sheet.club_name,
        mlbam_id=sheet.mlbam_id,
        player_name=sheet.player_name,
        position=sheet.position,
        snapshot_built_at=sheet.snapshot_built_at,
        facts=tuple(sorted((*sheet.facts, *many_facts), key=lambda f: f.id)),
        context_notes={},
    )
    too_many_citations = _valid_draft()
    too_many_citations.summary.fact_ids.extend(f"606466:extra_{i}:2027" for i in range(1, 6))
    assert "overlong_brief" in check_citations(too_many_citations, big_sheet, other_club_names=[]).codes


def test_produce_brief_passes_on_first_try_with_recorded_client():
    sheet = _sample_fact_sheet()
    client = RecordedModelClient({
        606466: [
            ModelResponse(
                draft=_valid_draft(),
                model_id="recorded-model-v1",
                input_tokens=1200,
                output_tokens=450,
            ),
        ],
    })

    brief = produce_brief(sheet, client, other_club_names=["Rival Club"])

    assert isinstance(brief, PublishedBrief)
    assert brief.status == "published"
    assert brief.attempts == 1
    assert brief.input_tokens == 1200
    assert brief.output_tokens == 450
    assert len(client.calls) == 1
    assert client.calls[0].retry_feedback is None


def test_produce_brief_passes_on_retry_with_citation_check_feedback():
    sheet = _sample_fact_sheet()
    bad_first = _valid_draft()
    bad_first.case_for[0].text = "Marcel projects 9.9 WAR in 540 PA for 2027 at 0.86 reliability."

    client = RecordedModelClient({
        606466: [
            ModelResponse(draft=bad_first, model_id="recorded-model-v1", input_tokens=1000, output_tokens=400),
            ModelResponse(draft=_valid_draft(), model_id="recorded-model-v1", input_tokens=1300, output_tokens=420),
        ],
    })

    brief = produce_brief(sheet, client, other_club_names=["Rival Club"])

    assert isinstance(brief, PublishedBrief)
    assert brief.status == "published"
    assert brief.attempts == 2
    assert brief.input_tokens == 2300
    assert brief.output_tokens == 820
    assert len(client.calls) == 2
    assert client.calls[0].retry_feedback is None
    assert client.calls[1].retry_feedback is not None
    assert any("9.9" in msg for msg in client.calls[1].retry_feedback)


def test_produce_brief_blocks_after_two_failures_with_no_prose():
    sheet = _sample_fact_sheet()
    bad_first = _valid_draft()
    bad_first.case_for[0].text = "Invented 9.9 WAR in 540 PA for 2027 at 0.86 reliability."
    bad_second = _valid_draft()
    bad_second.case_for[0].text = "Still invented 8.8 WAR for Rival Club with <b>markup</b>."

    client = RecordedModelClient({
        606466: [
            ModelResponse(draft=bad_first, model_id="recorded-model-v1", input_tokens=1000, output_tokens=400),
            ModelResponse(draft=bad_second, model_id="recorded-model-v1", input_tokens=1200, output_tokens=380),
        ],
    })

    brief = produce_brief(sheet, client, other_club_names=["Rival Club"])

    assert isinstance(brief, BlockedBrief)
    assert brief.status == "blocked"
    assert brief.attempts == 2
    assert brief.input_tokens == 2200
    assert brief.output_tokens == 780
    assert set(brief.failure_reasons) == {"ungrounded_number", "other_club_name", "markup_detected"}
    # Confirm BlockedBrief serializes with zero prose fields and zero model text.
    dumped = brief.model_dump_json()
    for forbidden in ("summary", "case_for", "case_against", "development_focus_areas", "Invented", "Still invented", "Rival Club"):
        assert forbidden not in dumped


def test_produce_brief_blocks_when_model_returns_malformed_none_twice():
    sheet = _sample_fact_sheet()
    client = RecordedModelClient({
        606466: [
            ModelResponse(draft=None, model_id="recorded-model-v1", input_tokens=500, output_tokens=50, raw_error="invalid JSON"),
            ModelResponse(draft=None, model_id="recorded-model-v1", input_tokens=500, output_tokens=50, raw_error="invalid JSON"),
        ],
    })

    brief = produce_brief(sheet, client, other_club_names=["Rival Club"])

    assert isinstance(brief, BlockedBrief)
    assert brief.failure_reasons == ["malformed_response"]
    assert brief.attempts == 2


def _codes_for(text: str, fact_ids: list[str], other_club_names=()) -> list[str]:
    draft = _valid_draft()
    draft.case_for[0].text = text
    draft.case_for[0].fact_ids = fact_ids
    return check_citations(draft, _sample_fact_sheet(), other_club_names=other_club_names).codes


WAR = "606466:projected_war:2027"
SURPLUS = "606466:negative_surplus:valuation"
ROOM = "EXM:606466:payroll_room"
HORIZON = "606466:horizon_seasons:valuation"


@pytest.mark.parametrize("text", [
    "Worth two hundred million dollars.",
    "He hit forty homers.",
    "He hit twenty-five homers.",
    "He hit a dozen homers.",
    "Adds one win.",
    "Worth 3B dollars.",
    "Worth 3B over the deal.",
    "Worth 3 billion dollars.",
    "²² homers.",
    "½ of his hits.",
    "Runs for four seasons.",
])
def test_numbers_in_any_form_must_match_a_cited_fact(text):
    assert "ungrounded_number" in _codes_for(text, [HORIZON])


@pytest.mark.parametrize("text", [
    "Valued over three seasons.",
    "A three-season horizon.",
    "Valued over 3 seasons.",
    "One of the better fits, and no one else is close.",
    "Fills the need at 3B or second base.",
])
def test_number_words_that_match_or_count_nothing_pass(text):
    assert _codes_for(text, [HORIZON]) == []


def test_a_number_word_in_a_focus_area_heading_is_checked():
    draft = _valid_draft()
    draft.development_focus_areas[0].area = "Add forty homers"
    assert "ungrounded_number" in check_citations(
        draft, _sample_fact_sheet(), other_club_names=[]).codes


@pytest.mark.parametrize(("text", "fact_id", "passes"), [
    ("Carries negative surplus of $30.67M.", SURPLUS, True),
    ("Carries negative surplus value of about $30.7M.", SURPLUS, True),
    ("Carries negative surplus of -$30.67M.", SURPLUS, True),
    ("Overpaid by $30.67M.", SURPLUS, True),
    ("Worth minus $30.67M.", SURPLUS, True),
    ("A $30.67M overpay.", SURPLUS, True),
    ("Carries surplus of $30.67M.", SURPLUS, False),
    ("Carries negative room of $12.36M.", ROOM, False),
    ("He loses the club $12.36M.", ROOM, False),
    ("A $12.36M deficit.", ROOM, False),
    ("Projects for negative 4.1 WAR.", WAR, False),
    ("Negative surplus despite 4.1 WAR.", WAR, True),
])
def test_a_sign_in_words_counts_as_a_sign(text, fact_id, passes):
    assert ("ungrounded_number" not in _codes_for(text, [fact_id])) is passes


@pytest.mark.parametrize(("text", "passes"), [
    ("He projects for 2027 homers.", False),
    ("Adds 2027 runs.", False),
    ("His 2027 WAR leads the pool.", True),
    ("2027 WAR of 4.1 leads the pool.", True),
    ("Projects well in 2027.", True),
    ("A lost 2027 season would hurt.", True),
])
def test_a_season_cannot_pass_as_a_statistic(text, passes):
    assert ("ungrounded_number" not in _codes_for(text, [WAR])) is passes


@pytest.mark.parametrize("text", [
    "A **bold** fit.", "An _italic_ fit.", "An *italic* fit.", "- A list item.",
    "1. A list item.", "> A quote.", "| A | table |", "See [this][ref].",
    "See https://example.com now.", "See www.example.com now.", "A&nbsp;fit.",
    "A fit <script src=x", "A ~~struck~~ fit.",
])
def test_every_markup_form_is_rejected(text):
    assert "markup_detected" in _codes_for(text, [WAR])


@pytest.mark.parametrize("text", [
    "Reliability is < 0.70 here.", "A fit - a strong one - at 2B/3B.", "Fits R&D plans.",
])
def test_plain_punctuation_is_not_markup(text):
    assert "markup_detected" not in _codes_for(text, [WAR])


def _club(name: str, abbreviation: str) -> ClubProfile:
    return ClubProfile.model_construct(name=name, abbreviation=abbreviation)


TIGERS = _club("Detroit Tigers", "DET")
NATIONALS = _club("Washington Nationals", "WSH")


@pytest.mark.parametrize("text", [
    "The Tigers want him.", "The TIGERS want him.", "Detroit wants him.", "DET wants him.",
    "The Detroit  Tigers want him.", "The Detroit\nTigers want him.", "The Tigers' need is real.",
])
def test_another_club_is_rejected_by_any_of_its_names(text):
    names = names_of_other_clubs(NATIONALS, [NATIONALS, TIGERS])
    assert "other_club_name" in _codes_for(text, [WAR], names)


def test_the_clubs_own_names_pass():
    names = names_of_other_clubs(NATIONALS, [NATIONALS, TIGERS])
    assert _codes_for("Washington and the Nationals fit him.", [WAR], names) == []


def test_club_names_keep_two_word_nicknames_and_a_shared_city():
    mets, yankees = _club("New York Mets", "NYM"), _club("New York Yankees", "NYY")
    assert names_of_other_clubs(mets, [mets, yankees]) == ["New York Yankees", "Yankees", "NYY"]
    assert names_of_other_clubs(TIGERS, [_club("Boston Red Sox", "BOS")]) == [
        "Boston Red Sox", "Red Sox", "Boston", "BOS"]
