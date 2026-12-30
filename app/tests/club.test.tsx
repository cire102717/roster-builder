/** Seam 4: the frame every page shares, rendered for a club from its club profile. */

import { cleanup, screen } from '@testing-library/react'
import { plans, pool, profile } from 'virtual:club'
import { expect, expectTypeOf, test } from 'vitest'
import { type ClubPlans, type ClubProfile, deploymentPlans, type Pool } from '../src/club.ts'
import { committedClubs } from './committed-clubs.ts'
import { FAKE_CLUB } from './fake-club.ts'
import { FAKE_POOL } from './fake-pool.ts'
import { renderRoute, SNAPSHOT_WITHOUT_DATA } from './routes.tsx'
import { sourceFiles } from './source.ts'

test('the club module gives the club as a club profile, its pool as a pool, and plans as null by default in tests', () => {
  // Checked by `pnpm typecheck`: an untyped module would let the app read any field.
  expectTypeOf(profile).not.toBeAny()
  expectTypeOf(profile).toEqualTypeOf<ClubProfile>()
  expectTypeOf(pool).not.toBeAny()
  expectTypeOf(pool).toEqualTypeOf<Pool>()
  expectTypeOf(plans).not.toBeAny()
  expectTypeOf(plans).toEqualTypeOf<ClubPlans | null>()
  expectTypeOf(deploymentPlans).toEqualTypeOf<ClubPlans | null>()
  expect(profile).toEqual(FAKE_CLUB)
  expect(pool).toEqual(FAKE_POOL)
  expect(plans).toBeNull()
  expect(deploymentPlans).toBeNull()
})

test('the header names the club, in text, with no logo', async () => {
  renderRoute('/', SNAPSHOT_WITHOUT_DATA, FAKE_CLUB)

  const header = await screen.findByRole('banner')
  expect(header.textContent).toContain('Riverton Otters')
  expect(header.querySelectorAll('img, svg, picture, [role="img"]')).toHaveLength(0)
})

test('the footer says the site is not affiliated with MLB or the club', async () => {
  renderRoute('/methodology', SNAPSHOT_WITHOUT_DATA, FAKE_CLUB)

  const footer = await screen.findByRole('contentinfo')
  expect(footer.textContent).toContain('Non-commercial; not affiliated with MLB or the Riverton Otters.')
})

test("switching clubs changes the frame's name and colors", async () => {
  for (const club of [...committedClubs(), FAKE_CLUB]) {
    renderRoute('/', SNAPSHOT_WITHOUT_DATA, club)

    expect((await screen.findByRole('banner')).textContent).toContain(club.name)
    expect(frameColors()).toEqual({
      '--club': club.colors.primary,
      '--club-foreground': club.colors.on_primary,
      '--club-accent': club.colors.accent,
    })
    cleanup()
  }
})

// Every committed club, as anything hard-coded would name it: in full, by any word of its
// name, such as its city or nickname, by its abbreviation, or by one of its colors. White is
// everyone's.
const COMMITTED_CLUB_MENTIONS = committedClubs()
  .flatMap((club) => [
    club.name,
    ...club.name.split(' '),
    club.abbreviation,
    ...Object.values(club.colors).filter((color) => color.toUpperCase() !== '#FFFFFF'),
  ])
  .map((mention) => new RegExp(`(?<![\\w#])${mention}(?!\\w)`, 'i'))

const PAGES = ['/', '/methodology', '/sources', '/design', '/connector']

test.each(PAGES)("%s shows nothing of any committed club when it's served for the fake one", async (path) => {
  renderRoute(path, SNAPSHOT_WITHOUT_DATA, FAKE_CLUB, FAKE_POOL, null, true)
  await screen.findByRole('heading', { level: 1 })

  const page = document.documentElement.outerHTML
  expect(COMMITTED_CLUB_MENTIONS.filter((mention) => mention.test(page)).map(String)).toEqual([])
})

test("a club's profile is the only place it's defined, and the design tokens the only place a color is", () => {
  // The pages above can't show a color written in a stylesheet, because jsdom doesn't load
  // one. So the app's own source mustn't name a committed club or write a color anywhere else.
  const COLOR = /#[0-9a-f]{6}\b|#[0-9a-f]{3}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch)\(/i
  const found = sourceFiles()
    .filter(({ path }) => !path.endsWith('design/tokens.ts'))
    .flatMap(({ path, text }) =>
      text.split('\n').flatMap((line, i) => {
        const named = COMMITTED_CLUB_MENTIONS.some((mention) => mention.test(line))
        return named || COLOR.test(line) ? [`${path}:${i + 1}: ${line.trim()}`] : []
      }),
    )
  expect(found).toEqual([])
})

/** The colors the page gives its frame: the CSS variables the stylesheet paints the
 * header, footer and focus rings with. jsdom doesn't load the stylesheet itself. */
function frameColors() {
  const page = getComputedStyle(document.documentElement)
  const names = ['--club', '--club-foreground', '--club-accent']
  return Object.fromEntries(names.map((name) => [name, page.getPropertyValue(name).trim()]))
}
