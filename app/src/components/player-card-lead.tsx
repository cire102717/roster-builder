import { dollars, ordinal, roundedAsWritten, seasonSpan, years } from '../format.ts'
import { type PayrollFitReading, payrollFitReading, valuationOf } from '../hitter-valuation.ts'
import { type ContractFact, contractFactOf } from '../needs-guide.ts'
import type { MetricPercentile } from '../percentiles.ts'
import type { Hitter, ProjectedSeason } from '../snapshot/snapshot.gen.ts'
import { FIRST_SEASON_VALUED, type Valuation, type ValuationAssumptions } from '../valuation.ts'
import { estimatedSalaryRule } from '../valuation-text.ts'
import { NO_CONTRACT } from './contract-details.tsx'
import { ContractFactText } from './needs-guide.tsx'
import { Reliability } from './reliability.tsx'
import { leavingText, SALARY_BASES, SalaryIn2027 } from './salary-in-2027.tsx'
import { Badge } from './ui/badge.tsx'

type BreakEvenValue = Extract<Valuation, { measure: 'break-even salary' }>['breakEven']

/** What the ledger shows: surplus value as market value minus salary, a free agent's break-even
 * salary against their market value, or no contract on file. */
export type LedgerLead =
  | {
      kind: 'surplus value'
      horizon: string
      marketValue: number
      salary: number
      salaryBasis: 'sourced' | 'estimated'
      /** The rule behind an estimated salary, in the methodology's words, without the "Estimated:" prefix. */
      estimatedRule?: string
      surplusValue: number
      /** True when the rounded market value minus rounded salary doesn't equal rounded surplus value. */
      rounded: boolean
      salary2027: PayrollFitReading
      fitsPayrollRoom: boolean | undefined
    }
  | {
      kind: 'break-even salary'
      contractLength: number
      horizon: string
      marketValue: number
      breakEven: BreakEvenValue
      salary2027: PayrollFitReading
      fitsPayrollRoom: boolean
    }
  | {
      kind: 'no contract'
    }

/** What the player card's lead displays under the hitter's name and metadata: contract line,
 * ledger (or no contract on file), and 2027 block. Shared between the player card and /design. */
export interface PlayerCardLeadDisplay {
  contractFact?: ContractFact
  inTradeTalks?: boolean
  ledger: LedgerLead
  payrollRoomText: string
  projectedWar?: {
    war: number
    percentile: number | 'unranked'
  }
  reliability: number
}

/** Builds the player card's lead for `hitter` at `assumptions` and `payrollRoom`. */
export function playerCardLeadOf(
  hitter: Pick<Hitter, 'contract' | 'projection' | 'trade_report'>,
  assumptions: ValuationAssumptions,
  payrollRoom: { dollars: number; text: string },
  projected: ProjectedSeason | undefined,
  warPercentile: MetricPercentile | undefined,
): PlayerCardLeadDisplay {
  const projectedWar =
    projected !== undefined
      ? {
          war: projected.war,
          percentile: warPercentile?.kind === 'ranked' ? warPercentile.percentile : ('unranked' as const),
        }
      : undefined
  const base = {
    contractFact: contractFactOf(hitter.contract?.terms),
    inTradeTalks: hitter.trade_report !== null,
    payrollRoomText: payrollRoom.text,
    projectedWar,
    reliability: hitter.projection.reliability,
  }
  const valued = valuationOf(hitter, assumptions)
  if (valued === undefined) return { ...base, ledger: { kind: 'no contract' } }

  const salary2027 = payrollFitReading(valued, assumptions)
  const first = valued.seasons[0]!.season
  const last = valued.seasons[valued.seasons.length - 1]!.season
  const horizon = seasonSpan(first, last)

  if (valued.measure === 'break-even salary') {
    return {
      ...base,
      ledger: {
        kind: 'break-even salary',
        contractLength: valued.contractLength,
        horizon,
        marketValue: valued.marketValue,
        breakEven: valued.breakEven,
        salary2027,
        fitsPayrollRoom: 'cost' in salary2027 && salary2027.cost.dollars <= payrollRoom.dollars,
      },
    }
  }

  const salaryBasis = valued.seasons.some(({ salary }) => salary.basis === 'estimated') ? 'estimated' : 'sourced'
  return {
    ...base,
    ledger: {
      kind: 'surplus value',
      horizon,
      marketValue: valued.marketValue,
      salary: valued.salary,
      salaryBasis,
      estimatedRule: estimatedSalaryRule(valued.seasons),
      surplusValue: valued.surplusValue,
      rounded: signedRounded(valued.marketValue) - signedRounded(valued.salary) !== signedRounded(valued.surplusValue),
      salary2027,
      fitsPayrollRoom: 'cost' in salary2027 ? salary2027.cost.dollars <= payrollRoom.dollars : undefined,
    },
  }
}

function signedRounded(value: number): number {
  return value < 0 ? -roundedAsWritten(-value) : roundedAsWritten(value)
}

/**
 * The player card's lead: the contract line (when under contract or team control), the ledger
 * showing surplus value as market value minus salary in 2027 dollars (or a free agent's break-even
 * salary, or "No contract on file"), and the 2027 block with salary, payroll fit, Projected WAR
 * (approx.) with percentile among regulars, and reliability. Holds no links: citations stay with
 * the contract.
 */
export function PlayerCardLead({ lead }: { lead: PlayerCardLeadDisplay }) {
  const { ledger } = lead
  return (
    <>
      {lead.contractFact && (
        <p className="mt-1.5 mb-0 flex flex-wrap items-center gap-1.5 type-small font-semibold">
          <ContractFactText fact={lead.contractFact} />
          {lead.inTradeTalks && (
            <>
              {' '}
              <Badge variant="neutral">In trade talks</Badge>
            </>
          )}
        </p>
      )}
      <div className="mt-3 border-y py-3">
        {ledger.kind === 'no contract' ? (
          <p className="my-0 type-subsection">{NO_CONTRACT}</p>
        ) : ledger.kind === 'break-even salary' ? (
          <BreakEvenLedger ledger={ledger} />
        ) : (
          <SurplusLedger ledger={ledger} />
        )}
      </div>
      <div className="mb-3 border-b py-3">
        <p className="mt-0 mb-1.5 type-label text-muted-foreground">{FIRST_SEASON_VALUED}</p>
        <dl className="my-0 space-y-1 type-small">
          {ledger.kind !== 'no contract' && (
            <div className="flex flex-wrap items-baseline gap-x-1.5">
              <dt className="font-semibold">Salary:</dt>
              <dd className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 tabular-nums">
                <LeadSalary2027 ledger={ledger} payrollRoomText={lead.payrollRoomText} />
              </dd>
            </div>
          )}
          {lead.projectedWar && (
            <div className="flex flex-wrap items-baseline gap-x-1.5">
              <dt className="font-semibold">Projected WAR (approx.):</dt>
              <dd className="tabular-nums">
                {lead.projectedWar.war.toFixed(1)} ·{' '}
                {lead.projectedWar.percentile === 'unranked'
                  ? 'Not ranked'
                  : `${ordinal(lead.projectedWar.percentile)} percentile among regulars`}
              </dd>
            </div>
          )}
          <div className="flex flex-wrap items-baseline gap-x-1.5">
            <dt className="font-semibold">Reliability:</dt>
            <dd className="tabular-nums">
              <Reliability value={lead.reliability} />
            </dd>
          </div>
        </dl>
      </div>
    </>
  )
}

function SurplusLedger({ ledger }: { ledger: Extract<LedgerLead, { kind: 'surplus value' }> }) {
  const { badge, variant } = SALARY_BASES[ledger.salaryBasis]
  return (
    <>
      <p className="mt-0 mb-2 type-label text-muted-foreground">
        Surplus value, {ledger.horizon}, in {FIRST_SEASON_VALUED} dollars
      </p>
      <dl className="my-0 space-y-1.5">
        <div className="flex items-baseline justify-between gap-2">
          <dt className="type-small font-normal text-foreground">Market value</dt>
          <dd className="type-small tabular-nums">{dollars(ledger.marketValue)}</dd>
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-2">
          <dt className="flex flex-wrap items-center gap-1.5 type-small font-normal text-foreground">
            Salary <Badge variant={variant}>{badge}</Badge>
          </dt>
          <dd className="type-small tabular-nums">−{dollars(ledger.salary)}</dd>
          {ledger.estimatedRule && (
            <dd className="col-span-2 mt-0.5 type-label leading-snug text-muted-foreground">
              Estimated: {ledger.estimatedRule}.
            </dd>
          )}
        </div>
        <div className="flex items-baseline justify-between gap-2 border-t-2 border-foreground pt-2">
          <dt className="type-small font-semibold text-foreground">Surplus value</dt>
          <dd className="type-figure">{dollars(ledger.surplusValue)}</dd>
        </div>
      </dl>
      {ledger.rounded && (
        <p className="mt-1.5 mb-0 type-label text-muted-foreground">
          The figures are rounded, so they may not add up exactly.
        </p>
      )}
    </>
  )
}

function BreakEvenLedger({ ledger }: { ledger: Extract<LedgerLead, { kind: 'break-even salary' }> }) {
  return (
    <>
      <p className="mt-0 mb-2 type-label text-muted-foreground">
        Break-even salary over {years(ledger.contractLength)}, {ledger.horizon}
      </p>
      <dl className="my-0 space-y-1.5">
        <div className="flex items-baseline justify-between gap-2">
          <dt className="type-small font-normal text-foreground">Market value, in {FIRST_SEASON_VALUED} dollars</dt>
          <dd className="type-small tabular-nums">{dollars(ledger.marketValue)}</dd>
        </div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 border-t-2 border-foreground pt-2">
          <dt className="type-small font-semibold text-foreground">Break-even salary</dt>
          <dd className="text-right">
            {ledger.breakEven === 'below the minimum salary' ? (
              <span className="type-subsection">Below the minimum salary</span>
            ) : (
              <>
                <span className="type-small text-muted-foreground">Up to </span>
                <span className="type-figure">{dollars(ledger.breakEven.dollars)}</span>
                <span className="type-small text-muted-foreground"> a year</span>
              </>
            )}
          </dd>
        </div>
      </dl>
      <p className="mt-1.5 mb-0 type-label leading-snug text-muted-foreground">
        The highest yearly salary at which their surplus value is zero over {years(ledger.contractLength)}.
      </p>
    </>
  )
}

function LeadSalary2027({
  ledger,
  payrollRoomText,
}: {
  ledger: Exclude<LedgerLead, { kind: 'no contract' }>
  payrollRoomText: string
}) {
  if (!('cost' in ledger.salary2027)) {
    return <>{leavingText(ledger.salary2027.leaves)}</>
  }
  const fit = ledger.fitsPayrollRoom ? `Fits ${payrollRoomText} payroll room` : `Over ${payrollRoomText} payroll room`
  if (ledger.kind === 'break-even salary') {
    const { badge, variant } = SALARY_BASES['break-even']
    const figure =
      ledger.breakEven === 'below the minimum salary' ? dollars(ledger.salary2027.cost.dollars) : 'At break-even'
    return (
      <>
        <span>
          {figure} <Badge variant={variant}>{badge}</Badge>, {fit}
        </span>
      </>
    )
  }
  return (
    <>
      <span>
        <SalaryIn2027 reading={ledger.salary2027} />, {fit}
      </span>
    </>
  )
}
