/**
 * Where the controls are on a screen of a given size. Everything is worked out from two corners: the one of the thumb
 * that walks and the one of the thumb that acts. Swapping the sides swaps the corners, and never what a drag means.
 */
import { clamp, type Point, type Sides } from './axes.ts'

export type Side = 'left' | 'right'

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/** The part of the screen that shows the realm, and how much of each side a camera, a bar or a round corner covers. */
export interface Stage {
  width: number
  height: number
  safe: Sides
}

/** Places for controls. Those that are never needed at the same time share one: firing, and placing a piece. */
export type Slot =
  | 'menu'
  | 'more'
  | 'bag'
  | 'done'
  | 'previous'
  | 'item'
  | 'next'
  | 'jump'
  | 'duck'
  | 'main'
  | 'second'
  | 'third'
  | 'interact'
  | 'choose'
  | 'sprint'
  | 'auto'
  | 'recenter'
  | 'gas'
  | 'brake'
  | 'handbrake'
  | 'horn'
  | 'boost'
  | 'exit'
  | 'seat'
  | 'map'

/** Where a player has moved a control: how far its middle is from its corner, and how much bigger it is. */
export interface Moved {
  u: number
  v: number
  size: number
}
/** `stick` is where the stick rests. */
export type Custom = Partial<Record<Slot | 'stick', Moved>>

export interface Wishes {
  side: Side
  /** What should be there, the most important first. */
  slots: readonly Slot[]
  /** Everything for one thumb, on the side of the stick. Only on a screen that is held upright. */
  oneThumb?: boolean
  /** 1 is the usual size. */
  size?: number
  /** There has to be room for a Sprint button. */
  sprint?: boolean
  custom?: Custom
}

export interface Layout {
  upright: boolean
  oneThumb: boolean
  side: Side
  /** A finger that comes down here walks. */
  region: Rect
  /** The same and what is between that and the middle of the screen. No control comes in here. */
  clear: Rect
  /** Where the stick rests, and how far it can be pushed. */
  rest: Point
  radius: number
  places: Partial<Record<Slot, Rect>>
  /** What has no room of its own. The list of all actions has it. */
  left: Slot[]
  /** Between the middle and the buttons, always free for dragging. */
  lane: Rect
  /** Where a line of text about the realm fits. */
  status: Rect
  /** Where the last lines of the chat fit. Nowhere, when a player has put buttons everywhere. */
  log?: Rect
  /** How many times bigger than usual the controls are. Less than the player wants where there is no room for that. */
  grown: number
}

/** No control is smaller, and none is nearer to another. */
export const SMALLEST = 48
export const APART = 8
/** So near to an edge a thumb cannot push the stick that way, and a phone may take the finger for itself. */
const EDGE = 46
/** Your own figure stands in the middle, as wide as this to each side with some room for a finger that aims badly. */
const FIGURE = 40
/** So far beside the stick that you see it still takes a thumb that does not look. */
const ROOM = 28

export const overlap = (a: Rect, b: Rect, apart = 0) =>
  a.x < b.x + b.w + apart && b.x < a.x + a.w + apart && a.y < b.y + b.h + apart && b.y < a.y + a.h + apart

export const inside = ({ x, y }: Point, r: Rect, slack = 0) =>
  x >= r.x - slack && x <= r.x + r.w + slack && y >= r.y - slack && y <= r.y + r.h + slack

const middle = (r: Rect): Point => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 })

/** From which corner a place is measured, how far inwards and away from the edge it begins, and its size. */
type Place = readonly [corner: 'act' | 'walk' | 'top act' | 'top walk', u: number, v: number, w: number, h: number]

/** How high the row at the top is, and how high each row above the stick with what is free below it. */
const [TOP, ROW] = [48, 60]

/**
 * Everything at the top. The first row is always there, the second one for what is needed at times. `high` is what is
 * left for a map above the stick, and `grown` how many times bigger than here the first row will be.
 */
function above(upright: boolean, wide: number, high: number, grown: number): Partial<Record<Slot, Place>> {
  // Previous, item, next: that order is for reading, so it does not turn round with the sides. See `place`.
  const strip = (u: number, v: number) => ({
    previous: ['top act', u, v, 48, 48] as Place,
    item: ['top act', u + 56, v, 104, 48] as Place,
    next: ['top act', u + 168, v, 48, 48] as Place,
  })
  const all = {
    menu: ['top walk', 0, 0, 64, 48] as Place,
    more: ['top act', 0, 0, 76, 48] as Place,
    bag: ['top act', 84, 0, 60, 48] as Place,
    done: ['top act', 84, 0, 60, 48] as Place,
  }
  if (upright) {
    // Beside the second row, or below it where that is too long.
    const rows = wide >= 216 * grown + APART + 104 ? TOP : TOP + APART + TOP
    return {
      ...all,
      ...strip(0, 56),
      exit: ['top act', 0, 56, 96, 48],
      seat: ['top act', 104, 56, 72, 48],
      map: ['top walk', 0, rows * grown + APART, 104, 104],
    }
  }
  const row = strip(152, 0)
  const map = Math.min(104, high)
  return {
    ...all,
    ...(map >= 64 ? { map: ['top walk', 72, 0, map, map] as Place } : {}),
    ...(wide >= 560 ? row : { item: ['top act', 152, 0, 104, 48] as Place }),
    exit: ['top act', 84, 0, 96, 48],
    seat: ['top act', 188, 0, 72, 48],
  }
}

/** Round the place where the acting thumb rests. `wide` is how far inwards buttons may go, `high` how far up. */
function around(upright: boolean, wide: number, high: number): Partial<Record<Slot, Place>> {
  // Where two do not fit side by side, one is above the other.
  const beside = wide >= 2 * SMALLEST + APART
  const pedal = beside ? Math.min(72, (wide - APART) / 2) : SMALLEST
  // On a very low screen what you can do here goes beside the other buttons, and not above them. Held upright there is
  // no room for that. Then it goes to the top, below the row with the way out of a car.
  const low = high < 187.9
  const [corner, u, v] = !low
    ? (['act', 0, 138] as const)
    : upright
      ? (['top act', 0, 112] as const)
      : (['act', 140, 64] as const)
  const text = clamp(wide - u - 56, low && !upright ? 64 : 88, 176)
  return {
    jump: ['act', 0, 0, 60, 60],
    second: ['act', 68, 0, 48, 48],
    third: ['act', 124, 0, 48, 48],
    duck: ['act', 0, 70, 52, 52],
    main: ['act', 68, 64, 64, 64],
    interact: [corner, u, v, text, 50],
    choose: [corner, u + text + 8, v + 1, 48, 48],
    gas: ['act', 0, 0, pedal, 80],
    brake: beside ? ['act', pedal + 8, 0, pedal, 64] : ['act', 0, 88, pedal, 64],
    // Under the button that got you in, so that tapping that twice does nothing.
    handbrake: ['act', 56, 136, 52, 52],
    horn: ['act', 0, 88, 48, 48],
    boost: ['act', pedal + 8, 74, 60, 52],
    sprint: upright ? ['act', 0, 198, 60, 48] : ['act', 180, 0, 60, 48],
  }
}

/**
 * For one thumb: in rows above the stick, on the same side. `from` is where the stick ends. With only four rows, the
 * list of all actions and the bag stay at the top, on the other side. Otherwise a map goes there, `below` two rows.
 */
function stacked(from: number, wide: number, rows: number, below: number): Partial<Record<Slot, Place>> {
  const text = clamp(wide - 56, 88, 176)
  const half = Math.min(112, (wide - APART) / 2)
  const pedal = Math.min(72, half)
  const row = (n: number) => from + APART + n * ROW
  const more = rows > 4
  const hands = row(more ? 4 : 3)
  return {
    jump: ['walk', 0, row(0), 60, 52],
    duck: ['walk', 68, row(0), 52, 52],
    sprint: ['walk', 128, row(0), 52, 52],
    interact: ['walk', 0, row(1), text, 52],
    choose: ['walk', text + 8, row(1), 48, 52],
    auto: ['walk', 0, row(2), half, 52],
    recenter: ['walk', half + 8, row(2), half, 52],
    ...(more
      ? {
          more: ['walk', 0, row(3), 76, 52],
          bag: ['walk', 84, row(3), 60, 52],
          done: ['walk', 84, row(3), 60, 52],
          map: ['top act', 0, below, 104, 104],
        }
      : {}),
    main: ['walk', 0, hands, 60, 52],
    second: ['walk', 68, hands, 52, 52],
    third: ['walk', 128, hands, 52, 52],
    gas: ['walk', 0, row(0), pedal, 52],
    brake: ['walk', pedal + 8, row(0), pedal, 52],
    horn: ['walk', 0, row(1), 52, 52],
    handbrake: ['walk', 60, row(1), 52, 52],
    boost: ['walk', 120, row(1), 60, 52],
    seat: ['walk', 0, row(2), half, 52],
    // Where Center is once you are out, so that a second tap makes nobody walk on.
    exit: ['walk', half + 8, row(2), half, 52],
  }
}

/** Nobody could play without these. A wish about another one never takes them away. */
const NEEDED = new Set<Slot>([
  'menu',
  'more',
  'done',
  'jump',
  'duck',
  'interact',
  'main',
  'gas',
  'brake',
  'exit',
  'auto',
  'recenter',
])

/** Whether these are placed one after the other from left to right, on both sides alike. */
const strip = new Set<Slot>(['previous', 'item', 'next'])

/** Where controls may be. A little away from the edges, because fingers there are often meant for the phone. */
export const boxOf = ({ width, height, safe }: Stage): Sides => ({
  left: Math.max(safe.left + 6, 14),
  // In an app from the Home Screen, some versions of iOS blur what is right under the clock.
  top: height > width && safe.top ? safe.top + 20 : Math.max(safe.top + 6, 8),
  right: width - Math.max(safe.right + 6, 14),
  bottom: height - Math.max(safe.bottom + 6, 16),
})

/** What a screen gives and the player wants, before anything is put anywhere. */
type Ground = Omit<Wishes, 'slots' | 'custom'>

function measure(stage: Stage, wishes: Ground) {
  const { width, height, safe } = stage
  const upright = height >= width
  const oneThumb = upright && !!wishes.oneThumb
  const leftHanded = wishes.side === 'left'
  const box = boxOf(stage)
  const seen = height - safe.top - safe.bottom
  const share = oneThumb ? 0.32 : upright ? 0.45 : 0.65
  const top = safe.top + seen * (1 - share)
  const outer = Math.max(EDGE, (leftHanded ? safe.left : safe.right) + APART)
  const lower = (inner: number): Rect => ({
    x: leftHanded ? outer : width - inner,
    y: top,
    w: inner - outer,
    h: height - Math.max(EDGE, safe.bottom + 12) - top,
  })
  const clear = lower(oneThumb ? width * 0.66 : width / 2 - APART)
  // Whoever puts a finger on the figure wants to look around. With one thumb that is above, and walking below.
  const region = oneThumb ? clear : lower(width / 2 - FIGURE)
  const radius = Math.min(width, height) < 340 ? 48 : 56

  // The view stays free in the middle, and from there to the buttons.
  const act = leftHanded ? 1 : -1
  const past = oneThumb ? -4 : 32
  const lane = upright
    ? { x: leftHanded ? width / 2 - past : 0, y: height / 2 - 24, w: width / 2 + past, h: 64 }
    : { x: width / 2 - 32 - (leftHanded ? 0 : 32), y: box.top + 56, w: 96, h: height - box.top - 56 }
  const edge = leftHanded ? box.right : box.left
  const wide = upright ? Math.abs(edge - width / 2) - 2 : Math.abs(edge - (width / 2 + act * 64)) - APART
  const high = box.bottom - (upright ? lane.y + lane.h + 1 : box.top + 56)
  const beneath = leftHanded ? width / 2 - box.left : box.right - width / 2
  // For one thumb: above the stick, and as many rows of buttons as there can be between that and the row at the top.
  const [from, room] = [box.bottom - top, top - box.top - APART]
  const rows = room >= TOP + 5 * ROW ? 5 : 4
  // Bigger ones leave room for the second row at the top as well, which is there while you build. For two thumbs they
  // leave it for the button that says what you can do, for the other choices beside that, and for Sprint. See `around`.
  const [upwards, inwards] = !wishes.sprint ? [188, 144] : upright ? [246, 144] : [188, 240]
  const most = oneThumb ? room / (TOP + (rows + 1) * ROW) : Math.min(high / upwards, wide / inwards)
  const grown = clamp(wishes.size ?? 1, 1, clamp(most, 1, 1.5))
  const table = {
    ...above(upright, box.right - box.left, top - box.top - 4, upright ? grown : 1),
    ...(oneThumb
      ? stacked(from, beneath, rows, (TOP + APART + TOP) * grown + APART)
      : around(upright, wide / grown, high / grown)),
  }

  /** From a corner to the screen. */
  const put = (corner: Place[0], u: number, v: number, w: number, h: number): Rect => {
    const atRight = corner.endsWith('act') === leftHanded
    const x = atRight ? box.right - u - w : box.left + u
    return { x, y: corner.startsWith('top') ? box.top + v : box.bottom - v - h, w, h }
  }
  /** Where the player wants it, as far as this screen allows. */
  const own = (slot: Slot, at: Moved): Rect | undefined => {
    const place = table[slot]
    if (!place) return
    const [corner, , , w, h] = place
    const k = clamp(at.size, ...SIZES)
    const high = corner === 'walk' ? h * grown : h
    const size = [Math.max(SMALLEST, w * k), Math.max(SMALLEST, high * k)] as const
    const r = put(corner, at.u - size[0] / 2, at.v - size[1] / 2, ...size)
    return { ...r, x: clamp(r.x, box.left, box.right - r.w), y: clamp(r.y, box.top, box.bottom - r.h) }
  }

  /** Where it usually is. */
  const usual = (slot: Slot): Rect | undefined => {
    const place = table[slot]
    if (!place) return
    const [corner, u, v, w, h] = place
    // Above the stick there is no room to the side, so buttons only get higher.
    if (corner === 'walk') return put(corner, u, from + (v - from) * grown, w, h * grown)
    // Held sideways, the first row is full. A map only shows something.
    const k = slot === 'map' || (corner.startsWith('top') && !upright) ? 1 : grown
    // The strip is read from the left, also on the right side of the screen.
    const at = strip.has(slot) && leftHanded ? 2 * table.item![1] + table.item![3] - u - w : u
    return put(corner, at * k, v * (slot === 'map' ? 1 : k), w * k, h * k)
  }

  return { upright, oneThumb, leftHanded, box, region, clear, radius, lane, grown, table, usual, own }
}

/** The sizes that a player can give a control, compared with the usual one. */
export const SIZES = [0.75, 2] as const
const STICK_SIZES = [0.75, 1.5] as const

export function arrange(stage: Stage, wishes: Wishes): Layout {
  const { width, height, safe } = stage
  const { side, slots, custom = {} } = wishes
  const { upright, oneThumb, leftHanded, box, region, clear, radius, lane, grown, usual, own } = measure(stage, wishes)

  const free = (r: Rect, taken: Iterable<Rect>) => {
    if (r.x < box.left - 0.5 || r.x + r.w > box.right + 0.5 || r.y < box.top - 0.5 || r.y + r.h > box.bottom + 0.5)
      return false
    return !overlap(r, clear) && !overlap(r, lane) && ![...taken].some(other => overlap(r, other, APART - 0.5))
  }

  // One after the other, the most important first: where the player wants it, or else where it usually is.
  const lay = (wished: Custom) => {
    const places: Layout['places'] = {}
    const left: Slot[] = []
    for (const slot of slots) {
      const at = wished[slot]
      const taken = Object.values(places)
      const r = [at && own(slot, at), usual(slot)].find(r => r && free(r, taken))
      if (r) places[slot] = r
      else left.push(slot)
    }
    return { places, left }
  }
  let wished = custom
  let { places, left } = lay(wished)
  // Made for another screen, or before there was some button, a wish can be in the way here. Then that control goes
  // back to where it usually is, and so does whatever stands there. In the worst case, that is everything.
  const must = new Set<string>(NEEDED)
  const plain = left.some(slot => must.has(slot)) ? lay({}).places : {}
  for (;;) {
    const wanted = left.filter(slot => must.has(slot) && plain[slot]).map(slot => usual(slot)!)
    if (!wanted.length) break
    const blocks = (slot: string) => {
      const r = places[slot as Slot]
      return !!r && wanted.some(w => overlap(w, r, APART - 0.5))
    }
    const [others, inTheWay] = [false, true].map(is => Object.entries(wished).filter(([slot]) => blocks(slot) === is))
    for (const [slot] of inTheWay) must.add(slot)
    wished = inTheWay.length ? Object.fromEntries(others) : {}
    ;({ places, left } = lay(wished))
  }
  // Moved, and then the sides were swapped: previous still comes before next.
  const { previous, next } = places
  if (previous && next && Math.abs(previous.y - next.y) < 24 && previous.x > next.x)
    Object.assign(places, { previous: next, next: previous })

  const corner = custom.stick ?? { u: 95, v: 100, size: 1 }
  const reach = radius * clamp(corner.size, ...STICK_SIZES)
  const fromSide = (leftHanded ? safe.left : safe.right) + corner.u
  // Where a thumb can push it all the way to every side.
  const [right, bottom] = [Math.min(clear.x + clear.w, width - reach - 4), height - reach - 4]
  const rest = {
    x: clamp(leftHanded ? fromSide : width - fromSide, Math.max(clear.x, reach + 4), right),
    y: clamp(height - safe.bottom - corner.v, clear.y, Math.max(clear.y, Math.min(clear.y + clear.h, bottom))),
  }
  const status = text(places, box, side, upright ? grown : 1)
  const below = status.y + status.h + APART
  // Nor may words cover what you look at, and its name.
  const view = { x: width / 2 - 60, y: height / 2 - 20, w: 120, h: 60 }
  const whole = {
    x: box.left,
    y: below,
    w: box.right - box.left,
    h: (upright ? lane.y : rest.y - reach) - below - APART,
  }
  const log = largest({ ...whole, h: Math.min(160, whole.h) }, [...Object.values(places), view])
  return { upright, oneThumb, side, region, clear, rest, radius: reach, places, left, lane, status, log, grown }
}

/** The lines of a chat need this much at least, and make no use of more than that. */
const [LINE, LINES] = [
  { w: 140, h: 26 },
  { w: 340, h: 104 },
]

/** The largest part of this that nothing else is in. */
function largest(whole: Rect, all: readonly Rect[]): Rect | undefined {
  const others = all.filter(r => overlap(whole, r, APART))
  const cuts = (from: number, to: number, of: (r: Rect) => number[]) =>
    [from, to, ...others.flatMap(of)].filter(at => at >= from && at <= to).sort((a, b) => a - b)
  const xs = cuts(whole.x, whole.x + whole.w, r => [r.x - APART, r.x + r.w + APART])
  const ys = cuts(whole.y, whole.y + whole.h, r => [r.y - APART, r.y + r.h + APART])
  let best: Rect | undefined
  let most = 0
  for (const x of xs)
    for (const y of ys)
      for (const right of xs)
        for (const bottom of ys) {
          const r = { x, y, w: right - x, h: bottom - y }
          const use = Math.min(r.w, LINES.w) * Math.min(r.h, LINES.h)
          if (r.w < LINE.w || r.h < LINE.h || use <= most || others.some(o => overlap(r, o, APART - 0.5))) continue
          best = r
          most = use
        }
  return best && { ...best, h: Math.min(best.h, LINES.h) }
}

/** Where a control is that was moved like this, whatever else is there. */
export const placeOf = (slot: Slot, at: Moved, stage: Stage, wishes: Ground) => measure(stage, wishes).own(slot, at)

/**
 * The way back: what to remember of a control that somebody has put here, so that `arrange` puts it here again, and to
 * the same corner of any other screen.
 */
export function wishFor(slot: Slot | 'stick', to: Rect, stage: Stage, wishes: Ground): Moved | undefined {
  const { width, height, safe } = stage
  const { leftHanded, box, radius, table } = measure(stage, wishes)
  const { x, y } = middle(to)
  if (slot === 'stick') {
    const u = leftHanded ? x - safe.left : width - safe.right - x
    return { u, v: height - safe.bottom - y, size: to.w / 2 / radius }
  }
  const place = table[slot]
  if (!place) return
  const [corner, , , w] = place
  const u = corner.endsWith('act') === leftHanded ? box.right - x : x - box.left
  return { u, v: corner.startsWith('top') ? y - box.top : box.bottom - y, size: to.w / w }
}

/** What the top row leaves free. When that is too little for a line of text, the rows below it. */
function text(places: Layout['places'], { left, right, top }: Sides, side: Side, grown: number): Rect {
  const widest = (all: Rect[]) => all.reduce((best, r) => (r.w > best.w + 0.01 ? r : best))
  const rows = [0, 1, 2].map(n => {
    const row = { x: left, y: top + n * (TOP * grown + APART), w: right - left, h: TOP }
    const there = Object.values(places).filter(r => overlap(r, row))
    const from = [left, ...there.map(r => r.x + r.w + APART)]
    // Between two that are equally wide, the one above the stick: so the other hand has a mirror image.
    const free = from.map(x => {
      const next = there.filter(r => r.x + r.w + APART > x).map(r => r.x - APART)
      return { ...row, x, w: Math.min(right, ...next) - x }
    })
    return widest(free.sort((a, b) => (side === 'left' ? a.x - b.x : b.x - a.x)))
  })
  return rows.find(row => row.w > 119.9) ?? widest(rows)
}

/**
 * Whether a finger that comes down here walks. Below and beside the region too: nothing else is there. With something in
 * your hands you look past your shoulder, and then your own `figure` stands where you walk otherwise.
 */
export function walksAt({ x, y }: Point, layout: Layout, fixed: boolean, figure?: Rect) {
  const { region, clear, side, rest, radius, lane, oneThumb } = layout
  const away = Math.hypot(x - rest.x, y - rest.y)
  // A stick that stays in its place is only where you see it.
  if (fixed) return away <= radius + ROOM && !inside({ x, y }, lane)
  if (figure && !oneThumb && away > radius + ROOM && inside({ x, y }, figure)) return false
  const within = (r: Rect) => y >= r.y && (side === 'left' ? x <= r.x + r.w : x >= r.x)
  // Nearer to the middle only on the stick itself, as you see it. On a small screen it reaches that far.
  return within(region) || (within(clear) && away <= radius)
}

/** Nearer to the edge of the glass than this, a thumb could not push a stick that way any more. */
const NEAREST = 16

/** Whether a stick that begins here can be pushed all the way to every side. */
export const hasRoom = ({ x, y }: Point, { width, height }: Stage) => Math.min(x, y, width - x, height - y) >= NEAREST

/** How far a thumb can push from here to each side, before the screen ends. */
export function reachFrom({ x, y }: Point, { width, height }: Stage, radius: number): Sides {
  const room = (distance: number) => clamp(distance - 4, NEAREST - 4, radius)
  return { left: room(x), top: room(y), right: room(width - x), bottom: room(height - y) }
}

/** What controls would cover if they were moved like this. */
export function problems({ places, clear, lane }: Layout, moved: Partial<Record<Slot, Rect>>) {
  const found: { slot: Slot; with: Slot | 'stick' | 'view' }[] = []
  const all = { ...places, ...moved }
  for (const [slot, r] of Object.entries(moved) as [Slot, Rect][]) {
    for (const [other, q] of Object.entries(all) as [Slot, Rect][])
      if (other !== slot && overlap(r, q, APART - 0.5)) found.push({ slot, with: other })
    if (overlap(r, clear)) found.push({ slot, with: 'stick' })
    if (overlap(r, lane)) found.push({ slot, with: 'view' })
  }
  return found
}
