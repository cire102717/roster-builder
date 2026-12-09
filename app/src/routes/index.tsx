import { createFileRoute } from '@tanstack/react-router'
import type { SeasonLine } from '../snapshot/snapshot.gen.ts'

export const Route = createFileRoute('/')({ component: Board })

const COLUMNS = [
  ['G', 'g'],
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
] as const satisfies ReadonlyArray<readonly [string, keyof SeasonLine]>

function Board() {
  const { snapshot } = Route.useRouteContext()
  return (
    <main>
      <h1>Acquisition board</h1>
      <table>
        <caption>Hitters, {snapshot.season} season</caption>
        <thead>
          <tr>
            <th scope="col">Hitter</th>
            {COLUMNS.map(([label]) => (
              <th scope="col" key={label}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {snapshot.hitters.map((hitter) => {
            const line = hitter.seasons.find((s) => s.season === snapshot.season)
            return (
              <tr key={hitter.lahman_id}>
                <th scope="row">{hitter.name}</th>
                {COLUMNS.map(([label, field]) => (
                  <td key={label}>{line?.[field]}</td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
    </main>
  )
}
