"""The upside flags (ADR-0004): two rules that mark a regular whose underlying Statcast
metrics run ahead of their results."""

from collections.abc import Mapping, Sequence
from typing import get_args

from roster_pipeline import backtest, linear_weights
from roster_pipeline.models import (FlagBacktest, FlagGroup, FlagTrigger, SeasonLine,
                                    StatcastSeason, UpsideFlag, UpsideFlagRule,
                                    UpsideFlagThresholds, WobaWeights)
from roster_pipeline.pool import REGULAR_MIN_PA

# Set from the 2026 regulars' metrics alone, to flag about 15 to 30 of them: 18 of 317. They
# were fixed before the flag backtest was first run, and its result is no reason to change
# them.
THRESHOLDS = UpsideFlagThresholds(min_pa=REGULAR_MIN_PA, xwoba_lead=0.030, hard_hit_pct=45,
                                  gb_pct=48)


def flags(line: StatcastSeason, pa: int) -> list[UpsideFlag]:
    """The upside flags a hitter with `pa` PA carries for the season `line` is from. A flag
    whose metric Savant left blank isn't raised."""
    if pa < THRESHOLDS.min_pa:
        return []
    raised = []
    if line.savant_xwoba is not None and line.savant_woba is not None:
        # Savant gives both to three decimals, so a lead of exactly .030 has to stay one.
        lead = round(line.savant_xwoba - line.savant_woba, 3)
        if lead >= THRESHOLDS.xwoba_lead:
            raised.append(UpsideFlag(rule="xwoba_ahead_of_woba", triggers=[
                FlagTrigger(metric="xwoba_lead", value=lead, threshold=THRESHOLDS.xwoba_lead),
            ]))
    if (line.hard_hit_pct is not None and line.gb_pct is not None
            and line.hard_hit_pct >= THRESHOLDS.hard_hit_pct
            and line.gb_pct >= THRESHOLDS.gb_pct):
        raised.append(UpsideFlag(rule="hard_contact_on_the_ground", triggers=[
            FlagTrigger(metric="hard_hit_pct", value=line.hard_hit_pct,
                        threshold=THRESHOLDS.hard_hit_pct),
            FlagTrigger(metric="gb_pct", value=line.gb_pct, threshold=THRESHOLDS.gb_pct),
        ]))
    return raised


def flag_backtest(hitters: Sequence[tuple[backtest.Hitter, StatcastSeason]], *, season: int,
                  league: Mapping[int, SeasonLine],
                  weights: Mapping[int, WobaWeights]) -> FlagBacktest:
    """How hitters flagged on the season before `season` did in `season` against Marcel's
    projections, from everyone who batted in `season`, each with their Statcast metrics for
    the season before. `league` and `weights` are the ones the backtest takes.
    """
    last = backtest.seasons_before(season)[-1]
    regulars = [(hitter, statcast) for hitter, statcast in hitters
                if last in hitter.lines
                and min(hitter.lines[last].pa, hitter.lines[season].pa) >= THRESHOLDS.min_pa]
    # Each regular's flags, with their projected and actual wOBA. A season with no regulars
    # may have no league to project from.
    results = []
    if regulars:
        projected = backtest.marcel_woba(season, league)
        results = [({flag.rule for flag in flags(statcast, hitter.lines[last].pa)},
                    (projected(hitter),
                     linear_weights.woba(hitter.lines[season], weights[season])))
                   for hitter, statcast in regulars]
    return FlagBacktest(
        season=season,
        any_flag=group_result([wobas for rules, wobas in results if rules]),
        **{rule: group_result([wobas for rules, wobas in results if rule in rules])
           for rule in get_args(UpsideFlagRule)},
        unflagged=group_result([wobas for rules, wobas in results if not rules]),
    )


def group_result(wobas: Sequence[tuple[float, float]]) -> FlagGroup:
    """How hitters did, from each one's projected and actual wOBA. Matching the projection
    doesn't beat it."""
    if not wobas:
        return FlagGroup(hitters=0, beat_projection=None, mean_difference=None)
    differences = [round(actual - projected, 3) for projected, actual in wobas]
    return FlagGroup(
        hitters=len(wobas),
        beat_projection=round(sum(d > 0 for d in differences) / len(wobas), 3),
        mean_difference=round(sum(differences) / len(wobas), 4),
    )
