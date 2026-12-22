import { dollars, LIST } from '../format.ts'
import type { Citation as CitationFields, Contract, ContractOption, Hitter } from '../snapshot/snapshot.gen.ts'
import { Citation } from './citation.tsx'
import { Badge } from './ui/badge.tsx'

/** What shows for a hitter with no contract, wherever their contract, surplus value or break-even salary would. */
export const NO_CONTRACT = 'No contract on file'

/** How each kind of option is named. A vesting option counts as a club option, but it's named
 * as what it is. */
const OPTION_NAMES: Record<ContractOption['kind'], string> = {
  club: 'Club option',
  player: 'Player option',
  mutual: 'Mutual option',
  vesting: 'Vesting option',
}

/**
 * A hitter's contract, as their contract row gives it (ADR-0002): their team as of the lockout
 * and their status, each with the reports it's taken from. A guaranteed contract lists each
 * guaranteed season's salary, its reported average annual value, badged as sourced, then its
 * options. Team control no report states is badged as estimated, with the rule it's worked out
 * by. A hitter with no contract isn't any club's target. `label` heads it and names it. Printed,
 * a page never ends inside it.
 */
export function ContractDetails({ hitter, label }: { hitter: Hitter; label: string }) {
  const { contract } = hitter
  return (
    <section aria-label={label} className="print:break-inside-avoid">
      <h3>{label}</h3>
      {contract === null ? (
        <p>{NO_CONTRACT}: they aren't any club's target.</p>
      ) : (
        <>
          <dl>
            <dt>Team as of the lockout</dt>
            <dd>
              {contract.team === null ? (
                'None'
              ) : (
                <>
                  {contract.team.abbreviation}, from <Citations sources={contract.team.sources} />
                </>
              )}
            </dd>
            <dt>Status</dt>
            <dd>
              <Status terms={contract.terms} />
            </dd>
            {contract.terms.kind === 'guaranteed contract' && contract.terms.opt_outs_after.length > 0 && (
              <>
                <dt>Opt-outs</dt>
                <dd>After {LIST.format(contract.terms.opt_outs_after.map(String))}</dd>
              </>
            )}
          </dl>
          {contract.terms.kind === 'guaranteed contract' && <GuaranteedSeasons terms={contract.terms} />}
        </>
      )}
    </section>
  )
}

/** The hitter's status: a free agent, under team control, estimated or not, or on a guaranteed
 * contract. */
function Status({ terms }: { terms: Contract['terms'] }) {
  switch (terms.kind) {
    case 'free agent':
      return (
        <>
          Free agent, from <Citations sources={terms.sources} />
        </>
      )
    case 'team control':
      return (
        <>
          Team control through {terms.last_season}, from <Citations sources={terms.sources} />
        </>
      )
    case 'estimated team control':
      // The rule is ADR-0002's: the debut year plus six.
      return (
        <>
          Team control through {terms.last_season} <Badge>Estimated</Badge>: their MLB debut year, {terms.debut}, plus
          six, because no report states when it ends
        </>
      )
    case 'guaranteed contract':
      return (
        <>
          Guaranteed contract, from <Citations sources={terms.sources} />
        </>
      )
  }
}

/** Each guaranteed season's salary, badged as sourced, then each option, every one with the
 * reports it's taken from. */
function GuaranteedSeasons({ terms }: { terms: Extract<Contract['terms'], { kind: 'guaranteed contract' }> }) {
  return (
    <table>
      <caption>Guaranteed seasons and options</caption>
      <thead>
        <tr>
          <th scope="col">Season</th>
          <th scope="col">Salary</th>
          <th scope="col">Source</th>
        </tr>
      </thead>
      <tbody>
        {terms.salaries.map(({ season, dollars: salary }) => (
          <tr key={season}>
            <th scope="row">{season}</th>
            <td>
              {dollars(salary)} <Badge variant="neutral">Sourced</Badge>
            </td>
            <td>
              <Citations sources={terms.sources} />
            </td>
          </tr>
        ))}
        {terms.options.map(({ season, kind, price, buyout }) => (
          <tr key={season}>
            <th scope="row">{season}</th>
            <td>
              {OPTION_NAMES[kind]}: {dollars(price)}, or a {dollars(buyout)} buyout
            </td>
            <td>
              <Citations sources={terms.sources} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** The reports a figure is taken from, one after another. */
export function Citations({ sources }: { sources: CitationFields[] }) {
  return sources.map((source, i) => (
    <span key={source.url}>
      {i > 0 && '; '}
      <Citation source={source} />
    </span>
  ))
}
