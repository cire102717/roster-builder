/** Seam 4: what the board prints in place of its filters, which a printout leaves out (#89). The
 * print stylesheet itself is checked in a browser, by the smoke tests (smoke/print.spec.ts). */

import { screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { renderRoute, SNAPSHOT_WITHOUT_DATA } from './routes.tsx'

// The fake club's payroll room is $42.5M. The snapshot's latest season is 2026, so the board
// projects 2027.
test.each([
  ['/', 'Listing the pool, with no filters.'],
  ['/?all=true', 'Listing all hitters, with no filters.'],
  ['/?position=C', 'Listing the pool, filtered to: C.'],
  ['/?need=true', 'Listing the pool, filtered to: at a positional need.'],
  ['/?flagged=1', 'Listing the pool, filtered to: upside flag.'],
  ['/?minAge=25&maxAge=30', 'Listing the pool, filtered to: ages 25 to 30 in 2027.'],
  ['/?minAge=25', 'Listing the pool, filtered to: age 25 or older in 2027.'],
  ['/?maxAge=30', 'Listing the pool, filtered to: age 30 or younger in 2027.'],
  ['/?minPa=300', 'Listing the pool, filtered to: at least 300 PA in 2026.'],
  ['/?contract=free-agent', 'Listing the pool, filtered to: free agents.'],
  ['/?contract=under-contract', 'Listing the pool, filtered to: hitters under contract.'],
  ['/?market=true', 'Listing the pool, filtered to: free agents & in trade talks.'],
  // The Status control's In trade talks (#181).
  ['/?contract=under-contract&market=true', 'Listing the pool, filtered to: in trade talks.'],
  ['/?fits=true', 'Listing the pool, filtered to: fits payroll room ($42.5M).'],
  // Payroll room in use, rather than its default.
  ['/?fits=true&payroll=50', 'Listing the pool, filtered to: fits payroll room ($50.0M).'],
  // The shortlist is a list of its own (#181), with or without all hitters.
  ['/?shortlistOnly=true', 'Listing the shortlist, with no filters.'],
  ['/?q=soto', 'Listing the pool, filtered to: names matching "soto".'],
  // Every filter at once, each in its place.
  [
    '/?all=true&q=soto&position=C&need=true&flagged=1&minAge=25&maxAge=30&minPa=300&contract=free-agent&market=true&fits=true&shortlistOnly=true',
    'Listing the shortlist, filtered to: C; at a positional need; upside flag; ages 25 to 30 in 2027; at least 300 PA in 2026; ' +
      'free agents; free agents & in trade talks; fits payroll room ($42.5M); names matching "soto".',
  ],
])('printed, the board at %s names the filters it lists by, which its controls showed on screen', async (path, listing) => {
  renderRoute(path, SNAPSHOT_WITHOUT_DATA)

  expect((await screen.findByText(/^Listing /)).textContent).toBe(listing)
})
