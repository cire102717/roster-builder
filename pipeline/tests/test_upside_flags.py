"""The upside flags' rules, at the edges of their thresholds."""

import pytest
from roster_pipeline.models import StatcastSeason
from roster_pipeline.upside_flags import flags, group_result

# Neither flag: xwOBA equals wOBA, and the contact is soft and in the air.
PLAIN = StatcastSeason(**{**dict.fromkeys(StatcastSeason.model_fields, 0), "season": 2026,
                          "savant_woba": 0.320, "savant_xwoba": 0.320, "hard_hit_pct": 40,
                          "gb_pct": 40})


def replace(line: StatcastSeason, **metrics: float | None) -> StatcastSeason:
    return line.model_copy(update=metrics)


def rules(line: StatcastSeason, pa: int = 250) -> list[str]:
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


def test_a_group_counts_who_beat_their_projection_and_averages_the_differences():
    # Differences of +.020, 0 and -.005: one of three beat it, since a tie doesn't, and the
    # mean is .015 / 3 = .005.
    result = group_result([(0.300, 0.320), (0.310, 0.310), (0.330, 0.325)])

    assert (result.hitters, result.beat_projection, result.mean_difference) == (3, 0.333, 0.005)


def test_a_group_with_no_hitters_has_no_results():
    result = group_result([])

    assert (result.hitters, result.beat_projection, result.mean_difference) == (0, None, None)
