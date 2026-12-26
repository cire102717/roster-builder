/** Finding hitters by name when "Jr." is typed: Savant's names, and so the board's, leave it out. */

import { expect, test } from 'vitest'
import { hittersNamed, matchesName } from '../src/name-search.ts'
import { hitter } from './hitters.ts'

const WITT = hitter('Bobby Witt')
const WITTMAN = hitter('Bobby Wittman')
const TATIS = hitter('Fernando Tatis')
const GUERRERO = hitter('Vladimir Guerrero')
const GUERRERO_JR = hitter('Vladimir Guerrero Jr.')
const CAMINERO = hitter('Junior Caminero')

const found = (hitters: Parameters<typeof hittersNamed>[0], named: string) => hittersNamed(hitters, named).map(({ name }) => name)

test.each(['Bobby Witt', 'Bobby Witt Jr.', 'Bobby Witt Jr', 'bobby witt, jr.', 'Bobby Witt Junior'])(
  '%s finds Bobby Witt, in the connector and on the board',
  (named) => {
    expect(found([WITT, WITTMAN, TATIS], named)).toEqual(['Bobby Witt'])
    expect(matchesName('Bobby Witt', named)).toBe(true)
    expect(matchesName('Fernando Tatis', named)).toBe(false)
  },
)

test('a last name with Jr. finds the hitter too', () => {
  expect(found([WITT, TATIS], 'Tatis Jr.')).toEqual(['Fernando Tatis'])
})

test('a hitter whose own name has Jr. comes before one whose name does not', () => {
  expect(found([GUERRERO, GUERRERO_JR], 'Vladimir Guerrero Jr.')).toEqual(['Vladimir Guerrero Jr.'])
  expect(found([GUERRERO, GUERRERO_JR], 'Vladimir Guerrero')).toEqual(['Vladimir Guerrero'])
})

test('Jr. on its own finds only names that have it, and Junior is still a first name', () => {
  expect(found([WITT, GUERRERO_JR], 'Jr.')).toEqual(['Vladimir Guerrero Jr.'])
  expect(found([WITT, CAMINERO], 'Junior')).toEqual(['Junior Caminero'])
  expect(found([WITT, CAMINERO], 'Junior Caminero')).toEqual(['Junior Caminero'])
})

test('Jr. does not make a name the board lacks match someone else', () => {
  expect(found([WITT, TATIS], 'Ken Griffey Jr.')).toEqual([])
})
