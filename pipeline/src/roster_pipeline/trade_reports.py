"""The trade-report check: CI's check that every trade report is well formed, cites permitted
current-offseason sources, and is for some club's target who is under contract (ADR-0011)."""

from collections.abc import Iterator, Mapping, Sequence
from datetime import date
import json

from pydantic import ValidationError
from pydantic_core import ErrorDetails

from roster_pipeline.contracts import NEVER_CITED
from roster_pipeline.models import FreeAgent, Hitter, Pool, TradeReport, TradeReportRow

# The trade reports file, in the data directory.
TRADE_REPORTS_FILE = "trade-reports.json"
# Current-offseason reporting starts October 1 of the snapshot's latest season.
OFFSEASON_START_MONTH = 10


def snapshot_trade_report(row: TradeReportRow) -> TradeReport:
    """The trade report the snapshot carries for `row`: its summary and citations."""
    return TradeReport(summary=row.summary, sources=row.sources)


def well_formed_trade_reports(reports_json: str) -> list[TradeReportRow]:
    """The rows in `reports_json` that the schema allows, each hitter's first. The trade-report
    check reports the rest so the build stops with every problem listed."""
    rows: dict[int, TradeReportRow] = {}
    for raw in json.loads(reports_json):
        try:
            row = TradeReportRow.model_validate(raw)
        except ValidationError:
            continue
        rows.setdefault(row.mlbam_id, row)
    return list(rows.values())


def trade_report_problems(reports_json: str, hitters: Sequence[Hitter], pools: Mapping[str, Pool],
                          *, season: int, rows_may_disagree: bool = False) -> list[str]:
    """Every problem with the rows in `reports_json` against the snapshot's `hitters`, every
    club's pool in `pools` (by club abbreviation), and the offseason cutoff for `season`, or an
    empty list when all rows pass.

    With `rows_may_disagree`, as a refresh builds, a row needn't be for any club's target (even
    if its hitter left the snapshot)."""
    by_id = {hitter.mlbam_id: hitter for hitter in hitters}
    targets = {mlbam_id for club_pool in pools.values() for mlbam_id in club_pool.targets}
    cutoff = date(season, OFFSEASON_START_MONTH, 1)
    first_rows: dict[int, int] = {}
    problems: list[str] = []
    for number, raw in enumerate(json.loads(reports_json), start=1):
        label = _label(number, raw)
        try:
            row = TradeReportRow.model_validate(raw)
        except ValidationError as error:
            problems.extend(f"{label}: {_problem(detail)}." for detail in error.errors())
            continue
        if row.mlbam_id in first_rows:
            problems.append(f"{label}: row {first_rows[row.mlbam_id]} is for them too.")
            continue
        first_rows[row.mlbam_id] = number
        problems.extend(f"{label}: {problem}." for problem in _against_snapshot(
            row, by_id.get(row.mlbam_id), season=season, cutoff=cutoff,
            is_target=row.mlbam_id in targets,
            rows_may_disagree=rows_may_disagree))
    return problems


def _against_snapshot(row: TradeReportRow, hitter: Hitter | None, *, season: int, cutoff: date,
                      is_target: bool, rows_may_disagree: bool = False) -> Iterator[str]:
    """What's wrong with a well-formed `row` against `hitter`, the offseason `cutoff`, and
    whether they're any club's target."""
    if hitter is None:
        if not rows_may_disagree:
            yield "no hitter in the snapshot has this MLBAM ID"
    elif hitter.name != row.name:
        yield f"the snapshot's hitter with this MLBAM ID is {hitter.name}"
    elif not is_target and not rows_may_disagree:
        yield "they aren't any club's target"
    if (hitter is not None and hitter.contract is not None
            and isinstance(hitter.contract.terms, FreeAgent)):
        yield "a free agent has no team to trade them"
    for citation in row.sources:
        for source, matches in NEVER_CITED.items():
            if matches(citation.url):
                yield f"{citation.url} is {source}, which trade reports never cite"
        if citation.published < cutoff:
            yield (f"{citation.url} was published {citation.published.isoformat()}, before the "
                   f"{season}–{season + 1} offseason cutoff ({cutoff.isoformat()})")


def _problem(detail: ErrorDetails) -> str:
    message = detail["msg"].removeprefix("Value error, ")
    if not detail["loc"]:
        return message
    return f"{'.'.join(map(str, detail['loc']))}: {message}"


def _label(number: int, raw: object) -> str:
    if isinstance(raw, dict) and isinstance(raw.get("name"), str) and isinstance(
            raw.get("mlbam_id"), int):
        return f"Row {number}, {raw['name']} ({raw['mlbam_id']})"
    return f"Row {number}"
