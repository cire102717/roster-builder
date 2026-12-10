/** Seam 4: the frame every page shares, rendered for a club from its club profile. */

import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { cleanup, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { committedClub } from '../src/club.ts'
import type { Snapshot } from '../src/snapshot/snapshot.gen.ts'
import { FAKE_CLUB, renderRoute } from './routes.tsx'

// The frame doesn't show hitters, the league or the backtest, so they're left out.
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

test('the header names the club, in text, with no logo', async () => {
  renderRoute('/', SAMPLE, FAKE_CLUB)

  const header = await screen.findByRole('banner')
  expect(header.textContent).toContain('Riverton Otters')
  expect(header.querySelectorAll('img, svg, picture, [role="img"]')).toHaveLength(0)
})

test('the footer says the site is not affiliated with MLB or the club', async () => {
  renderRoute('/methodology', SAMPLE, FAKE_CLUB)

  const footer = await screen.findByRole('contentinfo')
  expect(footer.textContent).toContain('Non-commercial; not affiliated with MLB or the Riverton Otters.')
})

test("switching clubs changes the frame's name and colors", async () => {
  for (const club of [committedClub, FAKE_CLUB]) {
    renderRoute('/', SAMPLE, club)

    expect((await screen.findByRole('banner')).textContent).toContain(club.name)
    expect(frameColors()).toEqual({
      '--club': club.colors.primary,
      '--club-foreground': club.colors.on_primary,
      '--club-accent': club.colors.accent,
    })
    cleanup()
  }
})

// The real club, as anything hard-coded would name it: in full, by its nickname, or by
// one of its colors.
const REAL_CLUB = [
  committedClub.name,
  committedClub.name.split(' ').at(-1)!,
  ...Object.values(committedClub.colors).filter((color) => color.toUpperCase() !== '#FFFFFF'),
]

test.each(['/', '/methodology', '/design'])("%s shows nothing of the real club when it's served for another", async (path) => {
  renderRoute(path, SAMPLE, FAKE_CLUB)
  await screen.findByRole('heading', { level: 1 })

  const page = document.documentElement.outerHTML.toUpperCase()
  expect(REAL_CLUB.filter((mention) => page.includes(mention.toUpperCase()))).toEqual([])
})

test('the club profile is the only place the club is defined, and the design tokens the only place a color is', () => {
  // jsdom doesn't load stylesheets, so the pages above can't show a color written in one.
  // The app's own source shouldn't name the club or write a color anywhere else.
  const COLOR = /#[0-9a-f]{6}\b|#[0-9a-f]{3}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch)\(/i
  const found = sourceFiles('src')
    .filter((file) => !file.endsWith('.gen.ts') && file !== join('src', 'design', 'tokens.ts'))
    .flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .flatMap((line, i) => {
          const club = REAL_CLUB.some((mention) => line.toUpperCase().includes(mention.toUpperCase()))
          return club || COLOR.test(line) ? [`${file}:${i + 1}: ${line.trim()}`] : []
        }),
    )
  expect(found).toEqual([])
})

/** Every file under `directory`, relative to the app. */
function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative('.', join(entry.parentPath, entry.name)))
}

/** The colors the page gives its frame: the CSS variables the stylesheet paints the
 * header, footer and focus rings with. jsdom doesn't load the stylesheet itself. */
function frameColors() {
  const page = getComputedStyle(document.documentElement)
  const names = ['--club', '--club-foreground', '--club-accent']
  return Object.fromEntries(names.map((name) => [name, page.getPropertyValue(name).trim()]))
}
