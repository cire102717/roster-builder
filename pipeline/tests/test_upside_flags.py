"""The upside flags' rules, at the edges of their thresholds."""

from dataclasses import fields, replace

import pytest
from roster_pipeline.savant import StatcastLine
from roster_pipeline.upside_flags import flags

# Neither flag: xwOBA equals wOBA, and the contact is soft and in the air.
PLAIN = replace(StatcastLine(**{field.name: 0 for field in fields(StatcastLine)}),
                savant_woba=0.320, savant_xwoba=0.320, hard_hit_pct=40, gb_pct=40)


def rules(line: StatcastLine, pa: int = 250) -> list[str]:
    return [flag.rule for flag in flags(line, pa)]


@pytest.mark.parametrize("xwoba, raised", [
    (0.349, []),
    (0.350, ["xwoba_ahead_of_woba"]),
    (0.351, ["xwoba_ahead_of_woba"]),
])
def test_an_xwoba_lead_of_30_points_raises_the_flag(xwoba, raised):
    assert rules(replace(PLAIN, savant_xwoba=xwoba)) == raised


@pytest.mark.parametrize("hard_hit, ground_balls, raised", [
    (44.9, 48, []),
    (45, 47.9, []),
    (45, 48, ["hard_contact_on_the_ground"]),
    (45.1, 48.1, ["hard_contact_on_the_ground"]),
])
def test_hard_contact_on_the_ground_needs_both_rates(hard_hit, ground_balls, raised):
    assert rules(replace(PLAIN, hard_hit_pct=hard_hit, gb_pct=ground_balls)) == raised


BOTH = replace(PLAIN, savant_xwoba=0.360, hard_hit_pct=50, gb_pct=55)


@pytest.mark.parametrize("pa, raised", [
    (249, []),
    (250, ["xwoba_ahead_of_woba", "hard_contact_on_the_ground"]),
])
def test_only_a_regular_is_flagged(pa, raised):
    assert rules(BOTH, pa) == raised


@pytest.mark.parametrize("blank, raised", [
    ("savant_woba", ["hard_contact_on_the_ground"]),
    ("savant_xwoba", ["hard_contact_on_the_ground"]),
    ("hard_hit_pct", ["xwoba_ahead_of_woba"]),
    ("gb_pct", ["xwoba_ahead_of_woba"]),
])
def test_a_blank_metric_raises_no_flag_that_needs_it(blank, raised):
    assert rules(replace(BOTH, **{blank: None})) == raised


def test_a_flag_lists_the_facts_that_set_it_off_and_their_thresholds():
    assert [[(t.metric, t.value, t.threshold) for t in flag.triggers]
            for flag in flags(BOTH, 250)] == [
        [("xwoba_lead", 0.040, 0.030)],
        [("hard_hit_pct", 50, 45), ("gb_pct", 55, 48)],
    ]
