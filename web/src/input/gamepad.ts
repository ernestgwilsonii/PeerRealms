/** Gamepads. The browser never tells when a button changes, so we ask it once for each picture. */
import { type ActionId, actions, PAD } from './actions.ts'
import { EdgeSprint, MEANT, type Point, push } from './axes.ts'
import type { Bindings } from './bindings.ts'
import { playing } from './context.ts'
import type { Intents } from './intents.ts'
import { type Brand, brandOf } from './names.ts'
import type { Axes, Hand, Settings } from './settings.ts'

/** What we need of a `Gamepad`. */
export interface PadState {
  index: number
  id: string
  mapping: string
  axes: readonly number[]
  buttons: readonly { pressed: boolean; value: number }[]
}

/** A trigger counts as pressed from here on, and until it comes back below the second one. */
const ON = 0.35
const OFF = 0.2
/** Some programs show one gamepad to the browser twice. So another one takes over only after this long, in milliseconds. */
const TWICE = 100
/** A direction held in a list goes on after this long, and then this often, in milliseconds. */
const REPEAT = [420, 130] as const
/** Pushed farther than this a stick goes to another line, and going on it stays with that way up to the other one. */
const [LEANS, STAYS] = [0.6, 0.4]

const usualAxes: Axes = [
  [0, 1],
  [1, 1],
  [2, 1],
  [3, 1],
]
const missing = { pressed: false, value: 0 }

type Push = ReturnType<typeof push>
/** A stick that nobody pushes. */
const still: Push = { x: 0, y: 0, r: 0 }

interface Seen {
  id: string
  /** Which buttons are down. */
  down: readonly boolean[]
  /** Down since before they could mean anything here. They have to be let go of first. */
  stale: readonly boolean[]
  /** The same for the two sticks. */
  staleSticks: [boolean, boolean]
  /** Which of them have been near the middle since then. */
  near: [boolean, boolean]
  /** One of its sticks is pushed far. */
  far: boolean
  /** What a button that is down is doing. */
  doing: (ActionId | undefined)[]
}

export class Pads {
  /** The one that was used last. Before the player has shown it to us, one that the browser does not know does nothing. */
  active?: { index: number; id: string; brand: Brand; known: boolean }
  /** Where its two sticks are, for the settings. */
  sticks: readonly [Point, Point] = [
    { x: 0, y: 0 },
    { x: 0, y: 0 },
  ]
  /** Set by the settings while they wait for a button to be chosen. It gets the button, and nothing else happens. */
  capture?: (button: number) => void
  /** Another one is used now, or it is gone. */
  onChange: () => void = () => {}
  private seen = new Map<number, Seen>()
  private round = 0
  private used = Number.NEGATIVE_INFINITY
  private way?: { id: ActionId; again: number }
  /** Only for a single hand. With both, there is a button for sprinting. */
  private rim = new EdgeSprint()
  private intents: Intents
  private bindings: Bindings
  private settings: () => Settings
  /** Which half a single hand holds. */
  private half: () => 'both' | Hand

  constructor(
    intents: Intents,
    bindings: Bindings,
    settings: () => Settings,
    half: () => 'both' | Hand = () => 'both',
  ) {
    this.intents = intents
    this.bindings = bindings
    this.settings = settings
    this.half = half
  }

  /** `there` is what `navigator.getGamepads()` gives. True when somebody has just begun to push or press something. */
  poll(there: readonly (PadState | null)[], now: number) {
    const pads = there.filter(pad => pad !== null)
    for (const [index, { id }] of this.seen)
      if (!pads.some(pad => pad.index === index && pad.id === id)) this.forget(index)
    // Everything was let go of. We meet every gamepad anew: what is held now has to be released before it counts.
    if (this.round !== this.intents.round) {
      this.round = this.intents.round
      this.way = undefined
      this.seen.clear()
    }
    let used = false
    for (const pad of pads) used = this.read(pad, now) || used
    return used
  }

  private forget(index: number) {
    this.seen.delete(index)
    if (this.active?.index !== index) return
    this.active = this.way = undefined
    this.sticks = [
      { x: 0, y: 0 },
      { x: 0, y: 0 },
    ]
    this.quit()
    this.onChange()
  }

  /** Nothing goes on of what it has begun. */
  private quit() {
    if (this.half() !== 'both') this.steer(still)
    this.intents.quit('pad')
  }

  private read(pad: PadState, now: number) {
    const { pads, dead } = this.settings()
    const own = Object.hasOwn(pads, pad.id) ? pads[pad.id] : undefined
    const known = pad.mapping === 'standard' || !!own
    const buttons = own ? own.buttons.map(i => pad.buttons[i] ?? missing) : pad.buttons
    const axes = own?.axes ?? usualAxes
    const at = (i: number) => (pad.axes[axes[i][0]] ?? 0) * axes[i][1]
    const sticks = [push(at(0), at(1), dead), push(at(2), at(3), dead)] as const

    let seen = this.seen.get(pad.index)
    if (!seen) {
      // It may have been held already, or shown itself by this very press.
      const held = buttons.map(b => b.pressed || b.value >= OFF)
      seen = {
        id: pad.id,
        down: held,
        stale: held,
        staleSticks: [true, true],
        near: [false, false],
        far: false,
        doing: [],
      }
      this.seen.set(pad.index, seen)
    }
    const { stale, staleSticks, near, down: before } = seen
    // Browsers call a trigger pressed when it is hardly touched, so we go by how far it is.
    const down = buttons.map(({ pressed, value }, i) =>
      stale[i] ? pressed || value >= OFF : value ? value >= (before[i] ? OFF : ON) : pressed,
    )
    for (const [i, { r }] of sticks.entries()) {
      // A worn stick never comes quite to rest. When it was near the middle, the next real push counts.
      if (r <= dead || (near[i] && r > MEANT)) staleSticks[i] = false
      near[i] ||= r <= MEANT
    }
    const far = known && sticks.some(({ x, y }, i) => !staleSticks[i] && Math.hypot(x, y) > MEANT)
    const begins = (far && !seen.far) || down.some((on, i) => on && !before[i])
    seen.far = far
    if (begins) this.use(pad, known, now)

    const active = this.active?.index === pad.index
    if (active) {
      this.sticks = [
        { x: at(0), y: at(1) },
        { x: at(2), y: at(3) },
      ]
      if (known) this.press(seen, down, buttons)
    }
    seen.down = down
    seen.stale = seen.stale.map((held, i) => held && down[i])
    // A button may have opened or closed a list, and the stick must not go on in there.
    if (active && known && this.round === this.intents.round) this.stir(seen, sticks, now)
    return active && known && begins
  }

  private use(pad: PadState, known: boolean, now: number) {
    const { active } = this
    const same = active?.index === pad.index
    if (active && !same && now - this.used < TWICE) return
    this.used = now
    if (same && active.known === known) return
    this.quit()
    // Whatever the other one holds needs a fresh press when it comes back.
    for (const seen of this.seen.values()) seen.doing = []
    this.way = undefined
    this.active = { index: pad.index, id: pad.id, brand: brandOf(pad.id), known }
    this.onChange()
  }

  private press(seen: Seen, down: readonly boolean[], buttons: PadState['buttons']) {
    if (this.capture) {
      const chosen = down.findIndex((on, i) => on && !seen.down[i])
      if (chosen < 0) return
      seen.stale = down
      return this.capture(chosen)
    }
    for (const [i, on] of down.entries()) {
      // One of them has let go of everything. The others have to be pressed again.
      if (this.round !== this.intents.round) return
      this.button(seen, i, on, buttons[i].value || 1)
    }
  }

  private button(seen: Seen, i: number, on: boolean, value: number) {
    const { intents } = this
    const source = `pad ${i}`
    const doing = seen.doing[i]
    if (on && seen.down[i]) {
      // It may have been taken away, for example with the weapon. Then it needs a fresh press, too.
      if (doing && !intents.adjust(doing, source, value)) seen.doing[i] = undefined
      return
    }
    if (doing) intents.lift(doing, source)
    seen.doing[i] = undefined
    if (!on) return
    const id = this.bindings.button(i, intents.context, intents.can) ?? this.chooses(i)
    // Pushed hard, a stick clicks as well. In a list that would choose the line that it is just passing.
    if (id === 'confirm' && this.leans(i)) return
    if (id && intents.press(id, 'pad', source, value) && actions[id].kind === 'hold') seen.doing[i] = id
  }

  /** Whoever holds one half has to be able to say so on the start page, and this half may have no other button for it. */
  private chooses(button: number): ActionId | undefined {
    const trigger = button === PAD.leftTrigger || button === PAD.rightTrigger
    return trigger && this.intents.context === 'menu' ? 'confirm' : undefined
  }

  /** This button is a stick that somebody pushes to a side. */
  private leans(button: number) {
    const [left, right] = this.sticks
    const stick = button === PAD.leftStick ? left : button === PAD.rightStick ? right : undefined
    return !!stick && Math.hypot(stick.x, stick.y) > LEANS
  }

  private stir(seen: Seen, sticks: readonly [Push, Push], now: number) {
    const { intents } = this
    const [l, r] = sticks.map((stick, i) => (seen.staleSticks[i] ? still : stick))
    const only = this.only(l, r)
    if (playing(intents.context)) {
      if (only) this.steer(only)
      else {
        intents.move.set('pad', l.x, -l.y)
        intents.turn.set('pad', r.x, -r.y)
      }
      this.way = undefined
      return
    }
    // In a list, the stick and the cross go from one line to the next, and on and on while you hold them.
    const crossed = (['up', 'down', 'toLeft', 'toRight'] as const).find(id =>
      actions[id].pad?.some(b => seen.down[b] && !seen.stale[b]),
    )
    const id = crossed ?? this.pushed(only ?? (r.r > l.r ? r : l))
    if (!id) this.way = undefined
    else if (this.way?.id !== id) {
      // The cross has done its first step as a button.
      if (!crossed) intents.press(id, 'pad', 'pad stick')
      this.way = { id, again: now + REPEAT[0] }
    } else if (now >= this.way.again) {
      intents.press(id, 'pad', 'pad stick')
      this.way.again = now + REPEAT[1]
    }
  }

  /** The stick that a single hand pushes: the one that is pushed farther, and in doubt that of its half. */
  private only(l: Push, r: Push) {
    const half = this.half()
    if (half === 'both') return
    const [own, other] = half === 'left' ? [l, r] : [r, l]
    return other.r > own.r ? other : own
  }

  /** The only stick walks, turns, steers and looks around. Which of these it is, is not decided here. */
  private steer({ x, y, r }: Push) {
    const { intents, rim } = this
    const { move } = intents
    const ours = move.device === 'pad' || (rim.on && move.device !== 'touch')
    move.set('pad', x, -y)
    const moves = move.device === 'pad'
    rim.update(r, moves)
    // The stick on the screen has a rim as well, and tells about it only when it moves. So it is left alone.
    if (ours || moves) intents.rim = rim.on
  }

  /** The way through a list that the stick shows. */
  private pushed({ x, y }: Point) {
    const way = this.way?.id
    const [across, along] = [Math.abs(x), Math.abs(y)]
    if (Math.max(across, along) <= (way ? STAYS : LEANS)) return
    // Between two ways it stays with the one it has, or a hand that trembles would run through the list.
    const stay = !way ? 1 : way === 'toLeft' || way === 'toRight' ? 0.8 : 1.25
    if (across > along * stay) return x > 0 ? 'toRight' : 'toLeft'
    return y > 0 ? 'down' : 'up'
  }
}

/** So long without any movement, in milliseconds, and we take it for rest. */
const QUIET = 200

/**
 * Gets to know a gamepad that the browser does not know: somebody pushes and presses everything as asked, and we look
 * what changes. From then on it is like every other one.
 */
export class Introduction {
  static readonly sticks = [
    'the left stick to the right',
    'the left stick down',
    'the right stick to the right',
    'the right stick down',
  ] as const
  /** In the order in which browsers count the buttons of a gamepad that they know. */
  static readonly buttons = [
    'the lowest of the four buttons on the right',
    'the right one of these four',
    'the left one of these four',
    'the highest of these four',
    'the upper button on the left shoulder',
    'the upper button on the right shoulder',
    'the left trigger',
    'the right trigger',
    'the small button left of the middle',
    'the small button right of the middle',
    'the left stick itself, like a button',
    'the right stick itself, like a button',
    'up on the cross',
    'down on the cross',
    'left on the cross',
    'right on the cross',
  ] as const
  /** -1 is a stick that it does not have. */
  readonly axes: [axis: number, sign: 1 | -1][] = []
  /** Its number for each of them. -1 is one that it does not have, or that is no button there. */
  readonly buttons: number[] = []
  private last: readonly number[] = []
  private pressed: readonly boolean[] = []
  /** Since when nothing has moved, until we have taken that for rest. */
  private still?: number
  /** Where the axes were when nothing moved. */
  private rest?: readonly number[]

  /** What to ask for next, or nothing when it is done. */
  get asks(): string | undefined {
    const stick = Introduction.sticks[this.axes.length]
    if (stick) return `Push ${stick}, then let go.${this.second ? ' If there is none, press any button.' : ''}`
    const button = Introduction.buttons[this.buttons.length]
    return button && `Press ${button}. If there is none, or nothing happens, push a stick.`
  }

  /** Whether the question is about the second stick, which not every gamepad has. */
  private get second() {
    return this.axes.length === 2 || this.axes.length === 3
  }

  /** Give it the axes and the buttons again and again. `now` is in milliseconds. */
  see(axes: readonly number[], pressed: readonly boolean[], now: number) {
    const before = this.pressed
    this.pressed = pressed
    // Compared with where it was when it last moved: even a slow push goes far in the end.
    if (axes.some((v, i) => Math.abs(v - (this.last[i] ?? 0)) > 0.1)) {
      this.last = axes
      this.still = now
    }
    this.still ??= now
    if (now - this.still >= QUIET) {
      this.rest = axes
      // Not again before the next movement, or a slow push would always start where it is.
      this.still = Number.POSITIVE_INFINITY
    }
    const sticks = this.axes.length < Introduction.sticks.length
    if (this.second && pressed.some((on, i) => on && !before[i]))
      return this.takes(() => {
        this.axes.length = 2
        this.axes.push([-1, 1], [-1, 1])
      })
    if (!sticks && this.asks) {
      const button = pressed.findIndex((on, i) => on && !before[i] && !this.buttons.includes(i))
      if (button >= 0) return this.takes(() => this.buttons.push(button))
    }
    const { rest } = this
    if (!rest || !this.asks) return
    const change = axes.map((v, i) => v - (rest[i] ?? 0))
    const axis = change.reduce((most, v, i) => (Math.abs(v) > Math.abs(change[most]) ? i : most), 0)
    // A push comes from the middle. What rests elsewhere is a trigger, or a stick that was held until now.
    if (!(Math.abs(change[axis]) > 0.7) || Math.abs(rest[axis]) > 0.25) return
    const known = this.axes.some(([other]) => other === axis)
    if (sticks && !known) this.takes(() => this.axes.push([axis, change[axis] > 0 ? 1 : -1]))
    if (!sticks && known) this.takes(() => this.buttons.push(-1))
  }

  /** That was an answer. Before a stick can give the next one, it has to come to rest. */
  private takes(note: () => void) {
    note()
    this.rest = this.still = undefined
  }
}
