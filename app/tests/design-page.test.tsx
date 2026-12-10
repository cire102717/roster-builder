/** Seam 4: the /design style guide, rendered whole for a fake club. */

import { cleanup, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { committedClub } from '../src/club.ts'
import type { Snapshot } from '../src/snapshot/snapshot.gen.ts'
import { FAKE_CLUB, renderRoute, rowsOf } from './routes.tsx'

// The style guide doesn't show hitters, the league or the backtest, so they're left out.
const SAMPLE: Snapshot = {
  schema_version: 8,
  built_at: '2026-12-10T12:00:00Z',
  season: 2026,
  league: [],
  war_inputs: {
    runs_per_nine_innings: 4.544,
    runs_per_win: 9.82,
    full_season_pa: 690.5,
    full_season_outs: 4374,
    fielding_regression_outs: 10935,
    baserunning_regression_pa: 1200,
    replacement_runs_per_600_pa: 20,
    positional_adjustments: [],
  },
  hitters: [],
  backtest: null,
}

test('the design page lists every color token, with the club its colors come from', async () => {
  await openDesign()

  const tokens = rowsOf(screen.getByRole('table', { name: 'Color tokens' }))
  expect(tokens.map((token) => token.Token)).toEqual([
    '--background', '--foreground', '--muted', '--muted-foreground', '--border', '--input',
    '--caution', '--caution-foreground', '--club', '--club-foreground', '--club-accent',
    '--primary', '--primary-foreground', '--ring', '--data-1', '--data-2', '--data-3', '--data-4',
  ])
  // The fake club's colors, from its profile.
  expect(tokens).toContainEqual({ Token: '--club', Value: '#0B5149', Use: "The club's color: the header and footer" })
  expect(tokens).toContainEqual({ Token: '--ring', Value: '#B4400B', Use: 'Focus rings on the page: the club accent' })
  expect(tokens).toContainEqual({ Token: '--background', Value: '#FFFFFF', Use: 'The page' })
})

test('the design page shows the contrast of every color in use against what it sits on', async () => {
  await openDesign()

  // Rounded down, so a ratio is never shown as passing when it doesn't. Text needs 4.5:1;
  // what isn't text, such as a focus ring or a chart mark, 3:1. Text is shown as a sample.
  const pairs = rowsOf(screen.getByRole('table', { name: 'Contrast' }))
  expect(pairs).toEqual([
    { Pair: 'foreground on background', Sample: 'Aa', Contrast: '17.40:1', 'AA needs': '4.5:1' },
    { Pair: 'muted-foreground on background', Sample: 'Aa', Contrast: '7.72:1', 'AA needs': '4.5:1' },
    { Pair: 'foreground on muted', Sample: 'Aa', Contrast: '15.83:1', 'AA needs': '4.5:1' },
    { Pair: 'muted-foreground on muted', Sample: 'Aa', Contrast: '7.03:1', 'AA needs': '4.5:1' },
    { Pair: 'primary on background', Sample: 'Aa', Contrast: '9.18:1', 'AA needs': '4.5:1' },
    { Pair: 'club-foreground on club', Sample: 'Aa', Contrast: '9.18:1', 'AA needs': '4.5:1' },
    { Pair: 'caution-foreground on caution', Sample: 'Aa', Contrast: '8.14:1', 'AA needs': '4.5:1' },
    { Pair: 'ring on background', Sample: '', Contrast: '5.70:1', 'AA needs': '3:1' },
    { Pair: 'input on background', Sample: '', Contrast: '4.83:1', 'AA needs': '3:1' },
    { Pair: 'data-1 on background', Sample: '', Contrast: '5.18:1', 'AA needs': '3:1' },
    { Pair: 'data-2 on background', Sample: '', Contrast: '3.86:1', 'AA needs': '3:1' },
    { Pair: 'data-3 on background', Sample: '', Contrast: '3.42:1', 'AA needs': '3:1' },
    { Pair: 'data-4 on background', Sample: '', Contrast: '3.06:1', 'AA needs': '3:1' },
  ])
})

test('the design page shows the type scale, each role with the utility that sets it', async () => {
  await openDesign()

  const scale = screen.getByRole('list', { name: 'Type scale' })
  expect(within(scale).getAllByRole('listitem').map((role) => role.textContent)).toEqual([
    'Page title · type-title',
    'Section heading · type-section',
    'Subheading · type-subsection',
    'Body · type-body',
    'Tables, captions and the footer · type-small',
    'Badges · type-label',
  ])
})

test('the design page shows each component in use', async () => {
  await openDesign()

  const components = screen.getByRole('region', { name: 'Components' })
  expect(within(components).getAllByRole('button').map((button) => button.textContent)).toEqual([
    'Primary',
    'Outline',
    'Ghost',
    'Link',
  ])
  expect(within(components).getByText('Low')).toBeTruthy()
  expect(rowsOf(within(components).getByRole('table', { name: 'A table, as the board sets one' }))).toEqual([
    { Hitter: 'A hitter', PA: '600', wOBA: '.340' },
  ])
  expect(within(components).getByRole('link', { name: 'A link to the methodology page' }).getAttribute('href'))
    .toBe('/methodology')
})

test('the design page shows the data palette, the same whatever the club', async () => {
  for (const club of [FAKE_CLUB, committedClub]) {
    await openDesign(club)

    // Okabe and Ito's palette for color-blind readers, less the colors too light for a
    // white page.
    expect(rowsOf(screen.getByRole('table', { name: 'Data palette' }))).toEqual([
      { Color: 'data-1', Value: '#0072B2', Use: 'Blue: the first series' },
      { Color: 'data-2', Value: '#D55E00', Use: 'Vermillion: the second series' },
      { Color: 'data-3', Value: '#009E73', Use: 'Bluish green: the third series' },
      { Color: 'data-4', Value: '#CC79A7', Use: 'Reddish purple: the fourth series' },
    ])
    cleanup()
  }
})

test("every page's footer links to the design page", async () => {
  renderRoute('/', SAMPLE)

  const footer = await screen.findByRole('contentinfo')
  expect(within(footer).getByRole('link', { name: 'Design system' }).getAttribute('href')).toBe('/design')
})

function openDesign(club = FAKE_CLUB) {
  renderRoute('/design', SAMPLE, club)
  return screen.findByRole('heading', { level: 1, name: 'Design system' })
}
