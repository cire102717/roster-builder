/** Seam 4: the methodology page, rendered whole from a sample snapshot. */

import { fireEvent, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import type { Snapshot } from '../src/snapshot/snapshot.gen.ts'
import { renderRoute, rowsOf } from './routes.tsx'

// A backtest as the pipeline writes it. The methodology page doesn't show hitters or the
// league context, so they're left out.
const SAMPLE: Snapshot = {
  schema_version: 6,
  built_at: '2026-12-10T12:00:00Z',
  season: 2026,
  league: [],
  hitters: [],
  backtest: {
    season: 2026,
    min_pa: 250,
    hitters_scored: 280,
    left_out: { no_seasons_before: 20, no_last_season: 3 },
    marcel: 0.0301,
    marcel_as_published: 0.0299,
    last_season_repeated: 0.0455,
    three_season_average: 0.041,
  },
}

test("the methodology page shows the backtest's error for Marcel and each baseline", async () => {
  await openMethodology(SAMPLE)

  // Errors are in wOBA, so they're written as wOBA is, without the leading zero.
  const table = screen.getByRole('table', { name: 'Backtest: 2026 projected from 2023–25' })
  expect(rowsOf(table)).toEqual([
    { Projection: 'Marcel', Error: '.0301' },
    { Projection: '2025 repeated', Error: '.0455' },
    { Projection: '2023–25 average', Error: '.0410' },
  ])
})

test("the methodology page says how much lower Marcel's error is than each baseline's", async () => {
  await openMethodology(SAMPLE)

  // 1 - .0301 / .0455 = 34%, and 1 - .0301 / .0410 = 27%.
  expect(screen.getByRole('main').textContent).toContain(
    "Marcel's error is 34% lower than 2025 repeated's, and 27% lower than the 2023–25 average's.",
  )
})

test('the methodology page says which hitters the backtest scores and which it leaves out', async () => {
  await openMethodology(SAMPLE)

  expect(screen.getByRole('main').textContent).toContain(
    'It scores the 280 hitters with at least 250 PA in 2026 whom every method can project, each ' +
      'weighted by their 2026 PA. Left out, though they had at least 250 PA: 20 with no season in ' +
      '2023–25, and 3 with none in 2025.',
  )
})

test("the methodology page gives the error of Marcel as published, beside the board's departure from it", async () => {
  await openMethodology(SAMPLE)

  // The board takes 2026's league from Savant's batting file, and the backtest takes
  // 2025's from it in the same way.
  expect(screen.getByRole('main').textContent).toContain(
    "With 2025's league from Lahman, as published, Marcel's error would be .0299 rather than .0301.",
  )
})

test('the methodology page says so when the backtest scored no hitters', async () => {
  // CI's backtest gate fails a snapshot like this, so it never ships.
  await openMethodology({ ...SAMPLE, backtest: null })

  expect(screen.queryByRole('table')).toBeNull()
  const page = screen.getByRole('main').textContent
  expect(page).toContain("The backtest scored no hitters, so Marcel hasn't been tested.")
  // The departure from Marcel as published is the board's, so it's stated all the same.
  expect(page).toContain("2026's league is everyone in Savant's batting file instead.")
})

test('the site navigation leads from the board to the methodology page and back', async () => {
  renderRoute('/', SAMPLE)
  const navigation = await screen.findByRole('navigation', { name: 'Site' })
  expect(within(navigation).getByRole('link', { name: 'Board' }).getAttribute('aria-current')).toBe('page')

  fireEvent.click(within(navigation).getByRole('link', { name: 'Methodology' }))

  await screen.findByRole('heading', { level: 1, name: 'Methodology' })
  expect(within(navigation).getByRole('link', { name: 'Methodology' }).getAttribute('aria-current')).toBe('page')
  expect(within(navigation).getByRole('link', { name: 'Board' }).getAttribute('aria-current')).toBeNull()

  fireEvent.click(within(navigation).getByRole('link', { name: 'Board' }))

  await screen.findByRole('heading', { level: 1, name: 'Acquisition board' })
})

/** Renders the app at the methodology page's URL, and waits for the page. */
function openMethodology(snapshot: Snapshot) {
  renderRoute('/methodology', snapshot)
  return screen.findByRole('heading', { level: 1, name: 'Methodology' })
}
