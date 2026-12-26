/** Seam 4: the /design style guide, rendered whole for a fake club, and for every committed club
 * where a club's colors show or mustn't. */

import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { committedClubs } from './committed-clubs.ts'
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

test("the design page lists each club's colors as its club tokens", async () => {
  for (const club of [FAKE_CLUB, ...committedClubs()]) {
    await openDesign(club)

    const rows = rowsOf(screen.getByRole('table', { name: 'Color tokens' }))
    expect(Object.fromEntries(rows.map((token) => [token.Token, token.Value]))).toMatchObject({
      '--club': club.colors.primary,
      '--club-foreground': club.colors.on_primary,
      '--club-accent': club.colors.accent,
      '--primary': club.colors.primary,
      '--primary-foreground': club.colors.on_primary,
      '--ring': club.colors.accent,
    })
    cleanup()
  }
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
    // The chosen list tab's underline (#181).
    { Pair: 'primary on background', Sample: '', Contrast: '9.18:1', 'AA needs': '3:1' },
    { Pair: 'club-foreground on club', Sample: 'Aa', Contrast: '9.18:1', 'AA needs': '4.5:1' },
    { Pair: 'caution-foreground on caution', Sample: 'Aa', Contrast: '8.14:1', 'AA needs': '4.5:1' },
    // Printed, without its fill: a badge's text and outline, and the link notice's, on the paper.
    { Pair: 'caution-foreground on background', Sample: 'Aa', Contrast: '9.07:1', 'AA needs': '4.5:1' },
    // A pressed toggle, the other way round from the page.
    { Pair: 'background on foreground', Sample: 'Aa', Contrast: '17.40:1', 'AA needs': '4.5:1' },
    { Pair: 'ring on background', Sample: '', Contrast: '5.70:1', 'AA needs': '3:1' },
    { Pair: 'ring on muted', Sample: '', Contrast: '5.19:1', 'AA needs': '3:1' },
    // The same accent as the ring, beside the changed assumptions, and printed, without their fill.
    { Pair: 'club-accent on muted', Sample: '', Contrast: '5.19:1', 'AA needs': '3:1' },
    { Pair: 'club-accent on background', Sample: '', Contrast: '5.70:1', 'AA needs': '3:1' },
    { Pair: 'input on background', Sample: '', Contrast: '4.83:1', 'AA needs': '3:1' },
    // The access prompt's passphrase box on its muted card (#196).
    { Pair: 'input on muted', Sample: '', Contrast: '4.39:1', 'AA needs': '3:1' },
    // Highlighted board row's percentile bar track and neutral badge pill on the club's primary fill.
    { Pair: 'background on primary', Sample: '', Contrast: '9.18:1', 'AA needs': '3:1' },
    { Pair: 'muted on primary', Sample: '', Contrast: '8.35:1', 'AA needs': '3:1' },
    { Pair: 'data-1 on background', Sample: '', Contrast: '5.18:1', 'AA needs': '3:1' },
    { Pair: 'data-2 on background', Sample: '', Contrast: '3.86:1', 'AA needs': '3:1' },
    { Pair: 'data-3 on background', Sample: '', Contrast: '3.42:1', 'AA needs': '3:1' },
    { Pair: 'data-4 on background', Sample: '', Contrast: '3.06:1', 'AA needs': '3:1' },
    // A percentile bar's fill and its marker's ring, on the page and the highlighted row's white
    // track, and on a normal board row's muted track.
    { Pair: 'percentile-1 on background', Sample: '', Contrast: '5.18:1', 'AA needs': '3:1' },
    { Pair: 'percentile-2 on background', Sample: '', Contrast: '5.07:1', 'AA needs': '3:1' },
    { Pair: 'percentile-3 on background', Sample: '', Contrast: '5.02:1', 'AA needs': '3:1' },
    { Pair: 'percentile-4 on background', Sample: '', Contrast: '4.93:1', 'AA needs': '3:1' },
    { Pair: 'percentile-5 on background', Sample: '', Contrast: '4.83:1', 'AA needs': '3:1' },
    { Pair: 'percentile-6 on background', Sample: '', Contrast: '4.55:1', 'AA needs': '3:1' },
    { Pair: 'percentile-7 on background', Sample: '', Contrast: '4.29:1', 'AA needs': '3:1' },
    { Pair: 'percentile-8 on background', Sample: '', Contrast: '4.09:1', 'AA needs': '3:1' },
    { Pair: 'percentile-9 on background', Sample: '', Contrast: '3.86:1', 'AA needs': '3:1' },
    { Pair: 'percentile-1 on muted', Sample: '', Contrast: '4.71:1', 'AA needs': '3:1' },
    { Pair: 'percentile-2 on muted', Sample: '', Contrast: '4.61:1', 'AA needs': '3:1' },
    { Pair: 'percentile-3 on muted', Sample: '', Contrast: '4.57:1', 'AA needs': '3:1' },
    { Pair: 'percentile-4 on muted', Sample: '', Contrast: '4.48:1', 'AA needs': '3:1' },
    { Pair: 'percentile-5 on muted', Sample: '', Contrast: '4.39:1', 'AA needs': '3:1' },
    { Pair: 'percentile-6 on muted', Sample: '', Contrast: '4.14:1', 'AA needs': '3:1' },
    { Pair: 'percentile-7 on muted', Sample: '', Contrast: '3.90:1', 'AA needs': '3:1' },
    { Pair: 'percentile-8 on muted', Sample: '', Contrast: '3.72:1', 'AA needs': '3:1' },
    { Pair: 'percentile-9 on muted', Sample: '', Contrast: '3.51:1', 'AA needs': '3:1' },
  ])
})

test('the design page shows the typeface, its weights, tabular figures and the type scale', async () => {
  await openDesign()

  const section = screen.getByRole('region', { name: 'Type scale' })
  expect(section.textContent).toContain('Public Sans')
  expect(section.textContent).toContain('SIL Open Font License 1.1')

  const scale = within(section).getByRole('list', { name: 'Type scale' })
  expect(within(scale).getAllByRole('listitem').map((role) => role.textContent)).toEqual([
    'Large figures · type-figure',
    'Page title · type-title',
    'Section heading · type-section',
    'Subheading · type-subsection',
    'Body · type-body',
    'Tables, captions, source lines and the footer · type-small',
    'Badges and figure labels · type-label',
    "The board's table and a Brief's facts, printed · type-print-table",
  ])

  const weights = within(section).getByRole('table', { name: 'Weights' })
  expect(rowsOf(weights)).toEqual([
    { Weight: '400', Name: 'Regular', Sample: 'Aa 0123456789' },
    { Weight: '600', Name: 'SemiBold', Sample: 'Aa 0123456789' },
    { Weight: '800', Name: 'ExtraBold', Sample: 'Aa 0123456789' },
  ])

  const figures = within(section).getByRole('table', { name: 'Tabular figures' })
  expect(rowsOf(figures)).toEqual([
    { Column: 'Narrow digits', PA: '111', wOBA: '.311', 'Surplus value': '$11.1M' },
    { Column: 'Wide digits', PA: '888', wOBA: '.388', 'Surplus value': '$88.8M' },
  ])
})

test('the design page shows each component in use', async () => {
  await openDesign()

  const components = screen.getByRole('region', { name: 'Components' })
  expect(within(components).getAllByRole('button', { name: /^(?!Pin )/ }).map((button) => button.textContent)).toEqual([
    'Primary',
    'Outline',
    'Ghost',
    'Link',
  ])
  // A pin as the player card sets one, and as the board does, each unpinned and pinned.
  const pins = within(components).getAllByRole('button', { name: /^Pin / })
  expect(pins.map((pin) => [pin.getAttribute('aria-label'), pin.getAttribute('aria-pressed')])).toEqual([
    ['Pin A hitter', 'false'],
    ['Pin A pinned hitter', 'true'],
    ['Pin A hitter', 'false'],
    ['Pin A pinned hitter', 'true'],
  ])
  // The board's choices (#181): its list's tabs, a joined group, and the status line under them.
  const radios = (name: string) =>
    within(within(components).getByRole('group', { name }))
      .getAllByRole<HTMLInputElement>('radio')
      .map((radio) => [radio.labels?.[0]?.textContent, radio.checked])
  expect(radios('A list, as the board’s tabs set it')).toEqual([
    ['Targets (3)', true],
    ['All hitters (5)', false],
    ['Shortlist (1)', false],
  ])
  expect(radios('A choice, as a joined group sets it')).toEqual([
    ['All (3)', false],
    ['3B (2)', true],
    ['CF (1)', false],
  ])
  fireEvent.click(within(components).getByRole('radio', { name: 'CF (1)' }))
  expect(radios('A choice, as a joined group sets it').map(([, checked]) => checked)).toEqual([false, false, true])
  expect(
    within(components).getByText(
      'Showing 2 of 3 targets, filtered to: 3B, sorted by 2027 Projected WAR (approx.), highest first.',
    ),
  ).toBeTruthy()
  expect(within(components).getAllByText('Low')[0]!.getAttribute('data-variant')).toBe('caution')
  expect(within(components).getAllByText('Sourced')[0]!.getAttribute('data-variant')).toBe('neutral')
  const badgeRows = within(components).getByRole('table', { name: 'In trade talks badge on board rows' })
  expect(rowsOf(badgeRows)).toEqual([
    { Row: 'Normal row', Team: 'EXA In trade talks' },
    { Row: 'Highlighted row', Team: 'EXA In trade talks' },
  ])
  expect(within(badgeRows).getAllByText('In trade talks').map((badge) => badge.getAttribute('data-variant'))).toEqual([
    'neutral',
    'neutral',
  ])
  expect(within(badgeRows).getByRole('rowheader', { name: 'Highlighted row' }).closest('tr')?.className).toContain(
    'bg-primary',
  )
  expect(rowsOf(within(components).getByRole('table', { name: 'A table, as the board sets one' }))).toEqual([
    { Hitter: 'A hitter', Shortlist: '', PA: '600', wOBA: '.340' },
    { Hitter: 'A pinned hitter', Shortlist: '', PA: '550', wOBA: '.355' },
  ])
  expect(within(components).getByRole('link', { name: 'A link to the methodology page' }).getAttribute('href'))
    .toBe('/methodology')
  const figure = within(components).getByText('Payroll room for 2027', { selector: 'dt' })
  expect(figure.nextElementSibling?.textContent).toContain('$42.5M')
  expect(within(components).getByRole('link', { name: 'Sources' }).getAttribute('href')).toBe('#components')
  const guide = within(components).getByRole('table', { name: 'Needs guide rows, as the board sets them' })
  expect(within(guide).getAllByRole('rowheader').map((header) => header.textContent)).toEqual(['3B', 'CF'])
  expect(within(guide).getByRole('link', { name: '3B' }).getAttribute('href')).toBe('#components')
  expect(within(guide).getByRole('link', { name: 'CF' }).getAttribute('href')).toBe('#components')
  expect(within(guide).getAllByRole('listitem')).toHaveLength(3)
  expect(within(guide).getByText('Estimated').getAttribute('data-variant')).toBe('caution')
  expect(guide.textContent).toContain('Free agent:')
  expect(guide.textContent).toContain('In trade talks · ')
  expect(guide.textContent).toContain('+1 more in trade talks')
  expect(rowsOf(guide).find((row) => row.Position === 'CF')?.['Free agents & in trade talks']).toBe('None reported')
  const cells = within(components).getByRole('table', { name: 'Percentile cells, as the board sets them' })
  expect(rowsOf(cells)).toEqual([
    { Step: 'Step 1 (low)', Cell: '5' },
    { Step: 'Step 3', Cell: '33' },
    { Step: 'Step 5 (middle)', Cell: '50' },
    { Step: 'Step 7', Cell: '75' },
    { Step: 'Step 9 (high)', Cell: '95' },
    { Step: 'Highlighted row', Cell: '5' },
  ])
  // Player card lead specimens: surplus value (estimated, sourced, rounding note), free agent
  // (normal and below minimum), no contract on file, and doesn't play 2027 — with no links.
  const leadsHeading = within(components).getByRole('heading', { level: 3, name: 'Player card lead' })
  const leadsGrid = leadsHeading.nextElementSibling!.nextElementSibling as HTMLElement
  expect(within(leadsGrid).queryAllByRole('link')).toEqual([])
  expect(leadsGrid.textContent).toContain('Team control through 2028')
  expect(leadsGrid.textContent).toContain('Surplus value, 2027–28, in 2027 dollars')
  expect(leadsGrid.textContent).toContain('Estimated: arbitration years 2 and 3 at 60% and 80% of market value.')
  expect(leadsGrid.textContent).toContain('Guaranteed contract through 2028')
  expect(leadsGrid.textContent).toContain('In trade talks')
  expect(leadsGrid.textContent).toContain('The figures are rounded, so they may not add up exactly.')
  expect(leadsGrid.textContent).toContain('Break-even salary over 3 years, 2027–29')
  expect(leadsGrid.textContent).toContain('At break-even Break-even, Fits $42.5M payroll room')
  expect(leadsGrid.textContent).toContain('Below the minimum salary')
  expect(leadsGrid.textContent).toContain('$780,000 Break-even, Fits $42.5M payroll room')
  expect(leadsGrid.textContent).toContain('No contract on file')
  expect(leadsGrid.textContent).toContain("Doesn't play 2027: club option declined")
  // Large percentile bars specimen table, reusing the board's bar at w-37 (148px).
  const largeBars = within(components).getByRole('table', { name: 'Large percentile bars, as the player card sets them' })
  expect(rowsOf(largeBars)).toEqual([
    { Step: 'Step 1 (low)', Bar: '55th percentile' },
    { Step: 'Step 3', Bar: '3333rd percentile' },
    { Step: 'Step 5 (middle)', Bar: '5050th percentile' },
    { Step: 'Step 7', Bar: '7575th percentile' },
    { Step: 'Step 9 (high)', Bar: '9595th percentile' },
  ])
  const largeTracks = [...largeBars.querySelectorAll<HTMLElement>('[aria-hidden="true"] [style*="width"]')].map(
    (fill) => fill.parentElement!.className,
  )
  expect(largeTracks).toHaveLength(5)
  for (const track of largeTracks) expect(track).toContain('w-37')
})

test('the design page shows the data palette, the same whatever the club', async () => {
  for (const club of [FAKE_CLUB, ...committedClubs()]) {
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

test('the design page shows the percentile scale, the same whatever the club', async () => {
  for (const club of [FAKE_CLUB, ...committedClubs()]) {
    await openDesign(club)

    // Nine steps in equal bands of 0 to 100, from data-1's blue through a grey to data-2's
    // vermillion.
    const section = screen.getByRole('region', { name: 'Percentile scale' })
    expect(rowsOf(within(section).getByRole('table', { name: 'Percentile scale' }))).toEqual([
      { Token: '--percentile-1', Value: '#0072B2', Use: 'Percentiles 0 to 11, the lowest: data-1, the blue' },
      { Token: '--percentile-2', Value: '#3D72A4', Use: 'Percentiles 12 to 22' },
      { Token: '--percentile-3', Value: '#547196', Use: 'Percentiles 23 to 33' },
      { Token: '--percentile-4', Value: '#647188', Use: 'Percentiles 34 to 44' },
      { Token: '--percentile-5', Value: '#71717A', Use: 'Percentiles 45 to 55, the middle: a grey' },
      { Token: '--percentile-6', Value: '#916E62', Use: 'Percentiles 56 to 66' },
      { Token: '--percentile-7', Value: '#AB6A49', Use: 'Percentiles 67 to 77' },
      { Token: '--percentile-8', Value: '#C1642D', Use: 'Percentiles 78 to 88' },
      { Token: '--percentile-9', Value: '#D55E00', Use: 'Percentiles 89 to 100, the highest: data-2, the vermillion' },
    ])
    cleanup()
  }
})

function openDesign(club = FAKE_CLUB) {
  renderRoute('/design', SNAPSHOT_WITHOUT_DATA, club)
  return screen.findByRole('heading', { level: 1, name: 'Design system' })
}
