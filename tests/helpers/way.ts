/** Ways for test drivers, who follow them with their thumb. */
import type { Point } from '../../web/src/input/axes.ts'

const { hypot, max, round, sign } = Math

/**
 * Through all of these places in straight lines, and round the corners between them, `bend` metres before and after each.
 * There is a point every half metre, which says whether the way bends there. `y` is what a realm calls z.
 */
export function wayThrough(places: readonly (readonly [x: number, y: number])[], bend: number) {
  const way: (Point & { bends: boolean })[] = []
  const go = (x: number, y: number, bends: boolean) => {
    const from = way.at(-1) ?? { x, y }
    const steps = max(1, round(hypot(x - from.x, y - from.y) * 2))
    for (let k = 1; k <= steps; k++)
      way.push({ x: from.x + ((x - from.x) * k) / steps, y: from.y + ((y - from.y) * k) / steps, bends })
  }
  for (const [i, [x, y]] of places.entries()) {
    const [before, after] = [places[i - 1], places[i + 1]]
    if (!before || !after) {
      go(x, y, false)
      continue
    }
    const [a, b] = [before, after].map(([u, v]) => ({
      x: x + sign(round(u - x)) * bend,
      y: y + sign(round(v - y)) * bend,
    })) as [Point, Point]
    go(a.x, a.y, false)
    for (let t = 0.1; t < 1.05; t += 0.1) {
      const [p, q, r] = [(1 - t) ** 2, 2 * t * (1 - t), t * t]
      go(p * a.x + q * x + r * b.x, p * a.y + q * y + r * b.y, true)
    }
  }
  return way
}
