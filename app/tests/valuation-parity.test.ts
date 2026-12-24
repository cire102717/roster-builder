// @vitest-environment node
/** Cross-seam valuation parity (ADR-0006, ADR-0007): verifies that the shared cases in
 * data/fixtures/valuation-parity.json use the app's exact DEFAULT_VALUATION and produce the
 * exact dollar figures that pipeline/tests/test_facts.py asserts on the Python side. */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test } from 'vitest'
import { DEFAULT_VALUATION } from '../src/assumptions.ts'
import { costIn2027, fitsPayrollRoom } from '../src/hitter-valuation.ts'
import {
  type ContractOrFreeAgent,
  type Option,
  type ProjectedWar,
  type ValuationAssumptions,
  valuation,
} from '../src/valuation.ts'

interface FixtureContract {
  kind: 'free agent' | 'team control' | 'estimated team control' | 'guaranteed contract'
  last_season?: number
  debut?: number
  salaries?: { season: number; dollars: number }[]
  options?: Option[]
  opt_outs_after?: number[]
}

interface ParityExpected {
  measure: 'surplus value' | 'break-even salary'
  market_value: number
  salary?: number
  surplus_value?: number
  break_even_dollars?: number | null
  cost_2027: number | null
  fits_payroll_room: boolean
  seasons: {
    season: number
    market_value: number
    salary?: number
    surplus?: number
    present_value?: number
  }[]
}

interface ParityFixture {
  default_assumptions: ValuationAssumptions
  payroll_room_dollars: number
  cases: {
    name: string
    projected: ProjectedWar[]
    contract: FixtureContract
    expected: ParityExpected
  }[]
}

const FIXTURE: ParityFixture = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../../data/fixtures/valuation-parity.json'), 'utf8'),
)

function toContract(raw: FixtureContract): ContractOrFreeAgent {
  switch (raw.kind) {
    case 'free agent':
      return { kind: 'free agent' }
    case 'team control':
      return { kind: 'team control', lastSeason: raw.last_season!, estimated: false }
    case 'estimated team control':
      return { kind: 'team control', lastSeason: raw.last_season!, estimated: true }
    case 'guaranteed contract':
      return {
        kind: 'guaranteed contract',
        salaries: raw.salaries!,
        options: raw.options!,
        optOutsAfter: raw.opt_outs_after!,
      }
  }
}

function toCent(value: number): number {
  return Math.round(value * 100) / 100
}

test('the shared parity fixture uses the exact DEFAULT_VALUATION from assumptions.ts', () => {
  expect(FIXTURE.default_assumptions).toEqual(DEFAULT_VALUATION)
})

test.each(FIXTURE.cases)('valuation parity: $name', ({ projected, contract, expected }) => {
  const result = valuation(projected, toContract(contract), DEFAULT_VALUATION)
  const cost = costIn2027(result, DEFAULT_VALUATION)
  const fits = fitsPayrollRoom(result, DEFAULT_VALUATION, FIXTURE.payroll_room_dollars)

  expect(result.measure).toBe(expected.measure)
  expect(toCent(result.marketValue)).toBe(expected.market_value)
  expect(cost === undefined ? null : toCent(cost.dollars)).toBe(expected.cost_2027)
  expect(fits).toBe(expected.fits_payroll_room)

  if (result.measure === 'break-even salary') {
    expect(result.breakEven === 'below the minimum salary' ? null : toCent(result.breakEven.dollars)).toBe(
      expected.break_even_dollars,
    )
    expect(result.seasons.map((s) => ({ season: s.season, market_value: toCent(s.marketValue) }))).toEqual(
      expected.seasons,
    )
  } else {
    expect(toCent(result.salary)).toBe(expected.salary)
    expect(toCent(result.surplusValue)).toBe(expected.surplus_value)
    expect(
      result.seasons.map((s) => ({
        season: s.season,
        market_value: toCent(s.marketValue),
        salary: toCent(s.salary.dollars),
        surplus: toCent(s.surplus),
        present_value: toCent(s.presentValue),
      })),
    ).toEqual(expected.seasons)
  }
})
