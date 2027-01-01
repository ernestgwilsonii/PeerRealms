/**
 * Where the controls are on a screen of a given size. Everything is worked out from two corners: the one of the thumb
 * that walks and the one of the thumb that acts. Swapping the sides swaps the corners, and never what a drag means.
 */
import { clamp, type Point, type Sides } from './axes.ts'
import { type Box, CELL, GAP, type Grid, gridFor } from './grid.ts'
import type { Moves } from './settings.ts'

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
  /** So much of the glass is below the page, where a browser has its own bar. A thumb reaches over that. */
  below?: number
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
  // Only with one hand.
  | 'look'
  | 'piece'
  | 'ahead'
  | 'behind'
  | 'toLeft'
  | 'toRight'

/** Where a player has moved a control: how far its middle is from its corner, and how much bigger it is. */
export interface Moved {
  u: number
  v: number
  size: number
}
/** `stick` is where the stick rests. */
export type Custom = Partial<Record<Slot | 'stick', Moved>>

export interface Wishes {
  /** Of the stick. */
  side: Side
  /** What should be there, the most important first. */
  slots: readonly Slot[]
  /** Everything for one hand, on the side of its stick, or of what it has instead. See grid.ts. */
  alone?: Moves
  /** 1 is the usual size. */
  size?: number
  /** There has to be room for a Sprint button. */
  sprint?: boolean
  custom?: Custom
}

export interface Layout {
  upright: boolean
  alone?: Moves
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
  /** With one hand: what its thumb does not get to while the same hand holds the phone. That is in the list as well. */
  beyond: Slot[]
  /** Between the middle and the buttons, always free for dragging. With one hand, right above them or beside them. */
  lane: Rect
  /** The middle of what you see. With one hand it goes to where no button is, and the picture with it. */
  middle: Point
  /** With one hand: what stays free round that. */
  sight?: Rect
  /** With one hand: where a few words fit that come and go. */
  words?: Rect
  /** With one hand, beside the buttons: so wide can be what stands right below the crosshair. */
  narrow?: number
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
/** The joint at the root of a thumb, beside the glass and above its lower edge, and how far a thumb gets: 70 mm. */
const [BESIDE, ABOVE, REACH] = [14, 78, 423]
/** So far beside the stick that you see it still takes a thumb that does not look. */
const ROOM = 28

export const overlap = (a: Rect, b: Rect, apart = 0) =>
  a.x < b.x + b.w + apart && b.x < a.x + a.w + apart && a.y < b.y + b.h + apart && b.y < a.y + a.h + apart

export const inside = ({ x, y }: Point, r: Rect, slack = 0) =>
  x >= r.x - slack && x <= r.x + r.w + slack && y >= r.y - slack && y <= r.y + r.h + slack

const center = (r: Rect): Point => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 })

/** From which corner a place is measured, how far inwards and away from the edge it begins, and its size. */
type Place = readonly [corner: 'act' | 'walk' | 'top act' | 'top walk', u: number, v: number, w: number, h: number]

/** How high the row at the top is. */
const TOP = 48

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

/** Nobody could play without these. A wish about another one never takes them away. */
const NEEDED: readonly Slot[] = ['menu', 'more', 'done', 'jump', 'duck', 'interact', 'main', 'gas', 'brake', 'exit']
/** With one hand, crouching is in the list of all actions, and the stick or the arrows drive as well. */
const NEEDED_ALONE: readonly Slot[] = [
  ...['menu', 'more', 'done', 'jump', 'interact', 'piece', 'main', 'exit', 'auto'],
  ...['ahead', 'behind', 'toLeft', 'toRight'],
] as Slot[]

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
type Ground = Omit<Wishes, 'slots'>

/** Where everything can be, before anybody asks for it. */
interface Measured extends Pick<Layout, 'upright' | 'region' | 'clear' | 'radius' | 'lane' | 'grown'> {
  /** What is seen from the hand that walks as at its left is there. */
  leftHanded: boolean
  box: Sides
  table: Partial<Record<Slot, Place>>
  /** These have no usual place, only a size, for a player who has given them one. */
  without?: Grid['cells']
  /** So much of the glass lies below what places are counted from. */
  sunk: number
  /** How far up the first row above the stick begins. What is higher moves up when that grows. */
  from: number
  /** Where the stick rests, if the player has not moved it, or if everything else goes along with it. */
  rest?: Point
  /** Everything round the stick or the arrows of a single hand. */
  whole?: Rect
}

/** So high above the lower edge of the glass a thumb is at ease, while the rest of its hand holds the phone. */
const EASY = 215
/** As much stays free above the buttons for one hand: for dragging, and for seeing where you go. */
const FREE = 64

/** Round the middle of the view: the crosshair, and below it the name of what you look at. */
const SIGHT = { up: 24, down: 40, side: 48 } as const
/** So far your own figure reaches down from there, or your car, as a share of the height. */
const BODY = 0.22
/** To show all of that, the picture goes up no more than so much of the height. Else there would be hardly any sky. */
const LIFT = 0.12

const sightAt = ({ x, y }: Point): Rect => ({
  x: x - SIGHT.side,
  y: y - SIGHT.up,
  w: 2 * SIGHT.side,
  h: SIGHT.up + SIGHT.down,
})

/**
 * The buttons for one hand would lie over the middle of the screen. This is where that of the view goes instead: above
 * them, below or beside them, as near as there is room. Nowhere, when they fill the whole screen.
 */
function middleFor({ width, height }: Stage, { left, top, right, bottom }: Sides, whole: Rect): Point | undefined {
  const [x, y] = [width / 2, height / 2]
  const { up, down, side } = SIGHT
  const highest = top + TOP + APART + up
  const ways = [
    { x, y: Math.min(y, whole.y - APART - down) },
    { x, y: Math.max(y, whole.y + whole.h + APART + up) },
    { x: Math.min(x, whole.x - APART - side), y },
    { x: Math.max(x, whole.x + whole.w + APART + side), y },
  ]
  const away = (at: Point) => Math.abs(at.x - x) + Math.abs(at.y - y)
  const room = { x: left + side, y: highest, w: right - left - 2 * side, h: bottom - down - highest }
  const [at] = ways.filter(at => inside(at, room, 0.5)).sort((a, b) => away(a) - away(b))
  if (!at || whole.y < at.y || Math.abs(at.x - clamp(at.x, whole.x, whole.x + whole.w)) >= side) return at
  // Whoever is there stands behind the buttons.
  const shows = Math.max(whole.y - APART - BODY * height, (0.5 - LIFT) * height)
  return { x, y: Math.max(highest, Math.min(at.y, Math.round(shows))) }
}

/** For one hand: everything round its stick or arrows, and at the top only what it hardly ever has to press. */
function single(stage: Stage, { side, size = 1, alone, custom }: Ground): Measured {
  const { width, height, safe, below = 0 } = stage
  const upright = height >= width
  const leftHanded = side === 'left'
  const box = boxOf(stage)
  const [all, tall] = [box.right - box.left, box.bottom - box.top]
  const under = height - box.bottom
  const wish = custom?.stick
  // The player's own place for the stick is counted from what the phone covers, and everything here from the box.
  const middle = wish && {
    u: wish.u - (leftHanded ? box.left - safe.left : width - safe.right - box.right),
    v: wish.v - below - (under - safe.bottom),
  }
  const grid = (wide: number, high: number) => {
    const usual = { v: upright ? EASY - below - under : high / 2 - (CELL + GAP) / 2 }
    return gridFor({ wide, high, size, arrows: alone === 'arrows', middle: middle ?? usual, end: all })
  }
  // Held sideways, the other half stays free. Only when they would be much smaller there, big buttons go beyond it.
  // They leave room for the middle of the view: above them, or beside them.
  const half = Math.abs((leftHanded ? box.left : box.right) - width / 2)
  const beyond = tall - TOP - APART
  const [near, far] = upright
    ? [undefined, grid(all, beyond - FREE - APART)]
    : [grid(half, tall), grid(all - 2 * SIGHT.side - APART, beyond)]
  const { cells, without, area, whole, cell } = near && near.cell >= Math.min(CELL, far.cell) * 0.9 ? near : far
  // For the other hand everything is the other way round, but left stays left.
  const { toLeft, toRight } = cells
  if (toLeft && toRight && !leftHanded) Object.assign(cells, { toLeft: toRight, toRight: toLeft })

  const put = ([u, v, w, h]: readonly number[]): Rect => ({
    x: leftHanded ? box.left + u : box.right - u - w,
    y: box.bottom - v - h,
    w,
    h,
  })
  const there = put(whole)
  const beside = { x: leftHanded ? there.x + there.w + APART : there.x - APART - 96, y: box.top + TOP + APART, w: 96 }
  const lane = near ? { ...beside, h: box.bottom - beside.y } : { x: 0, y: there.y - APART - FREE, w: width, h: FREE }
  const { x, y, w, h } = put(area)
  // Where the arrows are, there is no place to push a stick.
  const nowhere = { x: width / 2, y: height, w: 0, h: 0 }
  const outer = Math.max(EDGE, (leftHanded ? safe.left : safe.right) + APART)
  const from = leftHanded ? Math.max(x, outer) : x
  const to = leftHanded ? x + w : Math.min(x + w, width - outer)
  const lowest = Math.min(y + h, height - Math.max(EDGE, safe.bottom + 12))
  const round = ([slot, at]: [string, Box]) => [slot, ['walk', ...at]]
  return {
    upright,
    leftHanded,
    box,
    whole: there,
    without,
    // Safari's bar comes and goes. The thumb stays where it is, and so does everything round it.
    sunk: below,
    region: alone === 'arrows' ? nowhere : { x: from, y, w: to - from, h: lowest - y },
    clear: alone === 'arrows' ? nowhere : { x, y, w, h },
    radius: Math.max(48, 56 * Math.sqrt(cell / CELL)),
    lane,
    grown: cell / CELL,
    table: {
      ...(Object.fromEntries(Object.entries({ ...without, ...cells }).map(round)) as Measured['table']),
      menu: ['top act', 0, 0, 64, TOP],
      item: ['top act', 72, 0, clamp(all - 200, 104, 168), TOP],
      map: ['top act', 0, TOP + APART, 104, 104],
    },
    from: 0,
    rest: { x: x + w / 2, y: y + h / 2 },
  }
}

/** For two thumbs: the stick in one corner, and the buttons round the other one. */
function double(stage: Stage, wishes: Ground): Measured {
  const { width, height, safe } = stage
  const upright = height >= width
  const leftHanded = wishes.side === 'left'
  const box = boxOf(stage)
  const seen = height - safe.top - safe.bottom
  const top = safe.top + seen * (upright ? 0.55 : 0.35)
  const outer = Math.max(EDGE, (leftHanded ? safe.left : safe.right) + APART)
  const lower = (inner: number): Rect => ({
    x: leftHanded ? outer : width - inner,
    y: top,
    w: inner - outer,
    h: height - Math.max(EDGE, safe.bottom + 12) - top,
  })
  const clear = lower(width / 2 - APART)
  // Whoever puts a finger on the figure wants to look around.
  const region = lower(width / 2 - FIGURE)
  const radius = Math.min(width, height) < 340 ? 48 : 56

  // The view stays free in the middle, and from there to the buttons.
  const act = leftHanded ? 1 : -1
  const lane = upright
    ? { x: leftHanded ? width / 2 - 32 : 0, y: height / 2 - 24, w: width / 2 + 32, h: 64 }
    : { x: width / 2 - 32 - (leftHanded ? 0 : 32), y: box.top + 56, w: 96, h: height - box.top - 56 }
  const edge = leftHanded ? box.right : box.left
  const wide = upright ? Math.abs(edge - width / 2) - 2 : Math.abs(edge - (width / 2 + act * 64)) - APART
  const high = box.bottom - (upright ? lane.y + lane.h + 1 : box.top + 56)
  // Bigger ones leave room for the button that says what you can do, for the other choices beside that, and for
  // Sprint. See `around`.
  const [upwards, inwards] = !wishes.sprint ? [188, 144] : upright ? [246, 144] : [188, 240]
  const grown = clamp(wishes.size ?? 1, 1, clamp(Math.min(high / upwards, wide / inwards), 1, 1.5))
  const table = {
    ...above(upright, box.right - box.left, top - box.top - 4, upright ? grown : 1),
    ...around(upright, wide / grown, high / grown),
  }
  return { upright, leftHanded, box, region, clear, radius, lane, grown, table, sunk: 0, from: box.bottom - top }
}

function measure(stage: Stage, wishes: Ground) {
  const measured = wishes.alone ? single(stage, wishes) : double(stage, wishes)
  const { upright, leftHanded, box, table, without, sunk, from } = measured
  // With one hand, the cells have their size already.
  const grown = wishes.alone ? 1 : measured.grown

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
    const v = corner.startsWith('top') ? at.v : at.v - sunk
    const r = put(corner, at.u - size[0] / 2, v - size[1] / 2, ...size)
    return { ...r, x: clamp(r.x, box.left, box.right - r.w), y: clamp(r.y, box.top, box.bottom - r.h) }
  }

  /** Where it usually is. */
  const usual = (slot: Slot): Rect | undefined => {
    const place = table[slot]
    if (!place || without?.[slot]) return
    const [corner, u, v, w, h] = place
    // Above the stick there is no room to the side, so buttons only get higher.
    if (corner === 'walk') return put(corner, u, from + (v - from) * grown, w, h * grown)
    // Held sideways, the first row is full. A map only shows something.
    const k = slot === 'map' || (corner.startsWith('top') && !upright) ? 1 : grown
    // The strip is read from the left, also on the right side of the screen.
    const at = strip.has(slot) && leftHanded ? 2 * table.item![1] + table.item![3] - u - w : u
    return put(corner, at * k, v * (slot === 'map' ? 1 : k), w * k, h * k)
  }

  return { ...measured, usual, own }
}

/** The sizes that a player can give a control, compared with the usual one. */
export const SIZES = [0.75, 2] as const
const STICK_SIZES = [0.75, 1.5] as const

export function arrange(stage: Stage, wishes: Wishes): Layout {
  const { width, height, safe } = stage
  const { side, slots, alone, custom = {} } = wishes
  const { upright, leftHanded, box, region, clear, radius, lane, grown, usual, own, ...measured } = measure(
    stage,
    wishes,
  )
  const { whole } = measured
  const seen = whole && middleFor(stage, box, whole)
  const middle = seen ?? { x: width / 2, y: height / 2 }
  const sight = seen && sightAt(seen)
  const empty = [clear, ...views({ lane, sight })]

  const free = (r: Rect, taken: Iterable<Rect>) => {
    if (r.x < box.left - 0.5 || r.x + r.w > box.right + 0.5 || r.y < box.top - 0.5 || r.y + r.h > box.bottom + 0.5)
      return false
    return !empty.some(e => overlap(r, e)) && ![...taken].some(other => overlap(r, other, APART - 0.5))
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
  const must = new Set<string>(alone ? NEEDED_ALONE : NEEDED)
  const plain = left.some(slot => must.has(slot)) ? lay({}).places : {}
  while (Object.keys(wished).length) {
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
  const rest = measured.rest ?? {
    x: clamp(leftHanded ? fromSide : width - fromSide, Math.max(clear.x, reach + 4), right),
    y: clamp(height - safe.bottom - corner.v, clear.y, Math.max(clear.y, Math.min(clear.y + clear.h, bottom))),
  }
  // With two thumbs these are between the stick and the top. With one hand its stick can be as high as that.
  const taken = [...Object.values(places), ...(alone ? [clear] : [])]
  const status = text(sight ? [...taken, sight] : taken, box, side, upright && !alone ? grown : 1)
  const below = status.y + status.h + APART
  // Nor may words cover what you look at, and its name.
  const view = { x: middle.x - 60, y: middle.y - 20, w: 120, h: 60 }
  const high = (upright ? lane.y : alone ? box.bottom : rest.y - reach) - below - APART
  const room = { x: box.left, y: below, w: box.right - box.left, h: high }
  const log = largest({ ...room, h: Math.min(160, high) }, [...taken, view])
  const words = whole && { words: wordsFor(room, middle, whole), narrow: narrowFor(middle, whole) }
  const joint = { x: leftHanded ? -BESIDE : width + BESIDE, y: height + (stage.below ?? 0) - ABOVE }
  const away = ({ x, y, w, h }: Rect) => Math.hypot(x + w / 2 - joint.x, y + h / 2 - joint.y)
  const beyond = alone ? slots.filter(slot => places[slot] && away(places[slot]) > REACH) : []
  const rests = { region, clear, rest, radius: reach }
  return { upright, alone, side, ...rests, places, left, beyond, lane, middle, sight, ...words, status, log, grown }
}

/** What stays free for looking around. With two thumbs, the middle is in there as well. */
export const views = ({ lane, sight }: Pick<Layout, 'lane' | 'sight'>) => (sight ? [lane, sight] : [lane])

/** How high three lines are that come and go, and two of them. */
const HINT = { most: 88, least: 56 } as const

/**
 * Where words go that come and go: above the buttons and the middle of the view, or beside the buttons and above or below
 * it. Big buttons can push the middle up until there is no room for that. Then they lie on it for the moment that they are
 * there. Over the buttons nobody could read either, and they often say which one to press.
 */
function wordsFor({ x, y, w }: Rect, middle: Point, whole: Rect): Rect {
  const end = whole.x + whole.w + APART
  const [before, after] = [
    { x, w: whole.x - APART - x },
    { x: end, w: x + w - end },
  ]
  const beside = after.w > before.w ? after : before
  const [above, below, high] = [middle.y - SIGHT.up, middle.y + SIGHT.down, whole.y - APART]
  const ways = [
    { x, w, y, to: Math.min(above, high) },
    { ...beside, y, to: above },
    { ...beside, y: below, to: below + HINT.most },
  ]
  const on = { x, w, y, to: clamp(high, y + HINT.least, y + HINT.most) }
  const way = ways.find(way => way.w >= LINES.w / 2 && way.to - way.y >= HINT.least) ?? on
  const from = Math.max(way.y, way.to - HINT.most)
  return { x: way.x, y: from, w: way.w, h: way.to - from }
}

/** How wide a name can be below the crosshair before it runs behind the buttons beside that. */
function narrowFor(middle: Point, { x, y, w }: Rect) {
  const away = Math.max(x - middle.x, middle.x - x - w) - APART
  return away > 0 && y < middle.y + SIGHT.down ? 2 * away : undefined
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
      for (const right of xs) {
        // However high it is, it is no better. Whoever moves the buttons asks for all of this again and again.
        if (right - x < LINE.w || Math.min(right - x, LINES.w) * LINES.h <= most) continue
        for (const bottom of ys) {
          const r = { x, y, w: right - x, h: bottom - y }
          const use = Math.min(r.w, LINES.w) * Math.min(r.h, LINES.h)
          if (r.h < LINE.h || use <= most || others.some(o => overlap(r, o, APART - 0.5))) continue
          best = r
          most = use
        }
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
  const { leftHanded, box, radius, table, sunk } = measure(stage, wishes)
  const { x, y } = center(to)
  if (slot === 'stick') {
    const u = leftHanded ? x - safe.left : width - safe.right - x
    return { u, v: height - safe.bottom - y + sunk, size: to.w / 2 / radius }
  }
  const place = table[slot]
  if (!place) return
  const [corner, , , w] = place
  const u = corner.endsWith('act') === leftHanded ? box.right - x : x - box.left
  return { u, v: corner.startsWith('top') ? y - box.top : box.bottom - y + sunk, size: to.w / w }
}

/** What the top row leaves free. When that is too little for a line of text, the rows below it. */
function text(taken: readonly Rect[], { left, right, top }: Sides, side: Side, grown: number): Rect {
  const widest = (all: Rect[]) => all.reduce((best, r) => (r.w > best.w + 0.01 ? r : best))
  const rows = [0, 1, 2].map(n => {
    const row = { x: left, y: top + n * (TOP * grown + APART), w: right - left, h: TOP }
    const there = taken.filter(r => overlap(r, row))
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
  const { region, clear, side, rest, radius, lane, alone } = layout
  if (alone && alone !== 'stick') return false
  const away = Math.hypot(x - rest.x, y - rest.y)
  // A stick that stays in its place is only where you see it.
  if (fixed) return away <= radius + ROOM && !inside({ x, y }, lane)
  if (figure && !alone && away > radius + ROOM && inside({ x, y }, figure)) return false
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
export function problems(layout: Layout, moved: Partial<Record<Slot, Rect>>) {
  const { places, clear } = layout
  const found: { slot: Slot; with: Slot | 'stick' | 'view' }[] = []
  const all = { ...places, ...moved }
  for (const [slot, r] of Object.entries(moved) as [Slot, Rect][]) {
    for (const [other, q] of Object.entries(all) as [Slot, Rect][])
      if (other !== slot && overlap(r, q, APART - 0.5)) found.push({ slot, with: other })
    if (overlap(r, clear)) found.push({ slot, with: 'stick' })
    if (views(layout).some(view => overlap(r, view))) found.push({ slot, with: 'view' })
  }
  return found
}
