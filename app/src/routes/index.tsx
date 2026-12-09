import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import type { Hitter, ProjectedSeason } from '../snapshot/snapshot.gen.ts'

export const Route = createFileRoute('/')({ component: Board })

// Marcel's reliability below this, about one full season of PA, is badged as low.
const LOW_RELIABILITY = 0.7

const COLUMNS = [
  ['PA', 'pa'],
  ['AB', 'ab'],
  ['R', 'r'],
  ['H', 'h'],
  ['2B', 'doubles'],
  ['3B', 'triples'],
  ['HR', 'hr'],
  ['RBI', 'rbi'],
  ['SB', 'sb'],
  ['CS', 'cs'],
  ['BB', 'bb'],
  ['SO', 'so'],
] as const satisfies ReadonlyArray<readonly [string, keyof ProjectedSeason]>

type SortKey = 'age' | 'reliability' | (typeof COLUMNS)[number][1]

interface Sort {
  key: SortKey
  direction: 'descending' | 'ascending'
}

interface Row {
  hitter: Hitter
  // The first projected season, which the board shows.
  line: ProjectedSeason | undefined
}

function Board() {
  const { snapshot } = Route.useRouteContext()
  // Marcel projects the season after the snapshot's latest one first.
  const projected = snapshot.season + 1
  const [sort, setSort] = useState<Sort | null>(null)
  const rows: Row[] = snapshot.hitters.map((hitter) => ({
    hitter,
    line: hitter.projection.seasons.find((s) => s.season === projected),
  }))
  if (sort) {
    const sign = sort.direction === 'descending' ? -1 : 1
    rows.sort((a, b) => sign * (sortValue(a, sort.key) - sortValue(b, sort.key)))
  }
  // A stat's first click lists the most first; the next click, the fewest.
  const sortBy = (key: SortKey) =>
    setSort((current) => ({
      key,
      direction: current?.key === key && current.direction === 'descending' ? 'ascending' : 'descending',
    }))
  return (
    <main>
      <h1>Acquisition board</h1>
      <table>
        <caption>Hitters, {projected} projection</caption>
        <thead>
          <tr>
            <th scope="col">Hitter</th>
            <SortableHeader label="Age" sortKey="age" sort={sort} onSort={sortBy} />
            <SortableHeader label="Reliability" sortKey="reliability" sort={sort} onSort={sortBy} />
            {COLUMNS.map(([label, field]) => (
              <SortableHeader key={label} label={label} sortKey={field} sort={sort} onSort={sortBy} />
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ hitter, line }) => (
            <tr key={hitter.mlbam_id}>
              <th scope="row">{hitter.name}</th>
              <td>{line?.age}</td>
              <td>
                {hitter.projection.reliability.toFixed(2)}
                {hitter.projection.reliability < LOW_RELIABILITY && (
                  <>
                    {' '}
                    <span className="badge">Low</span>
                  </>
                )}
              </td>
              {COLUMNS.map(([label, field]) => (
                <td key={label}>{line && Math.round(line[field])}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  )
}

function SortableHeader(props: {
  label: string
  sortKey: SortKey
  sort: Sort | null
  onSort: (key: SortKey) => void
}) {
  const { label, sortKey, sort, onSort } = props
  return (
    <th scope="col" aria-sort={sort?.key === sortKey ? sort.direction : undefined}>
      <button type="button" onClick={() => onSort(sortKey)}>
        {label}
      </button>
    </th>
  )
}

function sortValue({ hitter, line }: Row, key: SortKey): number {
  if (key === 'reliability') {
    return hitter.projection.reliability
  }
  return line?.[key] ?? Number.NEGATIVE_INFINITY
}
