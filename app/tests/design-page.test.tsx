/** Seam 4: the /design style guide, rendered whole for a fake club. */

import { cleanup, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { committedClub } from '../src/club.ts'
import { FAKE_CLUB } from './fake-club.ts'
import { renderRoute, rowsOf, SNAPSHOT_WITHOUT_DATA } from './routes.tsx'

test('the design page lists every color token, with the club its colors come from', async () => {
  await openDesign()

  const tokens = rowsOf(screen.getByRole('table', { name: 'Color tokens' }))
  expect(tokens.map((token) => token.Token)).toEqual([
    '--background', '--foreground', '--muted', '--muted-foreground', '--border', '--input',
    '--caution', '--caution-foreground', '--club', '--club-foreground', '--club-accent',
    '--primary', '--primary-foreground', '--ring',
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
    { Pair: 'primary-foreground on primary', Sample: 'Aa', Contrast: '9.18:1', 'AA needs': '4.5:1' },
    { Pair: 'club-foreground on club', Sample: 'Aa', Contrast: '9.18:1', 'AA needs': '4.5:1' },
    { Pair: 'caution-foreground on caution', Sample: 'Aa', Contrast: '8.14:1', 'AA needs': '4.5:1' },
    { Pair: 'ring on background', Sample: '', Contrast: '5.70:1', 'AA needs': '3:1' },
    { Pair: 'ring on muted', Sample: '', Contrast: '5.19:1', 'AA needs': '3:1' },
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

    // The four colors of Okabe and Ito's palette for color-blind readers that stand out
    // at least 3:1 on a white page, black aside.
    expect(rowsOf(screen.getByRole('table', { name: 'Data palette' }))).toEqual([
      { Token: '--data-1', Value: '#0072B2', Use: 'Blue: the first series' },
      { Token: '--data-2', Value: '#D55E00', Use: 'Vermillion: the second series' },
      { Token: '--data-3', Value: '#009E73', Use: 'Bluish green: the third series' },
      { Token: '--data-4', Value: '#CC79A7', Use: 'Reddish purple: the fourth series' },
    ])
    cleanup()
  }
})

function openDesign(club = FAKE_CLUB) {
  renderRoute('/design', SNAPSHOT_WITHOUT_DATA, club)
  return screen.findByRole('heading', { level: 1, name: 'Design system' })
}
