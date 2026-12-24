/** Seam 4: the shortlist, in the board route rendered whole from a sample snapshot. */

import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import type { Position } from '../src/positions.ts'
import type { Hitter, Snapshot } from '../src/snapshot/snapshot.gen.ts'
import { NOBODY_FLAGGED, labelOf, renderRoute, rowsOf, tab } from './routes.tsx'

/** A hitter as the pipeline writes one, with only what the shortlist needs picked by hand:
 * their ID, name, position and 2027 Projected WAR (approx.), which ranks the board. The rest
 * is filler, the same for every hitter. */
function hitter(mlbam_id: number, name: string, position: Position, war: number): Hitter {
  return {
    mlbam_id,
    contract: null,
    trade_report: null,
    statcast: null,
    upside_flags: [],
    lahman_id: null,
    name,
    position,
    team: null,
    seasons: [
      { season: 2026, source: 'savant', g: 140, pa: 560, ab: 500, r: 70, h: 135, doubles: 27, triples: 3, hr: 18,
        rbi: 70, sb: 10, cs: 3, bb: 50, so: 120, ibb: 3, hbp: 6, sh: 1, sf: 3, gidp: 10, woba: 0.32 },
    ],
    projection: {
      reliability: 0.8,
      baserunning_runs_per_full_season: 0,
      fielding_runs_per_full_season: 0,
      seasons: [
        { season: 2027, age: 28, pa: 550, ab: 490, r: 66, h: 128, doubles: 25, triples: 2, hr: 17, rbi: 66,
          sb: 9, cs: 3, bb: 48, so: 115, ibb: 3, hbp: 6, sh: 1, sf: 3, gidp: 9.5, woba: 0.318,
          batting_runs: 2, baserunning_runs: 0, fielding_runs: 0, positional_runs: 0, replacement_runs: 16, war },
      ],
    },
  }
}

// Four hitters, ranked as listed: two shortstops, a first baseman and a catcher.
const SAMPLE: Snapshot = {
  schema_version: 16,
  ...NOBODY_FLAGGED,
  built_at: '2026-12-09T17:30:05Z',
  season: 2026,
  league: [],
  war_inputs: {
    runs_per_nine_innings: 4.544,
    runs_per_win: 9.82,
    full_season_pa: 690.5,
    full_season_outs: 4374,
    fielding_regression_outs: 10935,
    baserunning_regression_pa: 1200,
    pre_abs_framing_factor: 0.73,
    replacement_runs_per_600_pa: 20,
    positional_adjustments: [],
  },
  upgrade_margin: 1,
  hitters: [
    hitter(1, 'Ana Ace', 'SS', 5),
    hitter(2, 'Ben Bat', '1B', 4),
    hitter(3, 'Cy Mask', 'C', 3),
    hitter(4, 'Dee Glove', 'SS', 2),
  ],
  backtest: null,
}

test('pinning hitters on the board puts them on the shortlist, which the link lists in the order they were pinned', async () => {
  const { board, url } = await openBoardAt('/')
  expect(pin(board, 'Ben Bat').getAttribute('aria-pressed')).toBe('false')

  fireEvent.click(pin(board, 'Ben Bat'))
  fireEvent.click(pin(board, 'Ana Ace'))

  expect(pin(board, 'Ben Bat').getAttribute('aria-pressed')).toBe('true')
  expect(pin(board, 'Ana Ace').getAttribute('aria-pressed')).toBe('true')
  expect(pin(board, 'Cy Mask').getAttribute('aria-pressed')).toBe('false')
  expect(url()).toBe('/?shortlist=2,1')

  fireEvent.click(pin(board, 'Ben Bat'))

  expect(pin(board, 'Ben Bat').getAttribute('aria-pressed')).toBe('false')
  expect(url()).toBe('/?shortlist=1')

  fireEvent.click(pin(board, 'Ana Ace'))

  expect(url()).toBe('/')
})

test("the player card's pin pins and unpins the hitter on it, as their pin on the board does", async () => {
  const { board, url } = await openBoardAt('/')
  fireEvent.click(within(board).getByRole('button', { name: 'Ben Bat' }))
  const cardPin = () => within(playerCard()).getByRole('button', { name: 'Pin Ben Bat' })
  expect(cardPin().getAttribute('aria-pressed')).toBe('false')

  fireEvent.click(cardPin())

  expect(cardPin().getAttribute('aria-pressed')).toBe('true')
  expect(pin(board, 'Ben Bat').getAttribute('aria-pressed')).toBe('true')
  expect(url()).toBe('/?shortlist=2')

  fireEvent.click(pin(board, 'Ben Bat'))

  expect(cardPin().getAttribute('aria-pressed')).toBe('false')

  fireEvent.click(cardPin())
  fireEvent.click(cardPin())

  expect(pin(board, 'Ben Bat').getAttribute('aria-pressed')).toBe('false')
  expect(url()).toBe('/')
})

test("of the board's pins, only the hitter on the player card's is in the Tab order, right after their name", async () => {
  // As with the hitters' names, one stop for the whole board, however many hitters it lists.
  const { board } = await openBoardAt('/')
  within(board).getByRole('button', { name: 'Ana Ace' }).focus()

  tab()

  expect(document.activeElement).toBe(pin(board, 'Ana Ace'))
  expect(pinsInTabOrder(board)).toEqual(['Pin Ana Ace'])

  fireEvent.click(within(board).getByRole('button', { name: 'Cy Mask' }))

  expect(pinsInTabOrder(board)).toEqual(['Pin Cy Mask'])
})

test("the Shortlist tab lists just the pinned hitters with the other filters, Clear filters keeps it and the pins, and Targets goes back", async () => {
  const { board, url } = await openBoardAt('/')
  expect(labelOf(shortlistTab())).toBe('Shortlist (0)')
  fireEvent.click(pin(board, 'Dee Glove'))
  fireEvent.click(pin(board, 'Ben Bat'))
  fireEvent.click(pin(board, 'Ana Ace'))
  expect(labelOf(shortlistTab())).toBe('Shortlist (3)')

  fireEvent.click(shortlistTab())

  expect(hitters(board)).toEqual(['Ana Ace', 'Ben Bat', 'Dee Glove'])
  choosePosition('SS')
  expect(hitters(board)).toEqual(['Ana Ace', 'Dee Glove'])
  expect(linkParams(url())).toEqual({ shortlist: '4,2,1', shortlistOnly: 'true', position: 'SS' })

  // The list is the title bar's to choose (#181), so clearing the filters keeps it.
  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))

  expect(shortlistTab().checked).toBe(true)
  expect(hitters(board)).toEqual(['Ana Ace', 'Ben Bat', 'Dee Glove'])
  expect(linkParams(url())).toEqual({ shortlist: '4,2,1', shortlistOnly: 'true' })

  fireEvent.click(screen.getByRole('radio', { name: /^Targets \(/ }))

  expect(hitters(board)).toEqual(['Ana Ace', 'Ben Bat', 'Cy Mask', 'Dee Glove'])
  expect(labelOf(shortlistTab())).toBe('Shortlist (3)')
  expect(linkParams(url())).toEqual({ shortlist: '4,2,1' })
})

test('rendering the board from a copied link reproduces the shortlist, and its tab', async () => {
  const { board, url } = await openBoardAt('/')
  fireEvent.click(pin(board, 'Cy Mask'))
  fireEvent.click(pin(board, 'Ana Ace'))
  fireEvent.click(shortlistTab())
  const link = url()
  cleanup()

  const reopened = await openBoardAt(link)

  expect(hitters(reopened.board)).toEqual(['Ana Ace', 'Cy Mask'])
  expect(shortlistTab().checked).toBe(true)
  expect(labelOf(shortlistTab())).toBe('Shortlist (2)')
  expect(pin(reopened.board, 'Ana Ace').getAttribute('aria-pressed')).toBe('true')
  // The link keeps the order they were pinned in.
  fireEvent.click(screen.getByRole('radio', { name: /^Targets \(/ }))
  fireEvent.click(pin(reopened.board, 'Ben Bat'))
  expect(linkParams(reopened.url())).toEqual({ shortlist: '3,1,2' })
})

test("a link's unknown or malformed IDs are dropped from the shortlist, with the board's notice naming them", async () => {
  // 999 is no hitter's ID. Ben is listed twice, which needs no notice: he's pinned either way. So
  // does the empty item between the commas, which names no one. abc is named once, however often
  // it's listed.
  const { board, url } = await openBoardAt('/?shortlist=2,abc,999,,2,-1,abc,1.0,1&shortlistOnly=true')

  expect(hitters(board)).toEqual(['Ana Ace', 'Ben Bat'])
  expect(labelOf(shortlistTab())).toBe('Shortlist (2)')
  expect(screen.getByRole('alert').textContent).toBe(
    "This link had values the board can't use, so it's ignored them: " +
      'shortlist=abc, shortlist=999, shortlist=-1, and shortlist=1.0.',
  )

  choosePosition('SS')

  expect(screen.queryByRole('alert')).toBeNull()
  expect(linkParams(url())).toEqual({ shortlist: '2,1', shortlistOnly: 'true', position: 'SS' })
})

test('on the Shortlist tab, unpinning the hitter on the player card moves them and focus to the next pinned hitter', async () => {
  // Their row goes, and focus with it would fall back to the start of the page.
  const { board } = await openBoardAt('/?shortlist=1,2,3&shortlistOnly=true')
  fireEvent.click(within(board).getByRole('button', { name: 'Ben Bat' }))
  pin(board, 'Ben Bat').focus()

  // Enter or Space on a button clicks it.
  fireEvent.click(pin(board, 'Ben Bat'))

  expect(hitters(board)).toEqual(['Ana Ace', 'Cy Mask'])
  expect(playerCardHitter()).toBe('Cy Mask')
  expect(document.activeElement).toBe(pin(board, 'Cy Mask'))

  // From the last, to the one before it.
  fireEvent.click(pin(board, 'Cy Mask'))

  expect(playerCardHitter()).toBe('Ana Ace')
  expect(document.activeElement).toBe(pin(board, 'Ana Ace'))

  // From the only one, to what's left the board empty.
  fireEvent.click(pin(board, 'Ana Ace'))

  expect(hitters(board)).toEqual([])
  expect(document.activeElement).toBe(shortlistTab())
})

test("on the Shortlist tab, unpinning from the player card moves it to the next pinned hitter, with focus on its pin", async () => {
  const { board } = await openBoardAt('/?shortlist=1,2,3&shortlistOnly=true')
  fireEvent.click(within(board).getByRole('button', { name: 'Ben Bat' }))
  cardPin('Ben Bat').focus()

  fireEvent.click(cardPin('Ben Bat'))

  expect(hitters(board)).toEqual(['Ana Ace', 'Cy Mask'])
  expect(playerCardHitter()).toBe('Cy Mask')
  expect(document.activeElement).toBe(cardPin('Cy Mask'))

  // From the last, to the one before it.
  fireEvent.click(cardPin('Cy Mask'))

  expect(playerCardHitter()).toBe('Ana Ace')
  expect(document.activeElement).toBe(cardPin('Ana Ace'))

  // From the only one: the card goes, and focus moves to what's left the board empty.
  fireEvent.click(cardPin('Ana Ace'))

  expect(screen.queryByRole('region', { name: 'Player card' })).toBeNull()
  expect(document.activeElement).toBe(shortlistTab())
})

/** The player card's pin, for the hitter named `name`. */
function cardPin(name: string) {
  return within(playerCard()).getByRole('button', { name: `Pin ${name}` })
}

/** The hitter the player card shows. */
function playerCardHitter() {
  return within(playerCard()).getByRole('heading', { level: 2 }).textContent
}

/** The tab on the board's title bar that lists the shortlist. */
function shortlistTab() {
  return screen.getByRole<HTMLInputElement>('radio', { name: /^Shortlist \(/ })
}


/** The hitters `board` lists, in order. */
function hitters(board: HTMLElement) {
  return rowsOf(board).map((row) => row.Hitter)
}

/** Chooses `position`, or All, on the board's position toolbar. Each option names its count. */
function choosePosition(position: string) {
  const toolbar = screen.getByRole('group', { name: 'Position' })
  fireEvent.click(within(toolbar).getByRole('radio', { name: new RegExp(`^${position} \\(`) }))
}

/** The parameters in `url`, a link to the board, as text. */
function linkParams(url: string) {
  return Object.fromEntries(new URL(url, 'https://board.example').searchParams)
}

/** The pins on `board` that Tab can reach, by name. A tabindex of -1 takes one out of the order. */
function pinsInTabOrder(board: HTMLElement) {
  return within(board)
    .getAllByRole('button', { name: /^Pin / })
    .filter((button) => button.tabIndex >= 0)
    .map((button) => button.getAttribute('aria-label'))
}

/** The player card. */
function playerCard() {
  return screen.getByRole('region', { name: 'Player card' })
}

/** The pin control on `board` for the hitter named `name`. */
function pin(board: HTMLElement, name: string) {
  return within(board).getByRole('button', { name: `Pin ${name}` })
}

/** Renders the app at `path`, a link to the board, and returns the board and the page's URL as
 * it stands. */
async function openBoardAt(path: string) {
  const { url } = renderRoute(path, SAMPLE)
  return { board: await screen.findByRole('table', { name: 'Hitters, 2027 projection' }), url }
}
