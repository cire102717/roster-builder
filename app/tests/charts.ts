/** Reading a trend chart as a sighted reader sees it: its axis labels, and where it draws each point. Shared by the
 * trend chart's own tests and the comparison's, which draws several. */

/** The chart's axis labels, as a sighted reader reads them: the wOBA axis, bottom to top, then the seasons. Each is
 * placed along its axis. */
export function labelsOf(chart: HTMLElement) {
  return placedLabels(chart).map((label) => label.textContent)
}

/** Each of the chart's axis labels with where it's placed along its axis. */
export function labelsAndPlaces(chart: HTMLElement) {
  return placedLabels(chart).map((label) => [label.textContent, label.style.top, label.style.left])
}

/** The chart's axis labels: the text beside and under its plot that's placed along an axis. */
function placedLabels(chart: HTMLElement) {
  return [...chart.querySelectorAll<HTMLElement>('span')].filter((label) => label.style.top || label.style.left)
}

/** Where the chart draws the point that reads `value` when hovered. */
export function placeOf(chart: HTMLElement, value: string) {
  const point = [...chart.querySelectorAll('circle')].find((circle) => circle.querySelector('title')?.textContent === value)
  return point && [point.getAttribute('cx'), point.getAttribute('cy')]
}
