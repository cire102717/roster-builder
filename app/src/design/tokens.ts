/**
 * The design tokens: every color the interface is painted with, defined once. The root
 * route writes them into the page as CSS variables (`tokenStylesheet`), Tailwind's theme
 * in styles.css maps them to utilities, the /design page shows them, and the tests check
 * their contrast.
 */

import type { ClubProfile } from '../club.ts'

/** A named color, as the CSS variable `--{name}`. */
export interface ColorToken {
  name: TokenName
  /** An sRGB hex color: #RRGGBB. */
  value: string
  /** What it's for. */
  use: string
}

/** The colors every page is built from. They're the same for every club. */
const NEUTRAL = [
  { name: 'background', value: '#FFFFFF', use: 'The page' },
  { name: 'foreground', value: '#1A1A1A', use: 'Text' },
  { name: 'muted', value: '#F4F4F5', use: 'Quiet surfaces, such as table headers' },
  { name: 'muted-foreground', value: '#52525B', use: 'Secondary text, such as captions and notes' },
  { name: 'border', value: '#D4D4D8', use: 'Rules between rows. Decorative, so it has no contrast minimum' },
  { name: 'input', value: '#71717A', use: 'The edges of controls, such as radio buttons' },
  { name: 'caution', value: '#FEF3C7', use: 'Badges that warn, such as low reliability' },
  {
    name: 'caution-foreground',
    value: '#78350F',
    use: "Text on caution, and printed, where caution's fill is left off, the outline round it",
  },
] as const

/** The neutral colors, keyed by token name, for callers outside Tailwind such as middleware.ts. */
export type NeutralTokenName = (typeof NEUTRAL)[number]['name']

export function neutralColors(): Record<NeutralTokenName, string> {
  return Object.fromEntries(NEUTRAL.map(({ name, value }) => [name, value])) as Record<NeutralTokenName, string>
}

/** The tokens the club's colors fill, and which of the club profile's colors each takes. */
const CLUB = [
  { name: 'club', from: 'primary', use: "The club's color: the header and footer" },
  { name: 'club-foreground', from: 'on_primary', use: 'Text and focus rings on the club color' },
  {
    name: 'club-accent',
    from: 'accent',
    use: 'The stripe under the header, and the one beside the changed assumptions, on screen and printed',
  },
  {
    name: 'primary',
    from: 'primary',
    use: "Links, primary buttons and the board's row for the hitter on the player card: the club color",
  },
  { name: 'primary-foreground', from: 'on_primary', use: 'Text and focus rings on primary' },
  { name: 'ring', from: 'accent', use: 'Focus rings on the page: the club accent' },
] as const satisfies ReadonlyArray<{ name: string; from: keyof ClubProfile['colors']; use: string }>

/**
 * The colors for data: chart marks and the series they stand for. They're four of the
 * eight colors in Okabe and Ito's palette for color-blind readers: the four that stand out
 * at least 3:1 on a white page, leaving out black, which text uses. Four is enough for a
 * comparison of two to four hitters. They're the same for every club, so data never takes
 * on a club's colors.
 */
export const DATA_PALETTE = [
  { name: 'data-1', value: '#0072B2', use: 'Blue: the first series' },
  { name: 'data-2', value: '#D55E00', use: 'Vermillion: the second series' },
  { name: 'data-3', value: '#009E73', use: 'Bluish green: the third series' },
  { name: 'data-4', value: '#CC79A7', use: 'Reddish purple: the fourth series' },
] as const

/**
 * The percentile scale: the colors a percentile bar is drawn in, lowest first. It runs from
 * data-1's blue through a grey, in the middle, to data-2's vermillion, so low and high are
 * told apart with any color vision. The steps between are evenly spaced in CIELAB, on each
 * side of the grey. Each stands out at least 3:1 on the page, which Savant's light grey middle
 * doesn't. They're the same for every club, as the data palette is.
 */
export const PERCENTILE_SCALE = [
  { name: 'percentile-1', value: '#0072B2', use: 'Percentiles 0 to 11, the lowest: data-1, the blue' },
  { name: 'percentile-2', value: '#3D72A4', use: 'Percentiles 12 to 22' },
  { name: 'percentile-3', value: '#547196', use: 'Percentiles 23 to 33' },
  { name: 'percentile-4', value: '#647188', use: 'Percentiles 34 to 44' },
  { name: 'percentile-5', value: '#71717A', use: 'Percentiles 45 to 55, the middle: a grey' },
  { name: 'percentile-6', value: '#916E62', use: 'Percentiles 56 to 66' },
  { name: 'percentile-7', value: '#AB6A49', use: 'Percentiles 67 to 77' },
  { name: 'percentile-8', value: '#C1642D', use: 'Percentiles 78 to 88' },
  { name: 'percentile-9', value: '#D55E00', use: 'Percentiles 89 to 100, the highest: data-2, the vermillion' },
] as const

/** The step of the percentile scale `percentile`, from 0 to 100, is drawn in. The steps split
 * 0 to 100 into equal bands. */
export function percentileStep(percentile: number): ColorToken {
  const steps = PERCENTILE_SCALE.length
  return PERCENTILE_SCALE[Math.min(steps - 1, Math.floor((percentile * steps) / 100))]!
}

export type TokenName =
  | (typeof NEUTRAL)[number]['name']
  | (typeof CLUB)[number]['name']
  | (typeof DATA_PALETTE)[number]['name']
  | (typeof PERCENTILE_SCALE)[number]['name']

/** WCAG AA's minimum contrast: 4.5:1 for text (1.4.3), and 3:1 for what isn't text but
 * has to be seen, such as a focus ring, a control's edge or a chart mark (1.4.11). */
export const AA_MINIMUM = { text: 4.5, 'non-text': 3 }

/** A color, the surface it's used on, and the contrast between them. */
export interface ColorPair {
  color: ColorToken
  on: ColorToken
  kind: keyof typeof AA_MINIMUM
  ratio: number
}

/** The interface's tokens for `club`: the neutrals, then the club's colors and the roles
 * they play. The data palette and the percentile scale are separate. */
export function colorTokens(club: ClubProfile): ColorToken[] {
  return [...NEUTRAL, ...CLUB.map(({ name, from, use }) => ({ name, value: club.colors[from], use }))]
}

/** Every token for `club`: the interface's, the data palette's and the percentile scale's. */
export function allColorTokens(club: ClubProfile): ColorToken[] {
  return [...colorTokens(club), ...DATA_PALETTE, ...PERCENTILE_SCALE]
}

/** Each color in use, with what it sits on, for `club`. */
export function colorPairs(club: ClubProfile): ColorPair[] {
  const tokens = new Map(allColorTokens(club).map((token) => [token.name, token]))
  const pair = (color: TokenName, on: TokenName, kind: ColorPair['kind']): ColorPair => {
    const [foreground, background] = [tokens.get(color)!, tokens.get(on)!]
    return { color: foreground, on: background, kind, ratio: contrastRatio(foreground.value, background.value) }
  }
  return [
    pair('foreground', 'background', 'text'),
    pair('muted-foreground', 'background', 'text'),
    pair('foreground', 'muted', 'text'),
    pair('muted-foreground', 'muted', 'text'),
    pair('primary', 'background', 'text'),
    // A chosen button in a joined group, such as a position, is filled with primary: its label and
    // count sit on it, and its fill stands out from the page.
    pair('primary-foreground', 'primary', 'text'),
    // The chosen list tab, on the board's title bar, is underlined in primary.
    pair('primary', 'background', 'non-text'),
    pair('club-foreground', 'club', 'text'),
    pair('caution-foreground', 'caution', 'text'),
    // A printout leaves the caution fill off, so a badge's text and outline, and the link
    // notice's, sit on the paper.
    pair('caution-foreground', 'background', 'text'),
    // A pressed toggle, such as a pinned hitter's pin, is filled with the text color.
    pair('background', 'foreground', 'text'),
    pair('ring', 'background', 'non-text'),
    // The board's sort buttons sit in table headers.
    pair('ring', 'muted', 'non-text'),
    // The stripe that marks the changed assumptions, on their quiet surface, and printed, where
    // the surface is left off, on the paper.
    pair('club-accent', 'muted', 'non-text'),
    pair('club-accent', 'background', 'non-text'),
    pair('input', 'background', 'non-text'),
    // The access prompt's passphrase box sits on a muted card (middleware.ts).
    pair('input', 'muted', 'non-text'),
    // On the board's highlighted row (filled with primary), a percentile bar sits inside a white
    // track so every percentile step keeps at least 3:1 against what it sits on, and the neutral
    // In trade talks badge sits on a muted pill that stands out at least 3:1 against primary.
    pair('background', 'primary', 'non-text'),
    pair('muted', 'primary', 'non-text'),
    ...DATA_PALETTE.map(({ name }) => pair(name, 'background', 'non-text')),
    // A percentile bar's fill against white (the page and the highlighted row's track), and
    // against a normal row's muted track.
    ...PERCENTILE_SCALE.map(({ name }) => pair(name, 'background', 'non-text')),
    ...PERCENTILE_SCALE.map(({ name }) => pair(name, 'muted', 'non-text')),
  ]
}

/** Every token for `club`, as the CSS variables the stylesheet paints with. */
export function tokenStylesheet(club: ClubProfile): string {
  return `:root { ${allColorTokens(club).map(({ name, value }) => `--${name}: ${value};`).join(' ')} }`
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
  const [r, g, b] = linearRgb(hex)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** A #RRGGBB color's red, green and blue as linear light, each from 0 to 1: sRGB with
 * its gamma removed. */
export function linearRgb(hex: string): [number, number, number] {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)
  if (!match) {
    throw new Error(`Not a #RRGGBB color: ${hex}`)
  }
  return [match[1]!, match[2]!, match[3]!].map((pair) => {
    const channel = parseInt(pair, 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
}
