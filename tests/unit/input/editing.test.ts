/** Moving the controls about: whatever somebody does, each of them stays on the screen and within reach. */
import { describe, expect, it } from 'vitest'
import { Editing, settled } from '../../../web/src/input/editing.ts'
import {
  APART,
  arrange,
  boxOf,
  overlap,
  type Rect,
  SIZES,
  type Side,
  type Slot,
  type Stage,
} from '../../../web/src/input/layout.ts'
import { settingsFrom } from '../../../web/src/input/settings.ts'

const upright: Stage = { width: 390, height: 844, safe: { left: 0, top: 47, right: 0, bottom: 34 } }
const sideways: Stage = { width: 844, height: 390, safe: { left: 47, top: 0, right: 47, bottom: 21 } }
const small: Stage = { width: 320, height: 568, safe: { left: 0, top: 20, right: 0, bottom: 0 } }
/** What the page shows while somebody walks, builds and drives. */
const foot: Slot[] = ['menu', 'more', 'jump', 'duck', 'interact', 'choose', 'map']
const build: Slot[] = [...foot.slice(0, -1), 'main', 'second', 'third', 'item', 'previous', 'next', 'map']
const driver: Slot[] = ['menu', 'more', 'gas', 'brake', 'exit', 'seat', 'handbrake', 'horn', 'map', 'boost']
const groups = [foot, build, driver]

const edit = (stage = upright, side: Side = 'left', custom = {}) =>
  new Editing(stage, { side, size: 1, oneThumb: false }, groups, custom)
const middle = (r: Rect) => ({ x: Math.round(r.x + r.w / 2), y: Math.round(r.y + r.h / 2) })
const moved = (r: Rect, x: number, y: number): Rect => ({ ...r, x: r.x + x, y: r.y + y })

describe('a control', () => {
  it('stays where you put it, in every situation in which it is there', () => {
    const editing = edit()
    const jump = editing.where('jump', foot)!
    expect(editing.put('jump', moved(jump, -60, -130))).toBeUndefined()
    for (const slots of [foot, build])
      expect(middle(editing.where('jump', slots)!)).toEqual(middle(moved(jump, -60, -130)))
  })

  it('is still there after it was saved, and on the other side of a phone for the other hand', () => {
    const editing = edit()
    const to = moved(editing.where('jump', foot)!, -20, -130)
    editing.put('jump', to)
    const { upright: custom } = settingsFrom(JSON.parse(JSON.stringify({ moved: { upright: editing.custom } }))).moved
    const place = (side: Side) => arrange(upright, { side, slots: foot, custom }).places.jump!
    expect(middle(place('left'))).toEqual(middle(to))
    expect(middle(place('right')).x).toBe(upright.width - middle(to).x)
  })

  it('stays where you put it on another day, when you move something else', () => {
    const first = edit()
    first.put('jump', moved(first.where('jump', foot)!, -60, -130))
    const later = edit(upright, 'left', first.custom)
    later.put('more', moved(later.where('more', foot)!, 0, 60))
    expect(later.custom.jump).toEqual(first.custom.jump)
    expect(later.custom.more).toBeDefined()
  })

  it('does not leave the screen, however far you drag it', () => {
    const editing = edit()
    editing.put('jump', moved(editing.where('jump', foot)!, 500, 500))
    const { right, bottom } = boxOf(upright)
    const { x, y, w, h } = editing.where('jump', foot)!
    expect([x + w, y + h]).toEqual([right, bottom])
  })

  it('gets bigger and smaller round its middle, as far as fingers can use it', () => {
    const editing = edit()
    editing.put('jump', moved(editing.where('jump', foot)!, -30, -130))
    const at = middle(editing.where('jump', foot)!)
    editing.scale('jump', foot, 1.3)
    const bigger = editing.where('jump', foot)!
    expect(bigger.w).toBeCloseTo(60 * 1.3)
    expect(middle(bigger)).toEqual(at)
    for (let i = 0; i < 40; i++) editing.scale('jump', foot, 0.9)
    // Never smaller than a finger needs.
    expect(editing.where('jump', foot)!.w).toBe(48)
    expect(editing.custom.jump!.size).toBe(SIZES[0])
  })

  it('that is not there in this situation cannot be changed by mistake', () => {
    const editing = edit()
    expect(editing.scale('gas', foot, 2)).toBeUndefined()
    expect(editing.custom).toEqual({})
  })
})

describe('whatever is in the way', () => {
  it('makes room at the nearest free place, and comes back when the finger moves on', () => {
    const editing = edit()
    const [jump, duck] = [editing.where('jump', foot)!, editing.where('duck', foot)!]
    editing.begin()
    expect(editing.put('jump', duck)).toBeUndefined()
    const aside = editing.where('duck', foot)!
    expect(middle(aside)).not.toEqual(middle(duck))
    expect(Math.hypot(aside.x - duck.x, aside.y - duck.y)).toBeLessThan(120)
    editing.put('jump', jump)
    expect(middle(editing.where('duck', foot)!)).toEqual(middle(duck))
  })

  it('makes room also when the finger goes on over the edge of the screen', () => {
    const editing = edit()
    const [jump, duck] = [editing.where('jump', foot)!, editing.where('duck', foot)!]
    editing.begin()
    // As far down as Crouch is, and far out to the side: the button stops at the edge, where Crouch is.
    const { right } = boxOf(upright)
    const edge = moved(duck, right - duck.x - duck.w, 0)
    editing.put('duck', edge)
    editing.begin()
    expect(editing.put('jump', { ...jump, x: right + 300, y: edge.y })).toBeUndefined()
    const there = editing.where('jump', foot)!
    expect(middle(there)).toEqual(middle({ ...jump, x: right - jump.w, y: edge.y }))
    expect(overlap(there, editing.where('duck', foot)!)).toBe(false)
  })

  it('stays aside once the finger has let go', () => {
    const editing = edit()
    const [jump, duck] = [editing.where('jump', foot)!, editing.where('duck', foot)!]
    editing.begin()
    editing.put('jump', duck)
    const aside = middle(editing.where('duck', foot)!)
    editing.begin()
    editing.put('jump', moved(jump, -60, -150))
    expect(middle(editing.where('duck', foot)!)).toEqual(aside)
  })

  it('also makes room when it is only there in another situation', () => {
    const editing = edit()
    // Nothing is here while you walk, but while you build there is "Remove".
    const second = editing.where('second', build)!
    expect(editing.put('jump', second)).toBeUndefined()
    const { places, left } = editing.layout(build)
    expect(middle(places.jump!)).toEqual(middle(second))
    expect(places.second).toBeDefined()
    expect(left).toEqual(edit().layout(build).left)
  })

  it.each<[string, (e: Editing) => Rect]>([
    ['stick', e => e.where('stick', foot)!],
    ['view', e => e.layout(foot).lane],
    ['menu', e => e.where('menu', foot)!],
    ['map', e => e.where('map', foot)!],
  ])('is told when it cannot: %s. Nothing changes then', (what, where) => {
    const editing = edit()
    const jump = editing.where('jump', foot)!
    editing.put('jump', moved(jump, -10, -130))
    const { custom } = editing
    editing.begin()
    const { x, y } = where(editing)
    expect(editing.put('jump', { ...jump, x, y })).toBe(what)
    expect(editing.custom).toEqual(custom)
  })
})

describe('the stick', () => {
  it('rests where you put it, and can be bigger', () => {
    const editing = edit()
    const r = editing.where('stick', foot)!
    expect(editing.put('stick', moved(r, 20, -80))).toBeUndefined()
    expect(middle(editing.where('stick', foot)!)).toEqual(middle(moved(r, 20, -80)))
    editing.scale('stick', foot, 1.25)
    expect(editing.where('stick', foot)!.w).toBeCloseTo(r.w * 1.25)
  })

  it('stays on its side of the screen, so that the other thumb always finds the view', () => {
    const editing = edit()
    editing.put('stick', moved(editing.where('stick', foot)!, 300, -600))
    const { rest, clear } = editing.layout(foot)
    expect(rest.x).toBeLessThanOrEqual(clear.x + clear.w)
    expect(rest.y).toBeGreaterThanOrEqual(clear.y)
  })
})

it('sets everything back to where it usually is', () => {
  const editing = edit()
  const before = editing.layout(build)
  editing.put('jump', moved(editing.where('jump', foot)!, -60, -130))
  editing.begin()
  editing.reset()
  expect(editing.layout(build)).toEqual(before)
  // Also for what comes after: nothing of the old move is left.
  editing.put('duck', editing.where('duck', foot)!)
  expect(editing.where('jump', foot)).toEqual(before.places.jump)
})

/** Always the same numbers from 0 to 1, so that a fault that was found once is found again. */
function* numbers(seed: number) {
  for (;;) {
    seed = (seed * 1103515245 + 12345) % 2 ** 31
    yield seed / 2 ** 31
  }
}

it.each<[string, Stage, Side]>([
  ['a phone held upright', upright, 'left'],
  ['a phone held upright, for the other hand', upright, 'right'],
  ['a phone held sideways', sideways, 'left'],
  ['a phone held sideways, for the other hand', sideways, 'right'],
  ['a small phone', small, 'left'],
])('takes no control away, whatever somebody does with it: %s', (_, stage, side) => {
  const editing = edit(stage, side)
  const { left, top, right, bottom } = boxOf(stage)
  const usual = groups.map(slots => editing.layout(slots).left)
  const random = numbers(7)
  const pick = () => random.next().value as number
  const slots = [...new Set(groups.flat())].filter(slot => !settled.has(slot))
  let refused = 0
  for (let i = 0; i < 150; i++) {
    const slot = slots[Math.floor(pick() * slots.length)]
    const group = groups.find(g => g.includes(slot) && editing.where(slot, g))
    if (!group) continue
    const now = editing.where(slot, group)!
    editing.begin()
    const bad =
      pick() < 0.2
        ? editing.scale(slot, group, 0.8 + pick() * 0.6)
        : editing.put(slot, { ...now, x: pick() * stage.width, y: pick() * stage.height })
    if (bad) refused++
    for (const [n, there] of groups.entries()) {
      const { places, region, lane, left: without } = editing.layout(there)
      const where = `${slot} in move ${i}`
      // On a small screen some have none from the start, and may even get one.
      expect(usual[n], where).toEqual(expect.arrayContaining(without))
      const all = Object.entries(places)
      for (const [name, r] of all) {
        expect(r.x >= left - 0.5 && r.x + r.w <= right + 0.5, `${name} is on the screen: ${where}`).toBe(true)
        expect(r.y >= top - 0.5 && r.y + r.h <= bottom + 0.5, `${name} is on the screen: ${where}`).toBe(true)
        expect(overlap(r, region) || overlap(r, lane), `${name} leaves the thumbs their room: ${where}`).toBe(false)
        for (const [other, q] of all)
          if (other !== name) expect(overlap(r, q, APART - 1), `${name} over ${other}: ${where}`).toBe(false)
      }
    }
  }
  // Some moves went through, and some had to be refused.
  expect(refused).toBeGreaterThan(10)
  expect(refused).toBeLessThan(140)
})
