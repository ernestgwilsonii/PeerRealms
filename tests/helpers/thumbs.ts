/**
 * Four thumbs: a usual one, a slower one, one that trembles and a weak one. They are only a model. They see late, move late,
 * shake and never go straight to the side. But whatever all four of them can play with was not made for quick fingers only.
 */
const { PI, cos, log, sqrt } = Math

/**
 * Seconds until they see something and until the thumb is there, how much it shakes, and how far it goes down to the side.
 * Then for arrows: until it is on the other one, until it presses the same one again, and how long a press takes at least.
 */
export const thumbs = {
  usual: { sees: 0.18, moves: 0.09, shakes: 0.05, arc: 0.18, over: 0.28, again: 0.13, least: 0.08 },
  slower: { sees: 0.3, moves: 0.16, shakes: 0.08, arc: 0.18, over: 0.38, again: 0.2, least: 0.14 },
  trembling: { sees: 0.25, moves: 0.12, shakes: 0.18, arc: 0.18, over: 0.34, again: 0.18, least: 0.12 },
  weak: { sees: 0.35, moves: 0.25, shakes: 0.06, arc: 0.3, over: 0.5, again: 0.28, least: 0.22 },
}
export type Thumb = (typeof thumbs)[keyof typeof thumbs]

/** The same luck each time. */
export function dice(seed: number) {
  let s = seed
  const roll = () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
  return () => sqrt(-2 * log(roll() + 1e-9)) * cos(2 * PI * roll())
}

/** Where a thumb is that shakes, in each step of the simulation. A stick is 1 wide. */
export function shaking({ shakes }: Thumb, luck: () => number) {
  let at = { x: 0, y: 0 }
  return () => {
    at = { x: at.x * 0.92 + luck() * shakes * 0.39, y: at.y * 0.92 + luck() * shakes * 0.39 }
    return at
  }
}
