/** Going through buttons and lists with arrows or a gamepad: which one is next in that direction. */
import type { Rect } from './layout.ts'

export type Way = 'up' | 'down' | 'left' | 'right'

/** Farther than any window is wide. */
const ELSEWHERE = 1e4

/** The index of the next one, or the same when there is none that way. Without a current one, the first. */
export function nextOf(all: readonly Rect[], current: number, way: Way) {
  const from = all[current]
  if (!from) return all.length ? 0 : -1
  const across = way === 'left' || way === 'right'
  const sign = way === 'right' || way === 'down' ? 1 : -1
  let best = current
  let least = Number.POSITIVE_INFINITY
  for (const [i, to] of all.entries()) {
    if (i === current) continue
    const dx = to.x + to.w / 2 - (from.x + from.w / 2)
    const dy = to.y + to.h / 2 - (from.y + from.h / 2)
    // From the end of one to the beginning of the other: a line as wide as the window has nothing beside it.
    const ahead = (across ? dx : dy) * sign - (across ? from.w + to.w : from.h + to.h) / 2
    if (ahead < -2) continue
    // Something in the same row or column is not aside at all, however long it is.
    const gap = across
      ? Math.max(0, to.y - from.y - from.h, from.y - to.y - to.h)
      : Math.max(0, to.x - from.x - from.w, from.x - to.x - to.w)
    // Left and right stay in the row until that ends.
    const far = ahead + gap * 3 + (across && gap ? ELSEWHERE : 0) + (across ? Math.abs(dy) : Math.abs(dx)) * 0.1
    if (far < least) {
      least = far
      best = i
    }
  }
  return best
}
