/** Moving the controls about: whatever somebody does, each of them stays on the screen and within reach. */
import { describe, expect, it } from 'vitest'
import { placesFor } from '../../../web/src/app/buttons.ts'
import { atTop, Editing, settled } from '../../../web/src/input/editing.ts'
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
  type Wishes,
} from '../../../web/src/input/layout.ts'
import { type Moves, settingsFrom } from '../../../web/src/input/settings.ts'

const upright: Stage = { width: 390, height: 844, safe: { left: 0, top: 47, right: 0, bottom: 34 } }
const sideways: Stage = { width: 844, height: 390, safe: { left: 47, top: 0, right: 47, bottom: 21 } }
const small: Stage = { width: 320, height: 568, safe: { left: 0, top: 20, right: 0, bottom: 0 } }
/** What the page shows while somebody walks, builds and drives. */
const foot: Slot[] = ['menu', 'more', 'jump', 'duck', 'interact', 'choose', 'map']
const build: Slot[] = [...foot.slice(0, -1), 'main', 'second', 'third', 'item', 'previous', 'next', 'map']
const driver: Slot[] = ['menu', 'more', 'gas', 'brake', 'exit', 'seat', 'handbrake', 'horn', 'map', 'boost']
const groups = [foot, build, driver]

const edit = (stage = upright, side: Side = 'left', custom = {}) =>
  new Editing(stage, { side, size: 1 }, groups, custom)
/** The same for somebody who plays with one hand, who gets about like this. */
const groupsOf = (alone: Moves) =>
  (['foot', 'build', 'driver', 'passenger'] as const).map(context =>
    placesFor({ context, can: () => true, alone, edgeSprint: true }),
  )
const editAlone = (stage = upright, wishes: Partial<Wishes> = {}, custom = {}) => {
  const all = { side: 'right', alone: 'stick', size: 1, ...wishes } as const
  return new Editing(stage, all, groupsOf(all.alone), custom)
}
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

describe('for one hand, the stick', () => {
  const [walking] = groupsOf('stick')
  const near = (e: Editing) => Object.entries(e.layout(walking).places).filter(([slot]) => !atTop.has(slot))
  /** How far each of them has come. */
  const ways = (before: ReturnType<typeof near>, e: Editing) => {
    const now = e.layout(walking).places
    return before.map(([slot, r]) => {
      const to = now[slot as Slot]!
      return [Math.round(to.x - r.x), Math.round(to.y - r.y)]
    })
  }

  it('takes everything along that is round it, and leaves what is at the top', () => {
    const editing = editAlone()
    const [before, item] = [near(editing), editing.where('item', walking)]
    const r = editing.where('stick', walking)!
    editing.begin()
    expect(editing.put('stick', moved(r, -20, 40))).toBeUndefined()
    expect(middle(editing.where('stick', walking)!)).toEqual(middle(moved(r, -20, 40)))
    expect(before.length).toBeGreaterThan(8)
    expect(ways(before, editing)).toEqual(before.map(() => [-20, 40]))
    expect(editing.where('item', walking)).toEqual(item)
  })

  it('takes along what somebody has moved singly, and brings it back when the finger moves on', () => {
    const editing = editAlone()
    const jump = editing.where('jump', walking)!
    editing.begin()
    expect(editing.put('jump', moved(jump, 80, -200))).toBeUndefined()
    const before = near(editing)
    const r = editing.where('stick', walking)!
    editing.begin()
    for (const [x, y] of [
      [-20, 40],
      [-10, -20],
      [0, 0],
    ]) {
      expect(editing.put('stick', moved(r, x, y))).toBeUndefined()
      expect(ways(before, editing)).toEqual(before.map(() => [x, y]))
    }
    expect(editing.custom.jump!.size).toBe(1)
  })

  it('goes nowhere where another control would have no place any more', () => {
    const editing = editAlone()
    const r = editing.where('stick', walking)!
    editing.begin()
    const { custom } = editing
    expect(editing.put('stick', { ...r, y: 0 })).toBe('map')
    expect(editing.custom).toEqual(custom)
    expect(editing.where('stick', walking)).toEqual(r)
  })

  it('is kept where you see it, also when the finger has gone on over the edge', () => {
    const editing = editAlone()
    const r = editing.where('stick', walking)!
    editing.put('stick', { ...r, x: 900, y: 2000 })
    const seen = middle(editing.where('stick', walking)!)
    // On a bigger screen it would go on otherwise, to where nobody has put it.
    const { u, v } = editing.custom.stick!
    expect([u, v].map(Math.round)).toEqual([upright.width - seen.x, upright.height - upright.safe.bottom - seen.y])
  })

  it('does not get bigger than the room that it has', () => {
    const editing = editAlone()
    for (let i = 0; i < 9; i++) editing.scale('stick', walking, 1.1)
    const { rest, radius, clear } = editing.layout(walking)
    expect(radius).toBeGreaterThan(edit().layout(foot).radius)
    expect(rest.x - radius).toBeGreaterThanOrEqual(clear.x - 0.5)
    expect(rest.x + radius).toBeLessThanOrEqual(clear.x + clear.w + 0.5)
  })
})

describe('everything comes to the thumb', () => {
  const phones: [string, Stage][] = [
    ['upright', upright],
    ['sideways', sideways],
    ['small', small],
  ]
  const sizes = [1, 1.5, 2]
  const all = phones.flatMap(([name, stage]) =>
    (['stick', 'arrows', 'tap'] as const).flatMap(alone =>
      (['left', 'right'] as const).flatMap(side => sizes.map(size => [name, alone, side, size, stage] as const)),
    ),
  )

  it.each(all)('as near as nothing loses its place: %s, %s, %s hand, size %d', (_, alone, side, size, stage) => {
    const editing = editAlone(stage, { alone, side, size })
    const groups = groupsOf(alone)
    const usual = groups.map(slots => editing.layout(slots).left)
    for (const x of [0.1, 0.7])
      for (const y of [0.02, 0.6, 0.98]) {
        const thumb = { x: x * stage.width, y: y * stage.height }
        editing.begin()
        const there = editing.bring(thumb)
        const { rest } = editing.layout([])
        const off = { x: thumb.x - rest.x, y: thumb.y - rest.y }
        expect(there).toBe(Math.hypot(off.x, off.y) < 20)
        for (const [n, slots] of groups.entries())
          expect(usual[n]).toEqual(expect.arrayContaining(editing.layout(slots).left))
        if (Math.abs(off.y) < 8) continue
        // A little nearer is the end of the screen, or something would lose its place.
        const r = editing.where('stick', [])!
        editing.put('stick', { ...r, y: r.y + Math.sign(off.y) * 8 })
        expect(Math.abs(editing.layout([]).rest.y - rest.y)).toBeLessThan(4)
      }
  })

  it('right there, where a thumb usually rests', () => {
    const editing = editAlone()
    for (const thumb of [
      { x: 275, y: 600 },
      { x: 250, y: 690 },
    ]) {
      editing.begin()
      expect(editing.bring(thumb)).toBe(true)
      expect(editing.layout([]).rest).toEqual(thumb)
    }
    // Nobody sees that it is not quite there.
    expect(editing.bring({ x: 295, y: 600 })).toBe(true)
    expect(editing.bring({ x: 330, y: 600 })).toBe(false)
  })
})

describe('a panel beside what is round the thumb', () => {
  const beside = (editing: Editing, h: number, x = 0, w = 400) => editing.beside({ x, w, h }, groupsOf('stick')[0])
  /** Its upper and its lower edge. */
  const edges = (editing: Editing, high: number, where: 'above' | 'below', stage = upright) => {
    const end = stage.height - beside(editing, high)[where]
    return [end - high, end]
  }
  const grid = (editing: Editing) => {
    const { places, clear } = editing.layout(groupsOf('stick')[0])
    const near = [...Object.entries(places).flatMap(([slot, r]) => (atTop.has(slot) ? [] : [r])), clear]
    return [Math.min(...near.map(r => r.y)), Math.max(...near.map(r => r.y + r.h))]
  }

  it('leaves all of it free where there is room, and is right there', () => {
    const editing = editAlone()
    const [first, last] = grid(editing)
    expect(edges(editing, 170, 'above')).toEqual([first - APART - 170, first - APART])
    expect(edges(editing, 40, 'below')).toEqual([last + APART, last + APART + 40])
    expect(beside(editing, 170).best).toBe('above')
    // Both are free, and this one is nearer to the hand.
    expect(beside(editing, 40).best).toBe('below')
  })

  it('counts only what it would really lie on', () => {
    const editing = editAlone()
    expect(beside(editing, 170).best).toBe('above')
    // So narrow, it goes past all of them.
    expect(beside(editing, 170, 0, 40).best).toBe('below')
  })

  it.each([
    ['upright', upright],
    ['sideways', sideways],
    ['small', small],
  ] as const)('never goes over the edge: %s', (_, stage) => {
    const { top, bottom } = boxOf(stage)
    for (const size of [1, 1.5, 2])
      for (const high of [70, 130, 200])
        for (const where of ['above', 'below'] as const) {
          const [from, to] = edges(editAlone(stage, { size }), high, where, stage)
          expect(from).toBeGreaterThanOrEqual(top)
          expect(to).toBeLessThanOrEqual(bottom)
        }
  })

  it.each([0, 98])('is within reach also when they are big, with %d points of a bar below the page', below => {
    const stage = { ...upright, below }
    for (const size of [1, 1.5, 2])
      for (const where of ['above', 'below'] as const) {
        // From the lower edge of the glass to the middle of its last row, and from there to the root of the thumb.
        const up = beside(editAlone(stage, { size }), 170)[where] + below + 36
        expect((up - 78) / 6.13).toBeLessThan(57)
      }
  })

  it('goes along with all of them, but not with a single one', () => {
    const editing = editAlone()
    const slots = groupsOf('stick')[0]
    const before = edges(editing, 170, 'above')
    editing.begin()
    expect(editing.put('jump', moved(editing.where('jump', slots)!, 80, -200))).toBeUndefined()
    expect(edges(editing, 170, 'above')).toEqual(before)
    editing.begin()
    expect(editing.put('stick', moved(editing.where('stick', slots)!, 0, 30))).toBeUndefined()
    expect(edges(editing, 170, 'above')).toEqual(before.map(y => y + 30))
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

it.each<[string, Stage, Side, Moves?, number?]>([
  ['a phone held upright', upright, 'left'],
  ['a phone held upright, for the other hand', upright, 'right'],
  ['a phone held sideways', sideways, 'left'],
  ['a phone held sideways, for the other hand', sideways, 'right'],
  ['a small phone', small, 'left'],
  ['one hand with a stick', upright, 'right', 'stick'],
  ['one hand with arrows', upright, 'left', 'arrows'],
  ['one hand with taps and big buttons', upright, 'right', 'tap', 1.5],
  ['one hand, sideways', sideways, 'right', 'stick'],
  ['one hand on a small phone', small, 'left', 'stick'],
])('takes no control away, whatever somebody does with it: %s', (_, stage, side, alone, size) => {
  const editing = alone ? editAlone(stage, { side, alone, size }) : edit(stage, side)
  const groups = alone ? groupsOf(alone) : [foot, build, driver]
  const { left, top, right, bottom } = boxOf(stage)
  const usual = groups.map(slots => editing.layout(slots).left)
  const random = numbers(7)
  const pick = () => random.next().value as number
  const slots: (Slot | 'stick')[] = [...new Set(groups.flat())].filter(slot => !settled.has(slot))
  if (alone) slots.push('stick', 'stick')
  let refused = 0
  const times = alone ? 60 : 150
  for (let i = 0; i < times; i++) {
    const slot = slots[Math.floor(pick() * slots.length)]
    const group = groups.find(g => (slot === 'stick' || g.includes(slot)) && editing.where(slot, g))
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
  expect(refused).toBeGreaterThan(times / 15)
  expect(refused).toBeLessThan(times * 0.93)
})
