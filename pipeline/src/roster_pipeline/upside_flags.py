"""The upside flags (ADR-0004): two rules that mark a regular whose underlying Statcast
metrics run ahead of their results."""

from roster_pipeline.models import FlagTrigger, UpsideFlag, UpsideFlagThresholds
from roster_pipeline.pool import REGULAR_MIN_PA
from roster_pipeline.savant import StatcastLine

# Set from the 2026 regulars' metrics alone, to flag about 15 to 30 of them: 18 of 317. They
# were fixed before the flag backtest was first run, and its result is no reason to change
# them.
THRESHOLDS = UpsideFlagThresholds(min_pa=REGULAR_MIN_PA, xwoba_lead=0.030, hard_hit_pct=45,
                                  gb_pct=48)


def flags(line: StatcastLine, pa: int) -> list[UpsideFlag]:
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
