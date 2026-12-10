/**
 * The design tokens: every color the interface is painted with, defined once. The root
 * route writes them into the page as CSS variables (`tokenStylesheet`), Tailwind's theme
 * in styles.css maps them to utilities, the /design page shows them, and the tests check
 * their contrast.
 */

import type { ClubProfile } from '../club.ts'

/** A named color, as the CSS variable `--{name}`. */
export interface ColorToken {
  name: string
  /** An sRGB hex color: #RRGGBB. */
  value: string
  /** What it's for. */
  use: string
}

/** A color and the surface it's used on. */
export interface ColorPair {
  color: ColorToken
  on: ColorToken
  kind: keyof typeof AA_MINIMUM
}

/** WCAG AA's minimum contrast: 4.5:1 for text (1.4.3), and 3:1 for what isn't text but
 * has to be seen, such as a focus ring, a control's edge or a chart mark (1.4.11). */
export const AA_MINIMUM = { text: 4.5, 'non-text': 3 }

/** The colors every page is built from. They're the same for every club. */
const NEUTRAL: ColorToken[] = [
  { name: 'background', value: '#FFFFFF', use: 'The page' },
  { name: 'foreground', value: '#1A1A1A', use: 'Text' },
  { name: 'muted', value: '#F4F4F5', use: 'Quiet surfaces, such as table headers' },
  { name: 'muted-foreground', value: '#52525B', use: 'Secondary text, such as captions and notes' },
  { name: 'border', value: '#D4D4D8', use: 'Rules between rows. Decorative, so it has no contrast minimum' },
  { name: 'input', value: '#71717A', use: 'The edges of controls, such as radio buttons' },
  { name: 'caution', value: '#FEF3C7', use: 'Badges that warn, such as low reliability' },
  { name: 'caution-foreground', value: '#78350F', use: 'Text on caution' },
]

/**
 * The colors for data: chart marks and the series they stand for. They're the first four
 * colors of Okabe and Ito's palette for color-blind readers, in its order, leaving out the
 * three that fall below 3:1 on a white page (orange, sky blue and yellow). Four is enough
 * for a comparison of two to four hitters. They're the same for every club, so data never
 * takes on a club's colors.
 */
export const DATA_PALETTE: ColorToken[] = [
  { name: 'data-1', value: '#0072B2', use: 'Blue: the first series' },
  { name: 'data-2', value: '#D55E00', use: 'Vermillion: the second series' },
  { name: 'data-3', value: '#009E73', use: 'Bluish green: the third series' },
  { name: 'data-4', value: '#CC79A7', use: 'Reddish purple: the fourth series' },
]

/** Every color token, for `club`: the neutrals, the club's own colors and the roles they
 * play, then the data palette. */
export function colorTokens(club: ClubProfile): ColorToken[] {
  const { primary, on_primary, accent } = club.colors
  return [
    ...NEUTRAL,
    { name: 'club', value: primary, use: "The club's color: the header and footer" },
    { name: 'club-foreground', value: on_primary, use: 'Text and focus rings on the club color' },
    { name: 'club-accent', value: accent, use: 'The stripe under the header' },
    { name: 'primary', value: primary, use: 'Links and primary buttons: the club color' },
    { name: 'primary-foreground', value: on_primary, use: 'Text on primary' },
    { name: 'ring', value: accent, use: 'Focus rings on the page: the club accent' },
    ...DATA_PALETTE,
  ]
}

/** Each color in use, with what it sits on, for `club`. */
export function colorPairs(club: ClubProfile): ColorPair[] {
  const tokens = new Map(colorTokens(club).map((token) => [token.name, token]))
  const pair = (color: string, on: string, kind: ColorPair['kind']): ColorPair => ({
    color: tokens.get(color)!,
    on: tokens.get(on)!,
    kind,
  })
  return [
    pair('foreground', 'background', 'text'),
    pair('muted-foreground', 'background', 'text'),
    pair('foreground', 'muted', 'text'),
    pair('muted-foreground', 'muted', 'text'),
    pair('primary', 'background', 'text'),
    pair('club-foreground', 'club', 'text'),
    pair('caution-foreground', 'caution', 'text'),
    pair('ring', 'background', 'non-text'),
    pair('input', 'background', 'non-text'),
    ...DATA_PALETTE.map(({ name }) => pair(name, 'background', 'non-text')),
  ]
}

/** Every color token for `club`, as the CSS variables the stylesheet paints with. */
export function tokenStylesheet(club: ClubProfile): string {
  return `:root { ${colorTokens(club)
    .map(({ name, value }) => `--${name}: ${value};`)
    .join(' ')} }`
}

/**
 * The contrast ratio between two sRGB hex colors (#RRGGBB), from 1 to 21, by WCAG 2.2's
 * definition of relative luminance. Order doesn't matter.
 */
export function contrastRatio(a: string, b: string): number {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (lighter + 0.05) / (darker + 0.05)
}

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((channel) =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  ) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** A #RRGGBB color's red, green and blue, each from 0 to 1. */
function channels(hex: string): [number, number, number] {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)
  if (!match) {
    throw new Error(`Not a #RRGGBB color: ${hex}`)
  }
  return [match[1]!, match[2]!, match[3]!].map((pair) => parseInt(pair, 16) / 255) as [number, number, number]
}
