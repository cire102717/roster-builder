/** The trend chart, rendered on its own from the scales it's given, as the comparison will draw several hitters'
 * trends side by side. */

import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { TrendChart } from '../src/components/trend-chart.tsx'
import type { Hitter } from '../src/snapshot/snapshot.gen.ts'
import { trendScales } from '../src/trend.ts'

test("two hitters' charts drawn on one set of scales share their wOBA axis, so the same wOBA sits at the same height in both", () => {
  // Both hit .340 in 2024: the slugger in an off year, the slap hitter in a career year.
  const slugger = hitter('Sal Slugger', { 2022: 0.38, 2023: 0.4, 2024: 0.34, 2025: 0.41, 2026: 0.42 }, 0.4)
  const slapper = hitter('Pat Slapper', { 2022: 0.28, 2023: 0.3, 2024: 0.34, 2025: 0.31, 2026: 0.3 }, 0.305)
  const scales = trendScales([slugger, slapper], 2026)

  render(
    <>
      <TrendChart hitter={slugger} latestSeason={2026} scales={scales} />
      <TrendChart hitter={slapper} latestSeason={2026} scales={scales} />
    </>,
  )

  const [sluggers, slappers] = screen.getAllByRole('figure')
  // From the slap hitter's lowest, .280, to the slugger's highest, .420, rounded out to ticks .050 apart.
  expect(labelsOf(sluggers!)).toEqual(['.250', '.300', '.350', '.400', '.450', '2022', '2023', '2024', '2025', '2026', '2027'])
  expect(labelsAndPlaces(slappers!)).toEqual(labelsAndPlaces(sluggers!))
  expect(placeOf(slappers!, '2024, .340')).toEqual(placeOf(sluggers!, '2024, .340'))
})

/** A hitter with a line in each of `wobas`' seasons, by its wOBA, and projected for 2027 at `projected`. Only
 * what the chart draws is filled in. */
function hitter(name: string, wobas: Record<number, number>, projected: number): Hitter {
  const counts = { g: 0, pa: 0, ab: 0, r: 0, h: 0, doubles: 0, triples: 0, hr: 0, rbi: 0, sb: 0, cs: 0, bb: 0, so: 0 }
  const rest = { ibb: 0, hbp: 0, sh: 0, sf: 0, gidp: 0 }
  return {
    mlbam_id: 1,
    lahman_id: null,
    name,
    position: 'DH',
    team: null,
    target: false,
    seasons: Object.entries(wobas).map(([season, woba]) => ({
      season: Number(season),
      source: 'lahman' as const,
      ...counts,
      ...rest,
      woba,
    })),
    projection: {
      reliability: 0.8,
      baserunning_runs_per_full_season: 0,
      fielding_runs_per_full_season: 0,
      seasons: [
        {
          season: 2027,
          age: 29,
          ...counts,
          ...rest,
          woba: projected,
          batting_runs: 0,
          baserunning_runs: 0,
          fielding_runs: 0,
          positional_runs: 0,
          replacement_runs: 0,
          war: 0,
        },
      ],
    },
  }
}

/** The chart's axis labels, as a sighted reader reads them: the wOBA axis, bottom to top, then the seasons. Each is
 * placed along its axis. */
function labelsOf(chart: HTMLElement) {
  return placedLabels(chart).map((label) => label.textContent)
}

/** Each of the chart's axis labels with where it's placed along its axis. */
function labelsAndPlaces(chart: HTMLElement) {
  return placedLabels(chart).map((label) => [label.textContent, label.style.top, label.style.left])
}

function placedLabels(chart: HTMLElement) {
  return [...chart.querySelectorAll<HTMLElement>('span')].filter((label) => label.style.top || label.style.left)
}

/** Where the chart draws the point that reads `value` when hovered. */
function placeOf(chart: HTMLElement, value: string) {
  const point = [...chart.querySelectorAll('circle')].find((circle) => circle.querySelector('title')?.textContent === value)
  return point && [point.getAttribute('cx'), point.getAttribute('cy')]
}
