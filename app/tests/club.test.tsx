/** Seam 4: the frame every page shares, rendered for a club from its club profile. */

import { cleanup, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { committedClub } from '../src/club.ts'
import { FAKE_CLUB } from './fake-club.ts'
import { renderRoute, SNAPSHOT_WITHOUT_DATA } from './routes.tsx'
import { sourceFiles } from './source.ts'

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
  for (const club of [committedClub, FAKE_CLUB]) {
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

// The real club, as anything hard-coded would name it: in full, by any word of its name,
// such as its city or nickname, by its abbreviation, or by one of its colors. White is
// everyone's.
const REAL_CLUB = [
  committedClub.name,
  ...committedClub.name.split(' '),
  committedClub.abbreviation,
  ...Object.values(committedClub.colors).filter((color) => color.toUpperCase() !== '#FFFFFF'),
].map((mention) => new RegExp(`(?<![\\w#])${mention}(?!\\w)`, 'i'))

const PAGES = ['/', '/methodology', '/sources', '/design']

test.each(PAGES)("%s shows nothing of the real club when it's served for another", async (path) => {
  renderRoute(path, SNAPSHOT_WITHOUT_DATA, FAKE_CLUB)
  await screen.findByRole('heading', { level: 1 })

  const page = document.documentElement.outerHTML
  expect(REAL_CLUB.filter((mention) => mention.test(page)).map(String)).toEqual([])
})

test('the club profile is the only place the club is defined, and the design tokens the only place a color is', () => {
  // The pages above can't show a color written in a stylesheet, because jsdom doesn't load
  // one. So the app's own source mustn't name the club or write a color anywhere else.
  const COLOR = /#[0-9a-f]{6}\b|#[0-9a-f]{3}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch)\(/i
  const found = sourceFiles()
    .filter(({ path }) => !path.endsWith('design/tokens.ts'))
    .flatMap(({ path, text }) =>
      text.split('\n').flatMap((line, i) => {
        const named = REAL_CLUB.some((mention) => mention.test(line))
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
