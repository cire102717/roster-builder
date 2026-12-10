/**
 * How colors look to color-blind readers, and how different two colors look: what the
 * data palette's test needs to prove it's color-blind safe.
 */

/** The three kinds of dichromacy: no working red, green or blue cones. */
export type Vision = 'protanopia' | 'deuteranopia' | 'tritanopia'

// Machado, Oliveira and Fernandes (2009), "A Physiologically-based Model for Simulation of
// Color Vision Deficiency", at severity 1.0. They apply to linear RGB.
const SIMULATIONS: Record<Vision, number[][]> = {
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  tritanopia: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
}

type Lab = [L: number, a: number, b: number]

/** A #RRGGBB color in CIELAB (D65), as a reader with `vision` sees it, or as anyone else
 * does if there's no `vision`. */
export function seenAs(hex: string, vision?: Vision): Lab {
  const linear = [1, 3, 5].map((i) => {
    const channel = parseInt(hex.slice(i, i + 2), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  const [r, g, b] = vision
    ? SIMULATIONS[vision].map((row) => Math.min(1, Math.max(0, row[0]! * linear[0]! + row[1]! * linear[1]! + row[2]! * linear[2]!)))
    : linear
  const x = (0.4124564 * r! + 0.3575761 * g! + 0.1804375 * b!) / 0.95047
  const y = 0.2126729 * r! + 0.7151522 * g! + 0.072175 * b!
  const z = (0.0193339 * r! + 0.119192 * g! + 0.9503041 * b!) / 1.08883
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116)
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))]
}

/** How different two colors look: CIEDE2000, as Sharma, Wu and Dalal (2005) set it out.
 * About 1 is just noticeable. */
export function difference([L1, a1, b1]: Lab, [L2, a2, b2]: Lab): number {
  const rad = Math.PI / 180
  const meanC = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2
  const g = 0.5 * (1 - Math.sqrt(meanC ** 7 / (meanC ** 7 + 25 ** 7)))
  const [a1p, a2p] = [(1 + g) * a1, (1 + g) * a2]
  const [C1, C2] = [Math.hypot(a1p, b1), Math.hypot(a2p, b2)]
  const hue = (b: number, a: number) => (b === 0 && a === 0 ? 0 : (Math.atan2(b, a) / rad + 360) % 360)
  const [h1, h2] = [hue(b1, a1p), hue(b2, a2p)]
  let dh = 0
  if (C1 * C2 !== 0) {
    dh = h2 - h1
    if (dh > 180) dh -= 360
    else if (dh < -180) dh += 360
  }
  const dL = L2 - L1
  const dC = C2 - C1
  const dH = 2 * Math.sqrt(C1 * C2) * Math.sin((dh * rad) / 2)
  const meanL = (L1 + L2) / 2
  const meanCp = (C1 + C2) / 2
  let meanH = h1 + h2
  if (C1 * C2 !== 0) {
    if (Math.abs(h1 - h2) > 180) meanH += h1 + h2 < 360 ? 360 : -360
    meanH /= 2
  }
  const t =
    1 -
    0.17 * Math.cos((meanH - 30) * rad) +
    0.24 * Math.cos(2 * meanH * rad) +
    0.32 * Math.cos((3 * meanH + 6) * rad) -
    0.2 * Math.cos((4 * meanH - 63) * rad)
  const rotation = 30 * Math.exp(-(((meanH - 275) / 25) ** 2))
  const rC = 2 * Math.sqrt(meanCp ** 7 / (meanCp ** 7 + 25 ** 7))
  const sL = 1 + (0.015 * (meanL - 50) ** 2) / Math.sqrt(20 + (meanL - 50) ** 2)
  const sC = 1 + 0.045 * meanCp
  const sH = 1 + 0.015 * meanCp * t
  const rT = -Math.sin(2 * rotation * rad) * rC
  return Math.sqrt((dL / sL) ** 2 + (dC / sC) ** 2 + (dH / sH) ** 2 + rT * (dC / sC) * (dH / sH))
}

/** The two colors in `palette` that look most alike to a reader with `vision`, and how
 * different they look. */
export function closestPair(palette: string[], vision?: Vision) {
  const pairs = palette.flatMap((a, i) =>
    palette.slice(i + 1).map((b) => ({ pair: [a, b], difference: difference(seenAs(a, vision), seenAs(b, vision)) })),
  )
  return pairs.reduce((closest, pair) => (pair.difference < closest.difference ? pair : closest))
}
