/** Contracts as the snapshot carries them from contract rows, for tests to give hitters. Each cites
 * a made-up report, named for what it reports. */

import type { Citation, Contract, ContractOption, GuaranteedSeason, TeamAsOfLockout } from '../src/snapshot/snapshot.gen.ts'

/** A made-up news report, titled and linked for `slug`. */
export function report(slug: string): Citation {
  return {
    title: `Report: ${slug}`,
    publisher: 'The Daily Example',
    url: `https://news.example.com/${slug}`,
    published: '2026-12-01',
  }
}

/** A team as of the lockout, by its abbreviation, as a report gives it. */
function team(abbreviation: string): TeamAsOfLockout {
  return { abbreviation, sources: [report(`${abbreviation.toLowerCase()}-roster`)] }
}

/** A free agent: no team, and no contract for 2027. */
export function freeAgent(): Contract {
  return { team: null, terms: { kind: 'free agent', sources: [report('elects-free-agency')] } }
}

/** Team control through `lastSeason`, as a report states it, for a hitter on `teamAbbreviation`. */
export function teamControl(teamAbbreviation: string, lastSeason: number): Contract {
  return {
    team: team(teamAbbreviation),
    terms: { kind: 'team control', last_season: lastSeason, sources: [report('avoids-arbitration')] },
  }
}

/** Team control no report states, worked out from the hitter's MLB debut year: six seasons on. */
export function estimatedTeamControl(teamAbbreviation: string, debut: number): Contract {
  return {
    team: team(teamAbbreviation),
    terms: { kind: 'estimated team control', debut, last_season: debut + 6 },
  }
}

/** A guaranteed contract for a hitter on `teamAbbreviation`: `dollars` a season, the contract's
 * average annual value, for each of `seasons`, then a club option, $22 million with a $2 million
 * buyout, on the season after, and opt-outs after `optOutsAfter`. */
export function guaranteed(
  teamAbbreviation: string,
  seasons: number[],
  dollars = 20_000_000,
  optOutsAfter: number[] = [],
): Contract {
  return guaranteedPaying(
    teamAbbreviation,
    seasons.map((season) => ({ season, dollars })),
    optOutsAfter,
  )
}

/** A guaranteed contract for a hitter on `teamAbbreviation`, paying each of `salaries` in its
 * season, then a club option, $22 million with a $2 million buyout, on the season after, and
 * opt-outs after `optOutsAfter`. Every contract row counts its average annual value each season
 * (ADR-0002), so only a made-up contract has salaries that differ. */
export function guaranteedPaying(
  teamAbbreviation: string,
  salaries: GuaranteedSeason[],
  optOutsAfter: number[] = [],
): Contract {
  const last = salaries[salaries.length - 1]?.season ?? 2026
  return {
    team: team(teamAbbreviation),
    terms: {
      kind: 'guaranteed contract',
      salaries,
      options: [{ season: last + 1, kind: 'club', price: 22_000_000, buyout: 2_000_000 }],
      opt_outs_after: optOutsAfter,
      sources: [report('signs-extension')],
    },
  }
}

/** A guaranteed contract for a hitter on `teamAbbreviation`, paying `dollars` a season, its
 * average annual value, for each of `seasons`, with `options` and opt-outs after
 * `optOutsAfter`. */
export function guaranteedWith(
  teamAbbreviation: string,
  { seasons, dollars, options = [], optOutsAfter = [] }: {
    seasons: number[]
    dollars: number
    options?: ContractOption[]
    optOutsAfter?: number[]
  },
): Contract {
  return {
    team: team(teamAbbreviation),
    terms: {
      kind: 'guaranteed contract',
      salaries: seasons.map((season) => ({ season, dollars })),
      options,
      opt_outs_after: optOutsAfter,
      sources: [report('signs-extension')],
    },
  }
}
