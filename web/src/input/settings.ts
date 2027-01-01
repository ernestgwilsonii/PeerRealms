/**
 * How somebody likes their controls. Kept by the browser, so it is the same in every realm, and no realm can change it.
 * Whatever is stored may be old, from a newer version or broken: what makes sense is used, the rest is as usual.
 */
import { type ActionId, isAction } from './actions.ts'
import { clamp } from './axes.ts'
import type { Buttons, Keys } from './bindings.ts'
import type { Custom, Moved, Side } from './layout.ts'
import type { Feel } from './look.ts'
import type { Way } from './stance.ts'

/** Screens that are higher than wide, and the others. */
export type Held = 'upright' | 'sideways'

/** Whom the buttons are for. Of two hands, the better one has them and the other one the stick. Alone, it has both. */
export type Hand = 'right' | 'left'
const other = { right: 'left', left: 'right' } as const

/** What one thumb or one finger does to get about: it pushes a stick, presses arrows, or taps the place to go to. */
export type Moves = 'stick' | 'arrows' | 'tap'

/** Wishes for a single hand on the screen. None of them changes anything for two hands. */
export interface OneHand {
  hand: Hand
  moves: Moves
  /** Of the controls on the screen. */
  size: number
  /** Controls that the player has moved. */
  moved: Record<Held, Custom>
  /** A car goes on as fast as it is when the thumb is lifted from the stick. */
  keeps: boolean
  /** It stays in its lane, and brakes before it hits something. */
  helps: boolean
  fire: Way
}

/** The two sticks of a gamepad, to the right and down: which axis, and whether it counts the wrong way round. */
export type Axes = readonly (readonly [axis: number, sign: 1 | -1])[]
/** What the player has shown us of a gamepad that the browser does not know. */
export interface Learned {
  axes: Axes
  /** Its number for each button in the usual order, or -1 for one that it does not have. */
  buttons: readonly number[]
}

export interface Settings {
  version: 1
  /** How many hands play on the screen. Without a wish it goes by `half`. */
  hands?: 'two' | 'one'
  /** Which half of a gamepad somebody uses. Without a wish it goes by `hands`. */
  half?: 'both' | Hand
  one: OneHand
  /** The side of the stick that walks, for each way of holding the phone, with two thumbs. */
  side: Record<Held, Side>
  sameSide: boolean
  stick: 'floating' | 'fixed'
  /** Pushing the stick to its rim sprints. */
  edgeSprint: boolean
  /** Of the controls on the screen, with two thumbs. */
  size: number
  /** How solid they look, for each way of holding the phone. */
  opacity: Record<Held, number>
  /** Controls that the player has moved, for two thumbs. */
  moved: Record<Held, Custom>
  feel: Feel
  duck: Way
  sprint: Way
  /** On the screen, where the thumb should be free to fire. */
  aimByTouch: Way
  aim: Way
  keys: Keys
  /** For a gamepad in both hands. */
  pad: Buttons
  /** For one half of it in a single hand, which has buttons of its own: see halves.ts. */
  halves: Record<Hand, Buttons>
  /** How far a stick of the gamepad has to be pushed before it counts. */
  dead: number
  /** Gamepads that the player has introduced to us, by what the browser calls them. */
  pads: Record<string, Learned>
  vibration: boolean
  contrast: boolean
  /** Less movement of the camera that you did not ask for. */
  calm: boolean
  diagnostics: boolean
}

type Read<T> = (v: unknown) => T
const number =
  (least: number, most: number, usual: number): Read<number> =>
  v =>
    typeof v === 'number' && Number.isFinite(v) ? clamp(v, least, most) : usual
const flag =
  (usual: boolean): Read<boolean> =>
  v =>
    typeof v === 'boolean' ? v : usual
const one =
  <T>(...all: readonly [T, ...T[]]): Read<T> =>
  v =>
    all.includes(v as T) ? (v as T) : all[0]
/** The same where nothing is chosen until somebody does. */
const perhaps =
  <T>(...all: readonly T[]): Read<T | undefined> =>
  v =>
    all.includes(v as T) ? (v as T) : undefined
const part = (v: unknown, key: string) => (v as Record<string, unknown> | null | undefined)?.[key]
const entries = (v: unknown) => (typeof v === 'object' && v ? Object.entries(v) : [])

/** So many keys or buttons can do the same thing. */
export const MOST = 4

const side = one<Side>('left', 'right')
const way = one<Way>('toggle', 'hold')
const speed = number(0.2, 4, 1)

/** What the player has bound to an action. An empty list is a wish too: nothing should do it. */
const bound = <T>(v: unknown, good: (x: unknown) => x is T) =>
  Object.fromEntries(
    entries(v)
      .filter(([id, list]) => isAction(id) && Array.isArray(list) && (!list.length || list.some(good)))
      .map(([id, list]) => [id, [...new Set((list as unknown[]).filter(good))].slice(0, MOST)]),
  ) as Partial<Record<ActionId, T[]>>
/** Mostly the place of a key, as in "KeyW". Where the browser does not tell that, it is the sign itself. */
const isKey = (v: unknown): v is string => typeof v === 'string' && /^\S{1,24}$/.test(v)
const isButton = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < 64
const buttons = (v: unknown): Buttons => bound(v, isButton)

const moved = (v: unknown): Custom =>
  Object.fromEntries(
    entries(v).flatMap(([slot, at]) => {
      const [u, w] = [part(at, 'u'), part(at, 'v')]
      if (!Number.isFinite(u) || !Number.isFinite(w)) return []
      const place: Moved = { u: u as number, v: w as number, size: number(0.75, 2, 1)(part(at, 'size')) }
      return [[slot, place]]
    }),
  )

/** -1 is one that it does not have. */
const isAxis = (v: unknown) => Array.isArray(v) && (v[0] === -1 || isButton(v[0])) && (v[1] === 1 || v[1] === -1)
const pads = (v: unknown) =>
  Object.fromEntries(
    entries(v).flatMap(([id, pad]) => {
      const [axes, buttons] = [part(pad, 'axes'), part(pad, 'buttons')]
      const good = Array.isArray(axes) && axes.length === 4 && axes.every(isAxis) && Array.isArray(buttons)
      if (!good || !buttons.every(b => b === -1 || isButton(b))) return []
      return [[id, { axes, buttons } as Learned]]
    }),
  )

const both = <T>(v: unknown, read: Read<T>): Record<Held, T> => ({
  upright: read(part(v, 'upright')),
  sideways: read(part(v, 'sideways')),
})

/** Who plays. Nothing but their own word changes that, so it has no part that can be set back. */
const who = (v: unknown) => ({
  hands: perhaps<'two' | 'one'>('two', 'one')(part(v, 'hands')),
  half: perhaps<'both' | Hand>('both', 'right', 'left')(part(v, 'half')),
})

/** Until 2026 there was a tick "One thumb" instead, only for a phone held upright, with rows of buttons of its own. */
function older(v: unknown) {
  if (part(v, 'oneThumb') !== true) return v
  // The stick was on the side of that thumb. With two it is on the other one.
  const hand = side(part(part(v, 'side'), 'upright'))
  return {
    ...(v as object),
    hands: 'one',
    // That was about the screen only, and a controller had both hands.
    half: 'both',
    one: { hand, size: part(v, 'size') },
    side: { upright: other[hand], sideways: part(part(v, 'side'), 'sideways') },
    moved: { sideways: part(part(v, 'moved'), 'sideways') },
  }
}

const sections = {
  one: (v: unknown) => {
    const own = part(v, 'one')
    return {
      one: {
        hand: one<Hand>('right', 'left')(part(own, 'hand')),
        moves: one<Moves>('stick', 'arrows', 'tap')(part(own, 'moves')),
        size: number(1, 2, 1)(part(own, 'size')),
        moved: both(part(own, 'moved'), moved),
        keeps: flag(true)(part(own, 'keeps')),
        helps: flag(true)(part(own, 'helps')),
        fire: one<Way>('hold', 'toggle')(part(own, 'fire')),
      },
    }
  },
  touch: (v: unknown) => {
    const sides = both(part(v, 'side'), side)
    return {
      side: sides,
      sameSide: flag(true)(part(v, 'sameSide')) && sides.upright === sides.sideways,
      stick: one<'floating' | 'fixed'>('floating', 'fixed')(part(v, 'stick')),
      edgeSprint: flag(true)(part(v, 'edgeSprint')),
      aimByTouch: way(part(v, 'aimByTouch')),
    }
  },
  layout: (v: unknown) => ({
    size: number(1, 1.5, 1)(part(v, 'size')),
    opacity: both(part(v, 'opacity'), number(0.25, 1, 0.85)),
    moved: both(part(v, 'moved'), moved),
  }),
  look: (v: unknown) => {
    const feel = part(v, 'feel')
    return {
      feel: {
        horizontal: speed(part(feel, 'horizontal')),
        vertical: speed(part(feel, 'vertical')),
        touch: speed(part(feel, 'touch')),
        mouse: speed(part(feel, 'mouse')),
        stick: speed(part(feel, 'stick')),
        aimed: number(0.1, 1, 0.6)(part(feel, 'aimed')),
        invertY: flag(false)(part(feel, 'invertY')),
      },
    }
  },
  keys: (v: unknown) => ({
    keys: bound(part(v, 'keys'), isKey) as Keys,
    duck: way(part(v, 'duck')),
    sprint: one<Way>('hold', 'toggle')(part(v, 'sprint')),
    aim: one<Way>('hold', 'toggle')(part(v, 'aim')),
  }),
  pad: (v: unknown) => ({
    pad: buttons(part(v, 'pad')),
    halves: { right: buttons(part(part(v, 'halves'), 'right')), left: buttons(part(part(v, 'halves'), 'left')) },
    dead: number(0.05, 0.5, 0.15)(part(v, 'dead')),
    pads: pads(part(v, 'pads')),
    vibration: flag(true)(part(v, 'vibration')),
  }),
  comfort: (v: unknown, calm = false) => ({
    contrast: flag(false)(part(v, 'contrast')),
    calm: flag(calm)(part(v, 'calm')),
    diagnostics: flag(false)(part(v, 'diagnostics')),
  }),
}

/** Parts that can be set back by themselves. */
export type Section = keyof typeof sections

/** Never throws, whatever it gets. `calm` is what the system says about movement, for players who have not decided. */
export function settingsFrom(stored: unknown, calm = false): Settings {
  const v = older(stored)
  return {
    version: 1,
    ...who(v),
    ...sections.one(v),
    ...sections.touch(v),
    ...sections.layout(v),
    ...sections.look(v),
    ...sections.keys(v),
    ...sections.pad(v),
    ...sections.comfort(v, calm),
  }
}

export const usual = settingsFrom(undefined)

/** Where settings are kept. The browser may refuse, and then they last as long as the page. It never throws. */
export interface Shelf {
  get(name: string): string
  set(name: string, value: string): unknown
}

const NAME = 'controls'

export class Preferences {
  now: Settings
  private shelf: Shelf
  private calm: boolean
  private listeners = new Set<(s: Settings) => void>()

  /** The system's wish for less movement counts until the player decides something else. */
  constructor(shelf: Shelf, calm = false) {
    this.shelf = shelf
    this.calm = calm
    let stored: unknown
    try {
      stored = JSON.parse(shelf.get(NAME))
    } catch {
      /* nothing there yet, or not readable */
    }
    this.now = settingsFrom(stored, calm)
  }

  /** Tells at once, and whenever something changes. Gives a way to stop that. */
  watch(listener: (s: Settings) => void) {
    this.listeners.add(listener)
    listener(this.now)
    return () => void this.listeners.delete(listener)
  }

  change(wish: Partial<Settings>) {
    this.now = settingsFrom({ ...this.now, ...wish }, this.calm)
    const { calm, ...rest } = this.now
    this.shelf.set(NAME, JSON.stringify(calm === this.calm ? rest : this.now))
    for (const listener of this.listeners) listener(this.now)
  }

  /** Whoever plays with one hand goes on with the same one, and gets about as before. */
  reset(...which: Section[]) {
    const { hand, moves } = this.now.one
    const wish: Partial<Settings> = Object.assign({}, ...which.map(part => sections[part](undefined, this.calm)))
    this.change(wish.one ? { ...wish, one: { ...wish.one, hand, moves } } : wish)
  }

  changeOne(wish: Partial<OneHand>) {
    this.change({ one: { ...this.now.one, ...wish } })
  }

  /** The hand that has the screen for itself, if there is only one. */
  get only(): Hand | undefined {
    const { hands, half, one } = this.now
    if (hands) return hands === 'one' ? one.hand : undefined
    return half === 'both' ? undefined : half
  }

  /** The hands that a gamepad is in. */
  get half() {
    return this.now.half ?? this.only ?? 'both'
  }

  /** The first time that somebody plays with one hand, it is the one that had the buttons. */
  setHands(hands: 'two' | 'one', held: Held) {
    const { now, only } = this
    const hand = only ?? (now.hands ? now.one.hand : this.handOf(held))
    this.change({ hands, one: { ...now.one, hand } })
  }

  /** The stick's side for a screen held like this, with two thumbs. */
  sideOf(held: Held) {
    return this.now.side[held]
  }

  setSide(held: Held, to: Side) {
    this.change({ side: this.now.sameSide ? { upright: to, sideways: to } : { ...this.now.side, [held]: to } })
  }

  swap(held: Held) {
    this.setSide(held, other[this.sideOf(held)])
  }

  /** The better one of two hands, for a screen held like this. */
  handOf(held: Held): Hand {
    return other[this.sideOf(held)]
  }

  /** With "the same side in both", the other way of holding follows. */
  setHand(held: Held, hand: Hand) {
    this.setSide(held, other[hand])
  }

  /** From now on both ways of holding agree, on the side that is in use. */
  setSameSide(same: boolean, held: Held) {
    const side = this.sideOf(held)
    this.change({ sameSide: same, ...(same ? { side: { upright: side, sideways: side } } : {}) })
  }
}
