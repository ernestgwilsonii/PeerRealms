/**
 * Whether two thumbs find everything, on every screen that we could think of: phones, tablets, windows on a computer,
 * and many more by chance. The numbers are what thumbs need, and not what the code happens to do.
 */
import { describe, expect, it } from 'vitest'
import { type Point, rim, type Sides } from '../../../web/src/input/axes.ts'
import {
  arrange,
  type Custom,
  inside,
  type Layout,
  type Moved,
  overlap,
  placeOf,
  problems,
  type Rect,
  reachFrom,
  SIZES,
  type Side,
  type Slot,
  type Stage,
  type Wishes,
  walksAt,
  wishFor,
} from '../../../web/src/input/layout.ts'

/** What can be there at the same time, the most important first. */
const walking: Slot[] = ['menu', 'more', 'jump', 'duck', 'interact', 'choose']
const hands: Slot[] = ['main', 'second', 'third']
const situations: Record<string, Slot[]> = {
  'on foot': [...walking, 'map'],
  armed: [...walking, ...hands, 'bag', 'item', 'previous', 'next', 'sprint', 'map'],
  building: [...walking, ...hands, 'done', 'item', 'previous', 'next', 'map'],
  driver: ['menu', 'more', 'gas', 'brake', 'exit', 'seat', 'handbrake', 'horn', 'map', 'boost'],
  passenger: ['menu', 'more', 'exit', 'seat', 'map'],
}
/** Nobody can play without these. `auto` and `recenter` are for somebody who has only one thumb free. */
const needed = 'menu more done jump duck interact main gas brake exit auto recenter'.split(' ') as Slot[]

const sides = ['left', 'right'] as const
const none: Sides = { left: 0, top: 0, right: 0, bottom: 0 }
/** What cameras, bars and round corners cover: nothing, the same everywhere, as on an iPhone, or one side only. */
const covered = {
  upright: [
    none,
    { left: 20, top: 20, right: 20, bottom: 20 },
    { left: 0, top: 62, right: 0, bottom: 34 },
    { left: 24, top: 30, right: 0, bottom: 48 },
  ],
  sideways: [
    none,
    { left: 62, top: 20, right: 62, bottom: 20 },
    { left: 59, top: 0, right: 0, bottom: 21 },
    { left: 0, top: 24, right: 48, bottom: 0 },
  ],
}

type Ground = Omit<Wishes, 'slots'>
interface Case {
  name: string
  situation: string
  stage: Stage
  wishes: Wishes
  layout: Layout
}

function look(stage: Stage, ground: Ground, situation: string): Case {
  const { width, height, safe } = stage
  const { side, oneThumb, size = 1 } = ground
  const slots = situations[situation].flatMap((slot): Slot[] =>
    slot === 'choose' && oneThumb ? ['choose', 'auto', 'recenter'] : [slot],
  )
  const wishes = { ...ground, slots }
  const edges = Object.values(safe).some(Boolean) ? `, covered ${Object.values(safe).join(' ')}` : ''
  const how = `stick ${side}${oneThumb ? ', one thumb' : ''}, size ${size.toFixed(2)}`
  const name = `${width}x${height}${edges}, ${how}, ${situation}`
  return { name, situation, stage, wishes, layout: arrange(stage, wishes) }
}
const always = (stage: Stage, ground: Ground) => Object.keys(situations).map(s => look(stage, ground, s))

/** Numbers by chance, but the same ones each time. */
function dice(seed: number) {
  let last = seed
  const next = () => {
    last = (last * 48271) % 2147483647
    return last / 2147483647
  }
  const any = (least: number, most: number) => least + next() * (most - least)
  return {
    any,
    whole: (least: number, most: number) => Math.round(any(least, most)),
    one: <T>(all: readonly T[]) => all[Math.floor(next() * all.length)],
  }
}

/** Each of them upright and sideways. */
const screens = [
  [320, 568],
  [360, 640],
  [390, 844],
  [402, 714],
  [430, 932],
  [440, 956],
  [540, 720],
  [768, 1024],
  [820, 1180],
  [1024, 1366],
  [720, 1280],
  [1080, 1920],
]
/** Sideways only: two phones while the browser shows its bars, one while somebody writes, and two small windows. */
const flat = [
  [874, 292],
  [667, 265],
  [874, 190],
  [360, 330],
  [320, 260],
]

const cases: Case[] = []
for (const [width, height] of [...screens, ...screens.map(([short, long]) => [long, short]), ...flat]) {
  const upright = height > width
  for (const safe of covered[upright ? 'upright' : 'sideways'])
    for (const side of sides) {
      for (const size of [1, 1.5]) cases.push(...always({ width, height, safe }, { side, size }))
      if (upright) cases.push(...always({ width, height, safe }, { side, size: 1, oneThumb: true }))
    }
}
const chance = dice(2026)
for (let i = 0; i < 250; i++) {
  const [width, height] = [chance.whole(320, 1400), chance.whole(260, 1000)]
  const safe = chance.one(covered[height >= width ? 'upright' : 'sideways'])
  const oneThumb = height >= width && chance.one([true, false])
  const size = chance.one([1, 1.25, chance.any(1, 1.5)])
  cases.push(...always({ width, height, safe }, { side: chance.one(sides), size, oneThumb }))
}

/** Screens with room for thumbs: from the smallest phone on. On smaller ones something may be missing. */
const roomy = cases.filter(({ stage: { width, height }, layout: { upright } }) =>
  upright ? width >= 320 && height >= 568 : width >= 568 && height >= 320,
)
/** The stick is the same in every situation. */
const once = (all: readonly Case[]) => all.filter(c => c.situation === 'passenger')

/** Where something is wrong, and what. A few of them are enough to see what is going on. */
function wrong(all: readonly Case[], find: (c: Case) => readonly string[]) {
  const found = all.flatMap(c => find(c).map(what => `${c.name}: ${what}`))
  return found.length > 6 ? [...found.slice(0, 6), `and ${found.length - 6} more`] : found
}

const placed = ({ places }: Pick<Layout, 'places'>) => Object.entries(places) as [Slot, Rect][]
const middle = (r: Rect): Point => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 })
const corners = ({ x, y, w, h }: Rect): Point[] => [
  { x, y },
  { x: x + w, y },
  { x, y: y + h },
  { x: x + w, y: y + h },
]
const words = ({ x, y }: Point) => `${Math.round(x)}, ${Math.round(y)}`
/** The same box, so many points to the right and down. */
const shifted = (r: Rect, dx: number, dy: number): Rect => ({ ...r, x: r.x + dx, y: r.y + dy })
/** How much is free between two boxes. Below zero they lie on top of each other. */
const between = (a: Rect, b: Rect) => Math.max(a.x - b.x - b.w, b.x - a.x - a.w, a.y - b.y - b.h, b.y - a.y - a.h)
/** The same place, as far as anybody can see. */
const same = (a?: Rect, b?: Rect) =>
  a === b || (!!a && !!b && (['x', 'y', 'w', 'h'] as const).every(k => Math.abs(a[k] - b[k]) < 0.01))
/** What nobody can play without, and has no place. */
const missing = ({ layout }: Pick<Case, 'layout'>) => layout.left.filter(slot => needed.includes(slot))

/** From the middle of the screen to the buttons. Here a thumb comes down to look around. */
function open({ stage: { width, height, safe }, layout: { upright, oneThumb, side } }: Case): Rect {
  // With one thumb all buttons are on the side of the stick, and come up to the middle.
  const from = oneThumb ? 5 : 0
  const w = upright ? width / 2 - from : 64
  const x = side === 'left' ? width / 2 + from : width / 2 - from - w
  // On a very low screen it begins below the first row of controls.
  const y = Math.max(height / 2 - 20, safe.top + 62)
  return { x, y, w, h: upright ? 60 : height - y }
}

describe('every screen', () => {
  it('is tried in thousands of ways', () => {
    expect(cases.length).toBeGreaterThan(3500)
    expect(roomy.length).toBeGreaterThan(3000)
  })

  it('has every control inside the safe area, and a little away from the edges, where phones want their own', () => {
    const outside = ({ stage: { width, height, safe }, layout }: Case) =>
      placed(layout)
        .filter(
          ([, r]) =>
            Math.min(r.x - safe.left, width - safe.right - r.x - r.w) < 5.4 ||
            Math.min(r.y - safe.top, height - safe.bottom - r.y - r.h) < 5.4,
        )
        .map(([slot]) => slot)
    expect(wrong(cases, outside)).toEqual([])
  })

  it('keeps its top row 20 points under the clock of a phone, where an installed app can look blurred', () => {
    const top = (width: number, height: number, covered: number) =>
      look({ width, height, safe: { ...none, top: covered } }, { side: 'left' }, 'armed').layout.places.menu!.y
    expect(top(402, 874, 62)).toBe(82)
    // A browser shows no clock over the page, and held sideways there is none.
    expect(top(402, 714, 0)).toBe(8)
    expect(top(874, 402, 20)).toBe(26)
  })

  it('has no control that is smaller than 48 by 48 points', () => {
    const small = ({ layout }: Case) =>
      placed(layout)
        .filter(([, r]) => Math.min(r.w, r.h) < 48 - 1e-6)
        .map(([slot, r]) => `${slot} has ${Math.round(r.w)} by ${Math.round(r.h)}`)
    expect(wrong(cases, small)).toEqual([])
  })

  it('has about 8 points between any two controls', () => {
    const near = ({ layout }: Case) => {
      const all = placed(layout)
      return all.flatMap(([a, p], i) =>
        all.slice(i + 1).flatMap(([b, q]) => (between(p, q) < 7.5 ? [`${a} and ${b}`] : [])),
      )
    }
    expect(wrong(cases, near)).toEqual([])
  })

  it('has no control where a finger starts to walk', () => {
    const inTheWay = ({ layout }: Case) =>
      placed(layout)
        .filter(([, r]) => overlap(r, layout.clear) || corners(r).some(p => walksAt(p, layout, false)))
        .map(([slot]) => slot)
    expect(wrong(cases, inTheWay)).toEqual([])
  })

  it('has nothing between the middle and the buttons, so that a thumb can drag there', () => {
    const inTheWay = (c: Case) => {
      const free = open(c)
      return [
        ...placed(c.layout).flatMap(([slot, r]) => (overlap(r, free) ? [slot] : [])),
        // Whoever moves a control has to know that this stays free, and no finger may walk here.
        ...corners(free).flatMap(p => (inside(p, c.layout.lane, 1e-6) ? [] : [`${words(p)} is not in the lane`])),
        ...corners(free).flatMap(p => (walksAt(p, c.layout, false) ? [`walks at ${words(p)}`] : [])),
      ]
    }
    expect(wrong(cases, inTheWay)).toEqual([])
  })

  it('has every control once: in its place, or in the list of all actions', () => {
    const lost = ({ layout, wishes: { slots } }: Case) => {
      const all = [...placed(layout).map(([slot]) => slot), ...layout.left]
      return all.length === slots.length && slots.every(slot => all.includes(slot)) ? [] : [all.join(' ')]
    }
    expect(wrong(cases, lost)).toEqual([])
  })

  it('has a place for everything, from a usual phone on', () => {
    // Held upright, no phone covers anything at its sides.
    const usual = cases.filter(({ stage: { width, height, safe }, wishes: { size }, layout: { upright } }) =>
      upright ? width >= 390 && height >= 844 && size === 1 && !safe.left : width >= 844 && height >= 390 && size === 1,
    )
    expect(usual.length).toBeGreaterThan(400)
    expect(wrong(usual, ({ layout: { left } }: Case) => left)).toEqual([])
  })

  it('has room for a line about the realm, which covers no control and not the middle', () => {
    const bad = ({ stage: { width, height, safe }, layout: { status: s, places } }: Case) => [
      ...placed({ places }).flatMap(([slot, r]) => (overlap(r, s) ? [`covers ${slot}`] : [])),
      ...(s.x < safe.left || s.x + s.w > width - safe.right || s.y < safe.top ? ['is outside'] : []),
      ...(inside({ x: width / 2, y: height / 2 }, s, 10) ? ['is where you aim'] : []),
      ...(s.w < 120 ? [`has only ${s.w} points`] : []),
    ]
    // There is no phone of 568 by 320 points with a camera in its screen.
    const real = roomy.filter(({ stage, layout }) => !layout.oneThumb && (stage.width !== 568 || !stage.safe.left))
    expect(wrong(real, bad)).toEqual([])
  })

  it('has the line in the widest free part of the first row that is wide enough', () => {
    const line = (slots: Slot[], width: number, side: Side = 'left') => {
      const { status, places } = arrange({ width, height: 800, safe: none }, { side, slots })
      const free = placed({ places }).every(([, r]) => !overlap(r, status))
      return `${Math.round(status.x)} to ${Math.round(status.x + status.w)}, ${status.y}${free ? '' : ', covered'}`
    }
    expect(line([], 390)).toBe('14 to 376, 8')
    expect(line(['menu', 'more'], 390)).toBe('86 to 292, 8')
    expect(line(['menu', 'more'], 390, 'right')).toBe('98 to 304, 8')
    // Too little beside the bag, so it goes below. There it is beside the map.
    expect(line(['menu', 'more', 'bag', 'map'], 360)).toBe('126 to 346, 64')
    // Where the map has to go below the arrows and the weapon between them, that row is free without them.
    expect(line(['menu', 'more', 'bag', 'map'], 330)).toBe('14 to 316, 64')
  })

  it('has the line above the stick where two parts are equally wide, a mirror image for the other hand', () => {
    const line = (side: Side) => {
      // The bag is right in the middle between the menu and the list.
      const custom = { bag: { u: 392, v: 24, size: 1 } }
      return arrange({ width: 800, height: 1280, safe: none }, { side, slots: ['menu', 'more', 'bag'], custom }).status
    }
    expect(line('left')).toEqual({ x: 86, y: 8, w: 270, h: 48 })
    expect(line('right')).toEqual({ x: 800 - 86 - 270, y: 8, w: 270, h: 48 })
  })

  it('leaves every control where it is when another one comes or goes, or a thumb would press the wrong one', () => {
    const jumps = ({ stage, wishes, layout }: Case) =>
      wishes.slots.flatMap(gone => {
        const { places } = arrange(stage, { ...wishes, slots: wishes.slots.filter(slot => slot !== gone) })
        return placed(layout).flatMap(([slot, r]) =>
          slot === gone || same(places[slot], r) ? [] : [`${slot} without ${gone}`],
        )
      })
    const phones = cases.filter(({ stage: { width, height } }) => [320, 390, 874].includes(width) && height !== 260)
    expect(phones.length).toBeGreaterThan(100)
    expect(wrong(phones, jumps)).toEqual([])
  })
})

/** A small phone held upright while its browser shows all its bars, and usual ones with a page that is zoomed. */
const squat = [
  [320, 454],
  [320, 480],
  [375, 460],
  [390, 488],
].flatMap(([width, height]) => sides.flatMap(side => always({ width, height, safe: none }, { side })))

describe('the lines of the chat', () => {
  /** Where they may be: under the line about the realm, and above what a thumb needs to look around or to walk. */
  const under = ({ stage, layout: { status, upright, lane, rest, radius } }: Case): Rect => {
    const y = status.y + status.h + 8
    const [left, right] = [Math.max(stage.safe.left + 6, 14), stage.width - Math.max(stage.safe.right + 6, 14)]
    return { x: left, y, w: right - left, h: Math.min(160, (upright ? lane.y : rest.y - radius) - 8 - y) }
  }
  /** All that they must not cover: the controls, and what you look at, with its name. */
  const others = ({ stage: { width, height }, layout }: Case) => [
    ...Object.values(layout.places),
    { x: width / 2 - 60, y: height / 2 - 20, w: 120, h: 60 },
  ]
  /** More than this is of no use to them. */
  const use = ({ w, h }: Rect) => Math.min(w, 340) * Math.min(h, 104)

  it('cover no control and nothing in the middle, and are wide and high enough for a line', () => {
    const bad = (c: Case) => {
      const { log } = c.layout
      if (!log) return []
      const { x, y, w, h } = under(c)
      const out = log.x < x || log.y < y || log.x + log.w > x + w + 0.01 || log.y + log.h > y + h + 0.01
      return [
        ...(log.w < 140 || log.h < 26 || log.h > 104 ? [`${log.w} by ${log.h}`] : []),
        ...(out ? [`outside at ${words(log)}`] : []),
        ...others(c).flatMap(r => (between(log, r) < 7.4 ? [`too near to ${words(r)}`] : [])),
      ]
    }
    expect(wrong(cases, bad)).toEqual([])
  })

  it('are there on every phone while two thumbs walk, drive or build', () => {
    // Held sideways, what no camera covers has to be as large as the screen of the smallest phone. Held upright, that
    // matters only while Done stands in the row at the top as well.
    const enough = ({ situation, stage: { width, height, safe } }: Case) => {
      const [wide, high] = [width - safe.left - safe.right, height - safe.top - safe.bottom]
      return height >= width ? situation !== 'building' || high >= 568 : wide >= 568 && high >= 320
    }
    const phones = roomy.filter(c => c.situation !== 'armed' && !c.layout.oneThumb && enough(c))
    expect(phones.length).toBeGreaterThan(1000)
    expect(wrong(phones, c => (c.layout.log ? [] : ['nowhere']))).toEqual([])
  })

  it('have the best place there is: a search over the whole screen finds none that is much better', () => {
    const some = cases.filter((c, i) => i % 23 === 0 && c.stage.width <= 1000)
    expect(some.length).toBeGreaterThan(40)
    const better = (c: Case) => {
      const [{ x: left, y: top, w, h }, all] = [under(c), others(c)]
      let best = 0
      for (let x = left; x <= left + w - 140; x += 6)
        for (let y = top; y <= top + h - 26; y += 6)
          for (let wide = 140; wide <= Math.min(340, left + w - x); wide += 20)
            for (let high = 26; high <= Math.min(104, top + h - y); high += 13) {
              const r = { x, y, w: wide, h: high }
              if (use(r) > best && all.every(o => between(r, o) >= 8)) best = use(r)
            }
      const has = c.layout.log ? use(c.layout.log) : 0
      return best > has ? [`${Math.round(best)} and not ${Math.round(has)}`] : []
    }
    expect(wrong(some, better)).toEqual([])
  })
})

describe('the most important controls', () => {
  const twoThumbs = roomy.filter(c => !c.layout.oneThumb)

  it('are all there, from the smallest phone on', () => {
    const usual = twoThumbs.filter(c => c.wishes.size === 1)
    expect(wrong(usual, missing)).toEqual([])
  })

  it('are all there when the player wants everything bigger, too', () => {
    expect(wrong(twoThumbs, missing)).toEqual([])
  })

  it('are all there for one thumb, with Walk on and Center', () => {
    const oneThumb = roomy.filter(c => c.layout.oneThumb)
    expect(wrong(oneThumb, missing)).toEqual([])
  })

  it.each([
    ['a big phone', 874, 292, { left: 62, top: 0, right: 62, bottom: 20 }],
    ['a small phone', 667, 265, none],
    ['the smallest phone', 568, 232, none],
  ])('are all there on %s that is held sideways while the browser shows its bars', (_, width, height, safe) => {
    const all = sides.flatMap(side => always({ width, height, safe }, { side }))
    expect(wrong(all, missing)).toEqual([])
  })

  it('are all there on a small phone held upright, too, while the browser shows its bars', () => {
    expect(wrong(squat, missing)).toEqual([])
    const lowest = look({ width: 320, height: 454, safe: none }, { side: 'left' }, 'on foot').layout
    // Above the free view, and with room for its words.
    expect(lowest.places.interact!.y + lowest.places.interact!.h).toBeLessThan(lowest.lane.y)
    expect(lowest.places.interact!.w).toBeGreaterThanOrEqual(88)
  })

  it('are near the thumb that acts, also on the wide screen of a computer', () => {
    const [{ stage, layout }] = always({ width: 1920, height: 1080, safe: none }, { side: 'left' })
    for (const slot of ['jump', 'duck', 'interact'] as const) {
      const { x, y, w, h } = layout.places[slot]!
      expect(Math.hypot(stage.width - x - w, stage.height - y - h), slot).toBeLessThan(200)
    }
  })

  it('have a trigger of 56 to 64 points', () => {
    const other = ({ layout: { places, oneThumb }, wishes }: Case) => {
      const { main } = places
      if (!main || oneThumb || wishes.size !== 1) return []
      return Math.min(main.w, main.h) >= 56 && Math.max(main.w, main.h) <= 64 ? [] : [`${main.w} by ${main.h}`]
    }
    expect(wrong(cases, other)).toEqual([])
  })

  it('get the place when there is room for only one of two', () => {
    const first = (...slots: Slot[]) => arrange({ width: 320, height: 568, safe: none }, { side: 'left', slots })
    expect(first('item', 'seat')).toMatchObject({ places: { item: { w: 104 } }, left: ['seat'] })
    expect(first('seat', 'item')).toMatchObject({ places: { seat: { w: 72 } }, left: ['item'] })
  })

  it('do no harm when somebody taps twice to get into a car or out of it', () => {
    /** What is there before, and what must not be there afterwards. Horn, handbrake and Center do no harm. */
    const twice = [
      ['on foot', 'interact', 'driver', ['exit', 'gas', 'brake', 'boost', 'menu', 'more']],
      ['driver', 'exit', 'armed', ['interact', 'choose', 'auto', 'main', 'jump', 'menu', 'more']],
      ['passenger', 'exit', 'armed', ['interact', 'choose', 'auto', 'main', 'jump', 'menu', 'more']],
    ] as const
    const harm = ({ stage, wishes: { slots, ...ground }, situation }: Case) =>
      twice.flatMap(([from, slot, to, others]) => {
        const [before, after] = [from, to].map(s => look(stage, ground, s).layout.places)
        if (situation !== from || !before[slot]) return []
        const at = middle(before[slot])
        return others.filter(other => after[other] && inside(at, after[other])).map(other => `${slot}, then ${other}`)
      })
    expect(wrong([...cases, ...squat], harm)).toEqual([])
  })

  it('have the way out of a car well away from its pedals', () => {
    const near = ({ layout: { places } }: Case) => {
      const { exit, gas, brake } = places
      return exit && [gas, brake].some(r => r && between(exit, r) < 48) ? ['too near'] : []
    }
    expect(wrong(roomy, near)).toEqual([])
  })
})

describe('swapping the sides', () => {
  const turned = ({ safe, ...stage }: Stage): Stage => ({
    ...stage,
    safe: { ...safe, left: safe.right, right: safe.left },
  })
  /** Previous, item, next is read from the left on both sides. So in the mirror the arrows change places. */
  const partner = (slot: Slot): Slot => (slot === 'previous' ? 'next' : slot === 'next' ? 'previous' : slot)

  it('makes a mirror image of everything', () => {
    const different = ({ stage, wishes, layout: one }: Case) => {
      const other = arrange(turned(stage), { ...wishes, side: one.side === 'left' ? 'right' : 'left' })
      const mirrored = (r?: Rect) => r && { ...r, x: stage.width - r.x - r.w }
      return [
        ...wishes.slots.filter(slot => !same(one.places[slot], mirrored(other.places[partner(slot)]))),
        ...(['region', 'lane', 'status'] as const).filter(part => !same(one[part], mirrored(other[part]))),
        ...(Math.hypot(one.rest.x + other.rest.x - stage.width, one.rest.y - other.rest.y) < 0.01 ? [] : ['stick']),
        ...(one.radius === other.radius ? [] : ['the size of the stick']),
      ]
    }
    expect(wrong(cases, different)).toEqual([])
  })

  it('leaves the arrows beside a weapon as they are read: previous, the weapon, next', () => {
    const turnedRound = ({ layout: { places } }: Case) => {
      const row = (['previous', 'item', 'next'] as const).flatMap(slot => places[slot]?.x ?? [])
      return row.every((x, i) => !i || x > row[i - 1]) ? [] : [row.join(' ')]
    }
    expect(wrong(cases, turnedRound)).toEqual([])
  })

  it('is up to the player: turning a phone round by 180 degrees does not do it', () => {
    const stage = { width: 874, height: 402, safe: { left: 62, top: 0, right: 0, bottom: 20 } }
    for (const now of [stage, turned(stage)])
      for (const side of sides) {
        const { rest, places } = look(now, { side }, 'on foot').layout
        expect(rest.x < now.width / 2).toBe(side === 'left')
        expect(places.jump!.x > now.width / 2).toBe(side === 'left')
      }
  })
})

describe('the stick', () => {
  it('rests 85 to 105 points inwards and 90 to 115 points above the lower corner', () => {
    const elsewhere = ({ stage: { width, height, safe }, layout: { rest, side } }: Case) => {
      const u = side === 'left' ? rest.x - safe.left : width - safe.right - rest.x
      const v = height - safe.bottom - rest.y
      return u >= 85 && u <= 105 && v >= 90 && v <= 115 ? [] : [`${u} inwards, ${v} above`]
    }
    expect(wrong(once(roomy), elsewhere)).toEqual([])
    // In a window that is too small for that, it is still where a thumb can walk.
    expect(wrong(once(cases), ({ layout }) => (walksAt(layout.rest, layout, false) ? [] : ['no stick']))).toEqual([])
  })

  it('begins in the lower 45 percent of its half, and in the lower 65 percent held sideways', () => {
    const elsewhere = ({ stage: { width, height, safe }, layout }: Case) => {
      const { upright, oneThumb, side } = layout
      const part = oneThumb ? 0.32 : upright ? 0.45 : 0.65
      const seen = height - safe.top - safe.bottom
      /** So many points from the side of the stick, and at this part of what you see, from below. */
      const at = (x: number, up: number) =>
        walksAt({ x: side === 'left' ? x : width - x, y: height - safe.bottom - seen * up }, layout, false)
      const inner = oneThumb ? width * 0.65 : width / 2 - 42
      const outer = (side === 'left' ? safe.left : safe.right) + 16
      const good = [outer, inner].every(x => at(x, part - 0.01) && at(x, 0.1) && !at(x, part + 0.01))
      return good && !at(oneThumb ? width * 0.7 : width / 2 + 1, 0.1) ? [] : ['walks elsewhere']
    }
    expect(wrong(once(cases), elsewhere)).toEqual([])
  })

  it('leaves your own figure in the middle alone: a finger there looks around, on every screen', () => {
    // On a phone held upright it is about 50 points wide, and a thumb aims no better than that.
    const walks = ({ stage: { width, height }, layout }: Case) => {
      const { rest, radius, oneThumb } = layout
      if (oneThumb) return [] // walks below and looks above
      const found: string[] = []
      for (const x of [width / 2 - 38, width / 2 - 20, width / 2, width / 2 + 20])
        for (let y = 0; y < height; y += 20)
          for (const at of [
            { x, y },
            { x: width - x, y },
          ]) {
            // On the smallest screens the stick itself reaches that far, and it has to do what one sees.
            const onStick = Math.hypot(at.x - rest.x, at.y - rest.y) <= radius
            if (!onStick && walksAt(at, layout, false)) found.push(`walks at ${words(at)}`)
          }
      return found
    }
    expect(wrong(once(cases), walks)).toEqual([])
  })

  it('goes by where you see yourself, but not with one thumb, which walks below and looks above', () => {
    const phone: Stage = { width: 402, height: 874, safe: { left: 0, top: 62, right: 0, bottom: 34 } }
    const { width, height } = phone
    const figure = { x: 100, y: 0, w: 80, h: height }
    const walks = (oneThumb: boolean) => {
      const layout = arrange(phone, { side: 'left', slots: walking, oneThumb })
      const { rest, radius } = layout
      // On the figure, and too far from the stick to be meant for that.
      const at = { x: 140, y: rest.y - Math.sqrt((radius + 29) ** 2 - (140 - rest.x) ** 2) }
      expect(at.x < width / 2 && at.y > layout.region.y).toBe(true)
      return [walksAt(at, layout, false), walksAt(at, layout, false, figure)]
    }
    expect(walks(false)).toEqual([true, false])
    expect(walks(true)).toEqual([true, true])
  })

  it('walks wherever you see the stick, up to the middle of the screen', () => {
    const lost = ({ stage: { width }, layout }: Case) => {
      const { rest, radius, side, lane } = layout
      return Array.from({ length: 24 }, (_, i) => ({
        x: rest.x + Math.cos((i * Math.PI) / 12) * (radius - 0.5),
        y: rest.y + Math.sin((i * Math.PI) / 12) * (radius - 0.5),
      }))
        .filter(({ x }) => (side === 'left' ? x < width / 2 - 8 : x > width / 2 + 8))
        .filter(at => at.y >= layout.region.y && !inside(at, lane) && !walksAt(at, layout, false))
        .map(at => `no stick at ${words(at)}`)
    }
    expect(wrong(once(cases), lost)).toEqual([])
  })

  it('begins well away from the edge of the glass, where phones want fingers for themselves', () => {
    const near = ({ stage: { width, safe }, layout: { region, side } }: Case) => {
      const [edge, covered] = side === 'left' ? [region.x, safe.left] : [width - region.x - region.w, safe.right]
      return edge < 46 || edge < covered + 8 ? [`${edge} points from the edge, ${covered} are covered`] : []
    }
    expect(wrong(once(cases), near)).toEqual([])
  })

  it('can be pushed all the way in every direction, wherever a thumb comes down for it', () => {
    const stuck = ({ stage, layout }: Case) => {
      const { width, height } = stage
      const { region, side, radius } = layout
      // Beside and below its region as well, up to 16 points from the edge of the glass.
      const x = side === 'left' ? 16 : region.x
      const w = region.w + (side === 'left' ? region.x : width - region.x - region.w) - 16
      const h = height - 16 - region.y
      const found: string[] = []
      for (let i = 0; i < 25; i++) {
        const from = { x: x + (w * (i % 5)) / 4, y: region.y + (h * Math.floor(i / 5)) / 4 }
        if (!walksAt(from, layout, false)) found.push(`no stick at ${words(from)}`)
        const room = reachFrom(from, stage, radius)
        for (let turn = 0; turn < 16; turn++) {
          const [dx, dy] = [Math.cos((turn * Math.PI) / 8), Math.sin((turn * Math.PI) / 8)]
          const far = rim(dx, dy, room)
          const end = { x: from.x + dx * far, y: from.y + dy * far }
          if (!inside(end, { x: 0, y: 0, w: width, h: height }, 1e-6) || far > radius + 1e-6)
            found.push(`from ${words(from)} to ${words(end)}`)
        }
      }
      return found
    }
    expect(wrong(once(cases), stuck)).toEqual([])
  })

  it('has a good way to go to each side when a thumb comes down in its region', () => {
    const short = ({ stage, layout: { region, radius } }: Case) =>
      corners(region)
        .filter(p => Math.min(...Object.values(reachFrom(p, stage, radius))) < 40)
        .map(words)
    expect(wrong(once(cases), short)).toEqual([])
  })

  it('has a way of 56 points, and a shorter one on a very small screen', () => {
    const radius = (width: number, height: number) =>
      arrange({ width, height, safe: none }, { side: 'left', slots: [] }).radius
    expect([radius(390, 844), radius(844, 390), radius(768, 1024)]).toEqual([56, 56, 56])
    for (const small of [radius(320, 568), radius(568, 320)]) {
      expect(small).toBeLessThan(56)
      expect(small).toBeGreaterThanOrEqual(44)
    }
  })

  it('leaves everything else for looking around: above it, and the whole other half', () => {
    const { layout } = look({ width: 390, height: 844, safe: none }, { side: 'left' }, 'on foot')
    for (const [x, y] of [
      [20, 300],
      [150, 440],
      [200, 700],
      [380, 830],
      [380, 10],
    ])
      expect(walksAt({ x, y }, layout, false), `${x}, ${y}`).toBe(false)
  })

  it('needs the thumb on it, or a little beside it, when it stays in its place', () => {
    for (const side of sides) {
      const { layout } = look({ width: 844, height: 390, safe: none }, { side }, 'on foot')
      const { rest, radius } = layout
      for (let turn = 0; turn < 6; turn++) {
        const at = (far: number) =>
          walksAt({ x: rest.x + Math.cos(turn) * far, y: rest.y + Math.sin(turn) * far }, layout, true)
        expect([at(0), at(radius), at(radius + 20), at(radius + 40)]).toEqual([true, true, true, false])
      }
    }
    const inTheWay = (c: Case) => corners(open(c)).flatMap(p => (walksAt(p, c.layout, true) ? [words(p)] : []))
    expect(wrong(once(roomy), inTheWay)).toEqual([])
  })
})

describe('one thumb', () => {
  it('is for a phone that is held upright. Sideways there are always two', () => {
    const stage = { width: 844, height: 390, safe: none }
    const wishes = { side: 'left', slots: situations.armed } as const
    const layout = arrange(stage, { ...wishes, oneThumb: true })
    expect(layout.oneThumb).toBe(false)
    expect(layout).toEqual(arrange(stage, wishes))
  })

  it('has all its buttons above the stick, and none farther inwards than the thumb walks', () => {
    const atTheTop: Slot[] = ['menu', 'more', 'bag', 'done', 'previous', 'item', 'next', 'map']
    const far = ({ layout }: Case) => {
      const { x, y, w } = layout.region
      return placed(layout).flatMap(([slot, r]) => {
        const reached = r.y + r.h <= y && (layout.side === 'left' ? r.x + r.w <= x + w : r.x >= x)
        return atTheTop.includes(slot) || reached ? [] : [slot]
      })
    }
    const oneThumb = cases.filter(c => c.layout.oneThumb)
    expect(wrong(oneThumb, far)).toEqual([])
  })

  it.each([
    ['in a browser', 390, 664, none],
    ['on the Home Screen', 402, 874, { left: 0, top: 62, right: 0, bottom: 34 }],
    ['of the smallest kind, between the bars of its browser', 375, 553, none],
  ])('reaches the list of all actions, the bag and Done, on a phone %s', (_, width, height, safe) => {
    for (const side of sides)
      for (const c of always({ width, height, safe }, { side, oneThumb: true })) {
        const { places, region } = c.layout
        const near = (['more', 'bag', 'done'] as const).flatMap(slot => places[slot] ?? [])
        expect(near.length, c.name).toBe(['armed', 'building'].includes(c.situation) ? 2 : 1)
        for (const { x, w, y, h } of near) {
          expect(side === 'left' ? x + w : width - x, c.name).toBeLessThan(width / 2)
          expect(y + h, c.name).toBeLessThan(region.y)
        }
      }
  })

  it('has the list at the top again where the rest needs the height', () => {
    const { places } = look({ width: 320, height: 454, safe: none }, { side: 'left', oneThumb: true }, 'on foot').layout
    expect(places.more).toEqual({ x: 320 - 14 - 76, y: 8, w: 76, h: 48 })
  })

  it('has the map on the other side, under both rows at the top, as big as for two thumbs', () => {
    const safe = { left: 0, top: 62, right: 0, bottom: 34 }
    for (const side of sides)
      for (const size of [1, 1.2]) {
        const { places } = look({ width: 402, height: 874, safe }, { side, size, oneThumb: true }, 'armed').layout
        const { x, y, w, h } = places.map!
        expect([w, h]).toEqual([104, 104])
        expect(side === 'left' ? 402 - x - w : x).toBe(14)
        expect(y).toBeGreaterThanOrEqual(places.item!.y + places.item!.h + 8)
      }
  })

  it('can walk on most of the width, and still has a side to look around', () => {
    const { layout } = look({ width: 390, height: 844, safe: none }, { side: 'left', oneThumb: true }, 'on foot')
    expect(walksAt({ x: 240, y: 800 }, layout, false)).toBe(true)
    expect(walksAt({ x: 300, y: 800 }, layout, false)).toBe(false)
  })
})

describe('bigger controls', () => {
  const places = (width: number, height: number, size?: number) =>
    look({ width, height, safe: none }, { side: 'left', size }, 'on foot').layout.places
  const jump = (width: number, height: number, size?: number) => places(width, height, size).jump!.w

  it('are as big as the player wants where there is room, and otherwise as big as they fit', () => {
    expect(jump(768, 1024, 1.5) / jump(768, 1024)).toBeCloseTo(1.5)
    const phone = jump(430, 932, 1.5) / jump(430, 932)
    expect(phone).toBeGreaterThan(1.2)
    expect(phone).toBeLessThan(1.5)
    expect(jump(320, 568, 1.5)).toBeGreaterThanOrEqual(jump(320, 568))
  })

  it('are bigger at the top, too, while the phone is upright', () => {
    const [usual, bigger] = [1, 1.5].map(size =>
      look({ width: 440, height: 956, safe: none }, { side: 'left', size }, 'driver'),
    )
    for (const slot of ['menu', 'more', 'exit', 'seat'] as const)
      expect(bigger.layout.places[slot]!.h / usual.layout.places[slot]!.h, slot).toBeCloseTo(bigger.layout.grown)
    // The map does not grow. It only makes room.
    const [before, after] = [usual, bigger].map(c => c.layout.places.map!)
    expect([after.w, after.y > before.y]).toEqual([before.w, true])
  })

  it('take the place of nothing else on a phone but a small button, and what puts something down', () => {
    const phones = [
      [360, 640, 24, 0],
      [375, 553, 0, 0],
      [375, 812, 50, 34],
      [390, 664, 0, 0],
      [390, 844, 47, 34],
      [402, 716, 0, 0],
      [402, 874, 62, 34],
      [440, 796, 0, 0],
      [440, 956, 62, 34],
    ]
    const stages: Stage[] = phones.flatMap(([width, height, top, bottom]) => [
      { width, height, safe: { left: 0, top, right: 0, bottom } },
      { width: height, height: width, safe: { left: top, top: 0, right: top, bottom: bottom && 21 } },
    ])
    // With a Sprint button as well, for whoever does not like to sprint at the rim of the stick.
    const wishes = sides.flatMap(side =>
      [false, true].flatMap(oneThumb => [1.1, 1.2, 1.3, 1.5].map(size => ({ side, oneThumb, size, sprint: true }))),
    )
    const gone = ({ stage, wishes, layout: { left, oneThumb } }: Case) => {
      const before = arrange(stage, { ...wishes, size: 1 }).left
      // With one thumb the small one is above the stick, where there is room for it.
      return left.filter(slot => !before.includes(slot) && (oneThumb || slot !== 'third'))
    }
    const bigger = stages.flatMap(stage => wishes.flatMap(wish => always(stage, wish)))
    expect(wrong(bigger, gone)).toEqual([])
  })

  it('get higher for one thumb, which has no room to the side', () => {
    const [usual, bigger] = [1, 1.5].map(
      size => look({ width: 402, height: 874, safe: none }, { side: 'left', oneThumb: true, size }, 'on foot').layout,
    )
    for (const slot of ['jump', 'duck', 'interact', 'auto', 'recenter', 'more'] as const) {
      const [a, b] = [usual.places[slot]!, bigger.places[slot]!]
      expect([b.x, b.w, b.h / a.h], slot).toEqual([a.x, a.w, expect.closeTo(bigger.grown)])
    }
    expect(bigger.grown).toBeGreaterThan(1.3)
  })

  it('tell how much bigger they are, so that nobody wonders why the rest of their wish does nothing', () => {
    const grown = (width: number, height: number, size?: number) =>
      look({ width, height, safe: none }, { side: 'left', size }, 'on foot').layout.grown
    expect([grown(390, 844), grown(768, 1024, 1.3), grown(320, 568, 1.5)]).toEqual([1, 1.3, 1])
    expect(grown(390, 844, 1.5)).toBeCloseTo(jump(390, 844, 1.5) / jump(390, 844))
  })

  it('never get smaller than usual, nor bigger than one and a half times', () => {
    expect(jump(768, 1024, 0.3)).toBe(jump(768, 1024))
    expect(jump(768, 1024, 9)).toBe(jump(768, 1024, 1.5))
  })

  it.each([667, 720, 844, 932])('stay in their order on a screen of %i points, however high it is', width => {
    /** Where the button is for what you can do here: above the others, or beside them on a very low screen. */
    const where = (height: number) => {
      const { interact, duck } = places(width, height, 1.5)
      return !interact ? 'nowhere' : interact.y + interact.h <= duck!.y ? 'above' : 'beside'
    }
    const changes: string[] = []
    // As if the bars of a browser were sliding away.
    for (let height = 262; height <= 440; height++) if (where(height) !== changes.at(-1)) changes.push(where(height))
    expect(changes).toEqual(['beside', 'above'])
  })
})

/** What an editor does: somebody drags a control there, and that is refused where it has problems. */
function drag(c: Case, slot: Slot, to: Rect): Case | undefined {
  const { stage, wishes, layout } = c
  const wish = wishFor(slot, to, stage, wishes)
  if (!wish || problems(layout, { [slot]: to }).length) return
  const custom: Custom = { ...wishes.custom, [slot]: wish }
  return { ...c, wishes: { ...wishes, custom }, layout: arrange(stage, { ...wishes, custom }) }
}
/** The same wishes on another screen, or on the other side. */
const again = ({ wishes }: Case, on: Stage, other?: Partial<Wishes>) => arrange(on, { ...wishes, ...other })

describe('a control that the player has moved', () => {
  const phone: Stage = { width: 402, height: 874, safe: { left: 0, top: 62, right: 0, bottom: 34 } }
  /** The same phone while Safari shows its bars, and a very small one. */
  const browser: Stage = { width: 402, height: 714, safe: none }
  const small: Stage = { width: 320, height: 568, safe: none }

  it('stays exactly where it was put, as big as it was made', () => {
    const { any, one } = dice(7)
    const lost: string[] = []
    let kept = 0
    for (let i = 0; i < 1500; i++) {
      const c = one(cases)
      const { width, height, safe } = c.stage
      // The arrows beside a weapon have a test of their own.
      const [slot, r] = one(placed(c.layout).filter(([slot]) => slot !== 'previous' && slot !== 'next'))
      const k = any(1, 1.3)
      const [w, h] = [r.w * k, r.h * k]
      const x = any(safe.left + 14, width - safe.right - 14 - w)
      const y = any(safe.top + (height > width && safe.top ? 20 : 8), height - safe.bottom - 16 - h)
      const moved = drag(c, slot, { x, y, w, h })
      if (!moved) continue
      kept++
      if (!same(moved.layout.places[slot], { x, y, w, h })) lost.push(`${c.name}: ${slot}`)
    }
    expect(lost).toEqual([])
    expect(kept).toBeGreaterThan(300)
  })

  it('has the same distance from its corner on a larger screen', () => {
    const large: Stage = { ...phone, width: 440, height: 956 }
    // The first one is the highest above the thumb.
    for (const side of sides)
      for (const oneThumb of [false, true])
        for (const slot of [oneThumb ? 'third' : 'sprint', 'item'] as const) {
          const c = look(phone, { side, oneThumb }, 'armed')
          // With one thumb, the map is right below the weapon.
          const was = shifted(c.layout.places[slot]!, 0, slot !== 'item' ? -40 : oneThumb ? 170 : 60)
          const now = again(drag(c, slot, was)!, large, { slots: [slot] }).places[slot]!
          // Buttons are at the corner of the thumb that acts, or of the only one. What is at the top never changes.
          const atRight = (side === 'left') !== (oneThumb && slot !== 'item')
          const name = `${slot}, stick ${side}${oneThumb ? ', one thumb' : ''}`
          expect(now.x - was.x, name).toBeCloseTo(atRight ? 440 - 402 : 0)
          expect(now.y - was.y, name).toBeCloseTo(slot === 'item' ? 0 : 956 - 874)
        }
  })

  it('keeps its distance from what a camera or a bar covers', () => {
    const c = look(phone, { side: 'left' }, 'armed')
    const to = shifted(c.layout.places.main!, -10, -200)
    const now = again(drag(c, 'main', to)!, { ...phone, safe: { left: 0, top: 62, right: 30, bottom: 60 } })
    // There were 14 points free at the side. Now there are 6 beside the 30 that are covered.
    expect(now.places.main!.x).toBeCloseTo(to.x - 22)
    expect(now.places.main!.y).toBeCloseTo(to.y - 26)
  })

  it('comes back onto the screen when the screen is smaller', () => {
    const c = look({ width: 768, height: 1024, safe: none }, { side: 'left' }, 'on foot')
    const { x, y } = again(drag(c, 'jump', { x: 420, y: 640, w: 60, h: 60 })!, small).places.jump!
    // As far to the left as it goes, and as high above the lower edge as the player wanted.
    expect(x).toBeGreaterThanOrEqual(6)
    expect(x).toBeLessThan(20)
    expect(small.height - y).toBeCloseTo(1024 - 640)
  })

  it('goes back to its usual place where the new one would be on the stick or in the free view', () => {
    const c = look({ width: 1024, height: 768, safe: none }, { side: 'left' }, 'on foot')
    const on = { width: 667, height: 375, safe: none }
    const one = drag(c, 'jump', { x: 700, y: 540, w: 60, h: 60 })!
    const two = drag(one, 'duck', { x: 630, y: 630, w: 52, h: 52 })!
    const three = drag(two, 'more', { x: 800, y: 8, w: 76, h: 48 })!
    const [now, usual] = [again(three, on), again(c, on)]
    expect(now.places.jump).toEqual(usual.places.jump)
    expect(now.places.duck).toEqual(usual.places.duck)
    // The third one keeps its new place all the same.
    expect(now.places.more!.x).toBeCloseTo(800 - (1024 - 667))
    expect(now.left).toEqual([])
  })

  it('cannot stand in the middle, where people aim, nor beside it, where a thumb comes down to look around', () => {
    // Held sideways: 32 points towards the stick, and twice as many towards the buttons.
    for (const side of sides) {
      const c = look({ width: 844, height: 390, safe: none }, { side }, 'on foot')
      const { lane } = c.layout
      const [walks, acts] = side === 'left' ? [lane.x, lane.x + lane.w] : [lane.x + lane.w, lane.x]
      expect([Math.abs(walks - 422), Math.abs(acts - 422)], side).toEqual([32, 64])
      expect(Math.sign(acts - walks)).toBe(side === 'left' ? 1 : -1)
    }
  })

  it('makes room for a button that was not there when it was moved, and nothing else moves with it', () => {
    for (const side of sides) {
      const c = look(phone, { side }, 'on foot')
      const { places } = c.layout
      // Somebody has put Crouch beside Actions, and the map a little lower. Now they build, and there is Done.
      const done = look(phone, { side }, 'building').layout.places.done!
      const duck = drag(c, 'duck', { ...places.duck!, x: done.x, y: done.y })!
      const both = drag(duck, 'map', shifted(places.map!, 0, 90))!
      expect(both.layout.places.duck).toMatchObject({ x: done.x, y: done.y })
      const { slots } = look(phone, { side }, 'building').wishes
      const builds = again(both, phone, { slots })
      expect(builds.places.done).toEqual(done)
      expect(builds.places.duck).toEqual(places.duck)
      expect(builds.places.map).toEqual(shifted(places.map!, 0, 90))
      expect(builds.left).toEqual([])
    }
  })

  it('makes room one after the other, when what goes back to its place finds something else there', () => {
    const walks = look(phone, { side: 'left' }, 'on foot')
    const slots: Slot[] = [...walks.wishes.slots, 'sprint']
    const c = { ...walks, wishes: { ...walks.wishes, slots }, layout: again(walks, phone, { slots }) }
    const { places } = c.layout
    const building = look(phone, { side: 'left' }, 'building')
    const done = building.layout.places.done!
    const duck = drag(c, 'duck', { ...places.duck!, x: done.x, y: done.y })!
    // Sprint is where Crouch was, and nobody would miss it as much. It goes back as well, and is not left out.
    const three = drag(drag(duck, 'sprint', places.duck!)!, 'map', shifted(places.map!, 0, 90))!
    const builds = again(three, phone, { slots: [...building.wishes.slots, 'sprint'] })
    expect(builds.places).toMatchObject({ done, duck: places.duck, sprint: places.sprint })
    expect(builds.places.map).toEqual(shifted(places.map!, 0, 90))
    expect(builds.left).toEqual([])
  })

  it('never covers the menu on a narrower screen, because that is the way to put everything back', () => {
    const c = look({ width: 430, height: 932, safe: none }, { side: 'left' }, 'armed')
    const { bag, menu } = c.layout.places
    // Somebody likes the bag beside the menu.
    const moved = drag(c, 'bag', { ...bag!, x: menu!.x + menu!.w + 8 })!
    expect(again(moved, small).places.menu).toEqual(again(c, small).places.menu)
  })

  it('never takes away the button for what you can do here when the browser shows its bars', () => {
    const c = look(phone, { side: 'left' }, 'armed')
    const { item, sprint } = c.layout.places
    // Somebody likes the weapon near the thumb, right above the other buttons.
    const moved = drag(c, 'item', { ...item!, y: sprint!.y - 8 - item!.h })!
    expect(moved.layout.left).toEqual([])
    expect(again(moved, browser).places.interact).toBeDefined()
  })

  it('never takes away one of the most important ones, on no other screen', () => {
    const { any, one } = dice(11)
    const found: string[] = []
    for (let player = 0; player < 300; player++) {
      let c = look(phone, { side: one(sides) }, one(Object.keys(situations)))
      for (let i = 0; i < 2; i++) {
        // The page does not let anybody move the menu and the map.
        const [slot, r] = one(placed(c.layout).filter(([slot]) => slot !== 'menu' && slot !== 'map'))
        const [x, y] = [any(14, phone.width - 14 - r.w), any(70, phone.height - 50 - r.h)]
        c = drag(c, slot, { ...r, x, y }) ?? c
      }
      const moved = Object.keys(c.wishes.custom ?? {}).join(' and ')
      for (const on of [browser, small])
        for (const slot of missing({ layout: again(c, on) }))
          found.push(`no ${slot} on ${on.width}x${on.height} after moving ${moved}`)
    }
    expect(found.slice(0, 6)).toEqual([])
  })

  it('changes sides together with all the others', () => {
    const c = look(phone, { side: 'left' }, 'armed')
    const to = shifted(c.layout.places.duck!, -90, -200)
    const { x, y } = again(drag(c, 'duck', to)!, phone, { side: 'right' }).places.duck!
    expect(x + to.w).toBeCloseTo(phone.width - to.x)
    expect(y).toBeCloseTo(to.y)
  })

  it.each(sides)('leaves the arrows beside a weapon as they are read, from the %s side to the other one', side => {
    let c = look(phone, { side }, 'armed')
    // All three go down by the same way, one after the other.
    for (const slot of ['previous', 'item', 'next'] as const)
      c = drag(c, slot, shifted(c.layout.places[slot]!, 0, 180))!
    for (const now of sides) {
      const { previous, item, next } = again(c, phone, { side: now }).places
      const order = Object.entries({ previous, item, next }).sort(([, a], [, b]) => a!.x - b!.x)
      expect(order.map(([slot, r]) => `${slot} at ${r!.y}`)).toEqual(['previous at 318', 'item at 318', 'next at 318'])
    }
  })

  it('can be made bigger and smaller, but never smaller than 48 points', () => {
    const at = (size: number) =>
      arrange(phone, { side: 'left', slots: ['jump'], custom: { jump: { u: 90, v: 290, size } } }).places.jump!
    expect(at(1)).toMatchObject({ w: 60, h: 60 })
    expect(at(SIZES[1])).toMatchObject({ w: 120, h: 120 })
    expect(at(99)).toEqual(at(SIZES[1]))
    for (const size of [SIZES[0], 0.1, 0, -5]) expect(at(size)).toMatchObject({ w: 48, h: 48 })
    // It grows round its middle.
    expect(middle(at(2))).toEqual(middle(at(1)))
  })

  it('can be looked up by itself, before anybody knows what is in its way', () => {
    const { stage, wishes, layout } = look(phone, { side: 'left' }, 'armed')
    const at = (to: Rect) => placeOf('jump', wishFor('jump', to, stage, wishes)!, stage, wishes)
    const free = shifted(layout.places.jump!, 0, -280)
    const onTheStick = { x: 90, y: 700, w: 72, h: 72 }
    expect([free, onTheStick, layout.places.duck!].filter(to => !same(at(to), to))).toEqual([])
    // Not over an edge, and never smaller than a finger needs.
    expect(at({ x: 500, y: -90, w: 60, h: 60 })).toEqual({ x: 402 - 14 - 60, y: 62 + 20, w: 60, h: 60 })
    expect(at({ x: 200, y: 300, w: 20, h: 20 })).toMatchObject({ w: 48, h: 48 })
    // Only one thumb needs a button for walking on.
    expect(placeOf('auto', { u: 90, v: 400, size: 1 }, stage, wishes)).toBeUndefined()
  })

  it('is not remembered when this screen does not have it', () => {
    const to = { x: 100, y: 300, w: 60, h: 52 }
    expect(wishFor('auto', to, phone, { side: 'left' })).toBeUndefined()
    expect(wishFor('auto', to, phone, { side: 'left', oneThumb: true })).toBeDefined()
    // Moved while one thumb did everything. For two there is no such button.
    const custom = { auto: { u: 90, v: 400, size: 1 } }
    expect(arrange(phone, { side: 'left', slots: ['auto'], custom })).toMatchObject({ places: {}, left: ['auto'] })
  })

  it('does no harm with numbers that make no sense, from an old or broken store', () => {
    const { one } = dice(3)
    const numbers = [0, 1, -1, 24, 200, 1e9, -1e9, Number.MAX_VALUE]
    const crazy = (): Moved => ({ u: one(numbers), v: one(numbers), size: one(numbers) })
    const all = [phone, small, { width: 568, height: 320, safe: none }].flatMap(stage =>
      Object.keys(situations).flatMap(situation =>
        Array.from({ length: 20 }, () => {
          const slots = [...situations[situation], 'stick', 'nonsense']
          const custom: Custom = Object.fromEntries(slots.map(slot => [slot, crazy()]))
          return look(stage, { side: one(sides), custom }, situation)
        }),
      ),
    )
    const bad = ({ stage: { width, height, safe }, layout, wishes: { slots } }: Case) => {
      const rects = placed(layout)
      const area = { x: safe.left, y: safe.top, w: width - safe.left - safe.right, h: height - safe.top - safe.bottom }
      return [
        ...(rects.length + layout.left.length === slots.length ? [] : ['one is lost']),
        ...rects.flatMap(([slot, r], i) => [
          ...(corners(r).every(p => inside(p, area)) && Math.min(r.w, r.h) >= 48 ? [] : [slot]),
          ...(rects.slice(i + 1).some(([, q]) => between(r, q) < 7.5) ? [`${slot} is too near`] : []),
          ...(overlap(r, layout.region) || overlap(r, layout.lane) ? [`${slot} is in the way`] : []),
        ]),
        ...(walksAt(layout.rest, layout, false) ? [] : ['no stick']),
      ]
    }
    expect(wrong(all, bad)).toEqual([])
  })
})

describe('a stick that the player has moved', () => {
  const stages: Stage[] = [
    { width: 390, height: 844, safe: covered.upright[2] },
    { width: 844, height: 390, safe: covered.sideways[2] },
    { width: 844, height: 390, safe: covered.sideways[3] },
  ]
  const all = stages.flatMap(stage => sides.map(side => look(stage, { side }, 'on foot')))
  /** Somebody drags it so far inwards and down, and makes it so many times bigger. */
  const drop = ({ stage, wishes, layout: { rest, radius, side } }: Case, inwards: number, down: number, times = 1) => {
    const r = radius * times
    const x = rest.x + (side === 'left' ? inwards : -inwards)
    const to = { x: x - r, y: rest.y + down - r, w: 2 * r, h: 2 * r }
    return arrange(stage, { ...wishes, custom: { stick: wishFor('stick', to, stage, wishes) } })
  }

  it('rests exactly where it was put, as big as it was made', () => {
    for (const c of all) {
      const { rest, radius } = drop(c, 25, -30, 1.25)
      expect(rest.x - c.layout.rest.x).toBeCloseTo(c.layout.side === 'left' ? 25 : -25)
      expect(rest.y - c.layout.rest.y).toBeCloseTo(-30)
      expect(radius / c.layout.radius).toBeCloseTo(1.25)
    }
  })

  it('stays where thumbs can walk, and keeps a sensible size', () => {
    const lost = (c: Case) =>
      [drop(c, -900, 900, 0), drop(c, 9000, -9000, 50)]
        .filter(({ rest, clear, radius }) => !inside(rest, clear, 1e-6) || radius < 40 || radius > 90)
        .map(({ rest, radius }) => `at ${words(rest)}, ${radius} points`)
    expect(wrong(all, lost)).toEqual([])
  })

  it('can still be pushed all the way to every side when it stays in its place', () => {
    const short = (c: Case) =>
      [1, 1.5].flatMap(times => {
        // As far into the corner as it goes.
        const { rest, radius } = drop(c, -80, 80, times)
        const room = Math.min(rest.x, c.stage.width - rest.x, c.stage.height - rest.y)
        return room < radius ? [`${room} of ${radius} points`] : []
      })
    expect(wrong(all, short)).toEqual([])
  })

  it('leaves the way from the middle to the buttons free when it stays in its place', () => {
    const inTheWay = (c: Case) => {
      // As far inwards and up as it goes.
      const layout = drop(c, 400, -400)
      const { x, y, w, h } = open(c)
      const points = Array.from({ length: 121 }, (_, i) => ({
        x: x + ((i % 11) * w) / 10,
        y: y + (Math.floor(i / 11) * h) / 10,
      }))
      const walks = points.filter(p => walksAt(p, layout, true))
      return walks.length ? [`walks at ${walks.length} of 121 points`] : []
    }
    expect(wrong(all, inTheWay)).toEqual([])
  })
})

describe('what is wrong with a layout while somebody changes it', () => {
  const { layout } = look({ width: 390, height: 844, safe: none }, { side: 'left' }, 'armed')
  const { places } = layout

  it('is nothing as long as everything is where it usually is', () => {
    expect(wrong(cases, c => problems(c.layout, c.layout.places).map(p => `${p.slot} and ${p.with}`))).toEqual([])
    expect(problems(layout, {})).toEqual([])
  })

  it('is everything that is too near to the control that was moved, and nothing else', () => {
    const { any, one } = dice(5)
    let found = 0
    for (let i = 0; i < 400; i++) {
      const c = one(cases)
      const [slot, r] = one(placed(c.layout))
      const [x, y] = [any(-20, c.stage.width), any(-20, c.stage.height)]
      const to = { x, y, w: r.w * any(0.8, 2), h: r.h * any(0.8, 2) }
      const near = [
        ...placed(c.layout).flatMap(([other, q]) => (other !== slot && between(to, q) < 7.5 ? [other] : [])),
        ...(between(to, c.layout.clear) < 0 ? ['stick'] : []),
        ...(between(to, c.layout.lane) < 0 ? ['view'] : []),
      ]
      const told = problems(c.layout, { [slot]: to })
      expect(told.map(p => p.with).sort(), c.name).toEqual(near.sort())
      expect(told.every(p => p.slot === slot)).toBe(true)
      found += near.length
    }
    expect(found).toBeGreaterThan(200)
  })

  it('is a control where the thumb walks, or where the view stays free', () => {
    const at = (x: number, y: number) => problems(layout, { horn: { x: x - 24, y: y - 24, w: 48, h: 48 } })
    expect(at(120, 700)).toEqual([{ slot: 'horn', with: 'stick' }])
    // Where you aim, a little before that, and from there to the buttons.
    for (const x of [195, 159, 350]) expect(at(x, 422)).toEqual([{ slot: 'horn', with: 'view' }])
  })

  it('goes by where the others are now, and not by where they were', () => {
    // Jump goes up, and Crouch takes the place that it has left.
    const jump = shifted(places.jump!, 0, -270)
    const duck = { ...places.duck!, y: places.jump!.y }
    expect(problems(layout, { duck })).toContainEqual({ slot: 'duck', with: 'jump' })
    expect(problems(layout, { jump, duck })).toEqual([])
    // Both were moved to the same place.
    expect(problems(layout, { jump, duck: jump })).toEqual([
      { slot: 'jump', with: 'duck' },
      { slot: 'duck', with: 'jump' },
    ])
  })
})

describe('a page with hardly any room', () => {
  it.each([
    [0, 0],
    [1, 1],
    [100, 180],
    [200, 640],
    [568, 100],
  ])('shows only what fits, and nothing breaks, at %i by %i points', (width, height) => {
    const screen = { x: 0, y: 0, w: width, h: height }
    for (const side of sides)
      for (const { layout } of always({ width, height, safe: none }, { side, size: 1.5 })) {
        const outside = placed(layout).filter(([, r]) => corners(r).some(p => !inside(p, screen)))
        expect(outside).toEqual([])
        const numbers = [layout.region, layout.lane, layout.status, layout.rest].flatMap(o => Object.values(o))
        expect([...numbers, layout.radius].every(Number.isFinite)).toBe(true)
      }
  })
})

describe('two boxes', () => {
  const box = { x: 100, y: 100, w: 50, h: 50 }

  it('do not overlap when they only touch each other, and are not too near when they are 8 apart', () => {
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const at = (far: number) => shifted(box, dx * far, dy * far)
      expect([overlap(box, at(50)), overlap(box, at(49))]).toEqual([false, true])
      expect([overlap(box, at(58), 8), overlap(box, at(57), 8)]).toEqual([false, true])
    }
    // It takes both directions.
    expect([overlap(box, shifted(box, 20, 90)), overlap(box, shifted(box, 90, 20))]).toEqual([false, false])
  })

  it('have their edges to themselves, and a finger may slip a little when that is allowed', () => {
    for (const p of corners(box)) expect(inside(p, box)).toBe(true)
    for (const [x, y] of [
      [99, 120],
      [151, 120],
      [120, 99],
      [120, 151],
    ]) {
      expect(inside({ x, y }, box)).toBe(false)
      expect(inside({ x, y }, box, 1)).toBe(true)
    }
  })
})
