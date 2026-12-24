import { dollars } from '../format.ts'
import type { CostIn2027, PayrollFitReading } from '../hitter-valuation.ts'
import { FIRST_SEASON_VALUED, type OptionDecision } from '../valuation.ts'
import { Badge } from './ui/badge.tsx'

/** Each basis of a 2027 cost, in the order the comparison's total lists them: how a cell or lead
 * badges it — a sourced salary as a plain fact, and an estimated one or a free agent's break-even
 * salary, which no report gives, with care — and how the comparison's total names it. */
export const SALARY_BASES: Record<
  CostIn2027['basis'],
  { badge: string; variant: 'neutral' | 'caution'; inTotal: string }
> = {
  sourced: { badge: 'Sourced', variant: 'neutral', inTotal: 'sourced' },
  estimated: { badge: 'Estimated', variant: 'caution', inTotal: 'estimated' },
  'break-even': { badge: 'Break-even', variant: 'caution', inTotal: 'at break-even' },
}

/** A hitter's 2027 salary as payroll fit counts it, with its basis badge, or why they don't play
 * 2027 under their contract. Shared between the player card's lead and the comparison table so
 * both say it the same way. */
export function SalaryIn2027({ reading }: { reading: PayrollFitReading }) {
  if (!('cost' in reading)) return <>{leavingText(reading.leaves)}</>
  const { badge, variant } = SALARY_BASES[reading.cost.basis]
  return (
    <>
      {dollars(reading.cost.dollars)} <Badge variant={variant}>{badge}</Badge>
    </>
  )
}

/** Why a hitter doesn't play 2027 under their contract, from the option rule's `decision`: it
 * declines their option on 2027, or has them take the opt-out after 2026. */
export function leavingText(decision: OptionDecision): string {
  const why =
    decision.kind === 'opt-out' ? `opt-out after ${FIRST_SEASON_VALUED - 1} taken` : `${decision.kind} option declined`
  return `Doesn't play ${FIRST_SEASON_VALUED}: ${why}`
}
