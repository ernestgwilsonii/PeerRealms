/** Whether somebody who has only arrows or a gamepad finds every button in a window, and the one they expect. */
import { describe, expect, it } from 'vitest'
import { nextOf, type Way } from '../../../web/src/input/focus.ts'
import type { Rect } from '../../../web/src/input/layout.ts'

const ways: Way[] = ['up', 'down', 'left', 'right']
const box = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h })

describe('the next button', () => {
  it('is the neighbour in a grid, and the same one at its borders', () => {
    // Three rows of four.
    const grid = Array.from({ length: 12 }, (_, i) => box((i % 4) * 110, Math.floor(i / 4) * 56, 100, 48))
    const steps = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }
    for (const i of grid.keys())
      for (const way of ways) {
        const [x, y] = [(i % 4) + steps[way][0], Math.floor(i / 4) + steps[way][1]]
        const there = x >= 0 && x < 4 && y >= 0 && y < 3
        expect(nextOf(grid, i, way), `${way} from ${i}`).toBe(there ? y * 4 + x : i)
      }
  })

  it('is the first one when none is chosen yet, or when the chosen one is gone', () => {
    const two = [box(0, 0, 100, 48), box(0, 56, 100, 48)]
    for (const way of ways) expect([-1, 2, 99].map(now => nextOf(two, now, way))).toEqual([0, 0, 0])
  })

  it('is none in an empty window', () => {
    for (const way of ways) expect(nextOf([], -1, way)).toBe(-1)
  })
})

/** A list over the game: a button to close it, four groups, and things that are as wide as the window. */
const list: Record<string, Rect> = {
  close: box(430, 14, 74, 44),
  weapons: box(16, 69, 96, 40),
  tools: box(118, 69, 74, 40),
  food: box(198, 69, 70, 40),
  keys: box(274, 69, 68, 40),
  lamp: box(16, 122, 488, 48),
  rope: box(16, 176, 488, 48),
  tent: box(16, 230, 488, 48),
}
/** Three columns: groups, things, and what can be done with one of them. */
const columns: Record<string, Rect> = {
  all: box(0, 0, 100, 44),
  tools: box(0, 52, 100, 44),
  food: box(0, 104, 100, 44),
  key: box(110, 0, 200, 64),
  rope: box(110, 72, 200, 64),
  apple: box(110, 144, 200, 64),
  use: box(320, 0, 100, 48),
  drop: box(320, 56, 100, 48),
}
/** Two in a row that are not of the same height, and a wide one below them. */
const uneven: Record<string, Rect> = {
  back: box(0, 0, 80, 36),
  picture: box(88, 0, 48, 48),
  save: box(0, 56, 136, 48),
}

const moves: [what: string, window: Record<string, Rect>, from: string, way: Way, to: string][] = [
  ['right to the next group, and not down to the wide lines', list, 'food', 'right', 'keys'],
  ['left to the group before', list, 'tools', 'left', 'weapons'],
  ['down from a group to the first line', list, 'weapons', 'down', 'lamp'],
  ['up from a line to the group above its middle', list, 'lamp', 'up', 'food'],
  ['nowhere from a line that has nothing beside it', list, 'rope', 'left', 'rope'],
  ['down to the next command, and not aside to a bigger button', columns, 'use', 'down', 'drop'],
  ['up to the thing above, and not aside to a command', columns, 'rope', 'up', 'key'],
  ['right from a thing to what can be done with it', columns, 'key', 'right', 'use'],
  ['down to the line below, and not to a higher button beside it', uneven, 'back', 'down', 'save'],
]

/** Windows by chance: rows of buttons, each as wide and as high as it likes. The same windows each time. */
function windows(count: number) {
  let last = 1
  const whole = (least: number, most: number) => {
    last = (last * 48271) % 2147483647
    return least + Math.floor((last / 2147483647) * (most - least + 1))
  }
  return Array.from({ length: count }, () => {
    const all: { row: number; rect: Rect }[] = []
    let y = 0
    for (let row = whole(2, 6); row > 0; row--) {
      const high = [36, 44, 48, 64][whole(0, 3)]
      let x = [0, 0, 40, 160][whole(0, 3)]
      for (let left = whole(1, 4); left > 0; left--) {
        const [w, h] = [whole(44, 200), whole(0, 2) ? high : 36]
        all.push({ row, rect: box(x, y + (high - h) / 2, w, h) })
        x += w + whole(6, 60)
      }
      y += high + whole(6, 14)
    }
    return { rows: all.map(b => b.row), rects: all.map(b => b.rect) }
  })
}
const words = (rects: readonly Rect[]) => rects.map(r => `${r.x},${r.y} ${r.w}x${r.h}`).join(' | ')

describe('an arrow', () => {
  it.each(moves)('goes %s', (_, window, from, way, to) => {
    const names = Object.keys(window)
    expect(names[nextOf(Object.values(window), names.indexOf(from), way)]).toBe(to)
  })

  it.each([
    ['what is below, though something aside is nearer', box(0, 100, 40, 40), box(100, 60, 40, 40)],
    ['the nearer one, though it is a little aside', box(-70, 60, 200, 40), box(0, 74, 40, 40)],
  ])('goes down to %s', (_, right, other) => {
    const from = box(0, 0, 40, 40)
    expect(nextOf([from, right, other], 0, 'down')).toBe(1)
    expect(nextOf([from, other, right], 0, 'down')).toBe(2)
  })

  it('goes through a row from one end to the other, whatever is above and below it', () => {
    const wrong: string[] = []
    for (const { rows, rects } of windows(300))
      for (const [i, row] of rows.entries()) {
        if (rows[i + 1] !== row) continue
        const [right, left] = [nextOf(rects, i, 'right'), nextOf(rects, i + 1, 'left')]
        if (right !== i + 1) wrong.push(`right from ${i} to ${right} in ${words(rects)}`)
        if (left !== i) wrong.push(`left from ${i + 1} to ${left} in ${words(rects)}`)
      }
    expect(wrong.slice(0, 3)).toEqual([])
  })

  it('leads to every button from every other one, because somebody may have nothing else', () => {
    const lost: string[] = []
    const all = [list, columns, uneven].map(window => Object.values(window))
    for (const rects of [...all, ...windows(300).map(w => w.rects)])
      for (const start of rects.keys()) {
        const seen = new Set([start])
        // A set also gives those that are added on the way.
        for (const i of seen) for (const way of ways) seen.add(nextOf(rects, i, way))
        const never = [...rects.keys()].filter(i => !seen.has(i))
        if (never.length) lost.push(`from ${start} never to ${never.join(' and ')} in ${words(rects)}`)
      }
    expect(lost.slice(0, 3)).toEqual([])
  })
})
