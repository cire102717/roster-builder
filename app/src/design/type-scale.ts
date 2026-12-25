/** The typeface every page is set in, self-hosted beside its license in public/fonts/. */
export const TYPEFACE = {
  name: 'Public Sans',
  license: 'SIL Open Font License 1.1',
  source: 'uswds/public-sans v2.001',
  fallback: 'system-ui, sans-serif',
  licenseFile: 'OFL.txt',
  weights: [
    { weight: 400, name: 'Regular', utility: 'font-normal', file: 'PublicSans-Regular.woff2' },
    { weight: 600, name: 'SemiBold', utility: 'font-semibold', file: 'PublicSans-SemiBold.woff2' },
    { weight: 800, name: 'ExtraBold', utility: 'font-extrabold', file: 'PublicSans-ExtraBold.woff2' },
  ],
} as const

/** The type scale: each role, and the utility in styles.css that sets its size and
 * weight. styles.css applies them to the elements that play each role. */
export const TYPE_SCALE = [
  { role: 'Large figures', utility: 'type-figure' },
  { role: 'Page title', utility: 'type-title' },
  { role: 'Section heading', utility: 'type-section' },
  { role: 'Subheading', utility: 'type-subsection' },
  { role: 'Body', utility: 'type-body' },
  { role: 'Tables, captions, source lines and the footer', utility: 'type-small' },
  { role: 'Badges and figure labels', utility: 'type-label' },
  { role: "The board's table and a Brief's facts, printed", utility: 'type-print-table' },
]
