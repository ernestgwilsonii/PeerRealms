// @vitest-environment happy-dom
/**
 * Fingers on the glass, told about as browsers really do it: in which order, to whom, and what they sometimes forget.
 * Places are those in the game, from its upper left corner. A name means the middle of that button.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ActionId, Context } from '../../../web/src/input/actions.ts'
import type { Point } from '../../../web/src/input/axes.ts'
import type { Spot } from '../../../web/src/input/guide.ts'
import { Intents } from '../../../web/src/input/intents.ts'
import {
  arrange,
  inside,
  type Layout,
  type Rect,
  type Side,
  type Slot,
  type Stage,
  walksAt,
} from '../../../web/src/input/layout.ts'
import { Look } from '../../../web/src/input/look.ts'
import { type Moves, type Settings, settingsFrom } from '../../../web/src/input/settings.ts'
import { bodyFrom, Stance } from '../../../web/src/input/stance.ts'
import { TouchInput } from '../../../web/src/input/touch.ts'
import { dice, shaking, thumbs } from '../../helpers/thumbs.ts'

const upright: Stage = { width: 390, height: 844, safe: { left: 0, top: 47, right: 0, bottom: 34 } }
const sideways: Stage = { width: 844, height: 390, safe: { left: 47, top: 0, right: 47, bottom: 21 } }
/** Where the page puts the button for each action. */
const slots = {
  menu: 'menu',
  jump: 'jump',
  duck: 'duck',
  fire: 'main',
  aim: 'second',
  interact: 'interact',
  sprint: 'sprint',
  gas: 'gas',
  brake: 'brake',
  handbrake: 'handbrake',
  boost: 'boost',
  horn: 'horn',
  forward: 'ahead',
  back: 'behind',
  turnLeft: 'toLeft',
  turnRight: 'toRight',
  steerLeft: 'toLeft',
  steerRight: 'toRight',
} as const
type Button = keyof typeof slots
/** With arrows for one hand, two of the pedals are among them. */
const pedals: Partial<Record<Button, Slot>> = { gas: 'ahead', brake: 'behind' }
const slotOf = (id: Button, alone?: Layout['alone']): Slot => (alone === 'arrows' && pedals[id]) || slots[id]
const onFoot: Button[] = ['menu', 'jump', 'duck', 'fire', 'aim', 'interact']
const inCar: Button[] = ['menu', 'gas', 'brake', 'handbrake', 'boost', 'horn']

/** Phones have both kinds of events, some computers with a touch screen only the first, and old phones the second. */
const browsers = ['pointer and touch events', 'only pointer events', 'only touch events'] as const
let browser: (typeof browsers)[number]
const PointerEvents = Object.getOwnPropertyDescriptor(globalThis, 'PointerEvent')!

let stage: Stage
let layout: Layout
let settings: Settings
let intents: Intents
let look: Look
let touch: TouchInput
let root: HTMLElement
let view: HTMLElement
/** Everything on the page that a finger can find, and where it is. */
const places = new Map<HTMLElement, Rect>()
/** Where the player sees themselves. */
let figure: Rect | undefined
/** How far the phone has pushed the page away. */
let pushed: Point
/** Nothing lies over the game. */
let plays: boolean
/** The page is zoomed in. */
/** Something that lay there has just gone. */
let early: boolean
let aims: boolean
let zoomed: boolean
/** What was done once, in order. */
let done: ActionId[]
/** The stick, as it was last drawn. */
let drawn: { zero: Point; knob: Point } | undefined
/** How often somebody was told that a finger has come, and whether a touch only brings back the buttons. */
let noticed: number
let away: boolean
/** What somebody has tapped who gets about like that, and where on the screen. */
let tapped: [Spot, Point][]

interface Wish {
  stage?: Stage
  side?: Side
  context?: Context
  buttons?: readonly Button[]
  /** There is only one hand, and it gets about like this. */
  alone?: Moves
  settings?: Partial<Settings>
}

/** A new game on an empty page. */
function open({ side = 'left', context = 'foot', buttons = onFoot, alone, ...wish }: Wish = {}) {
  stage = wish.stage ?? upright
  layout = arrange(stage, { side, slots: buttons.map(id => slotOf(id, alone)), alone })
  settings = settingsFrom(wish.settings)
  figure = undefined
  pushed = { x: 0, y: 0 }
  plays = true
  early = aims = false
  zoomed = false
  done = []
  drawn = undefined
  noticed = 0
  away = false
  tapped = []
  next = 0
  glass.clear()
  owners.clear()
  places.clear()
  root = document.createElement('div')
  view = document.createElement('canvas')
  root.append(view)
  document.body.replaceChildren(root)
  root.getBoundingClientRect = () => new DOMRect(pushed.x, pushed.y, stage.width, stage.height)
  root.setPointerCapture = id => void owners.set(id, root)
  for (const id of buttons) add(id, layout.places[slotOf(id, layout.alone)]!)
  if (browser === 'only touch events') Reflect.deleteProperty(globalThis, 'PointerEvent')
  intents = new Intents()
  intents.can = () => true
  intents.onAction = id => done.push(id)
  intents.enter(context)
  look = new Look(() => settings.feel)
  touch = new TouchInput(root, intents, look, {
    plays: () => plays,
    tooEarly: () => early,
    zoomed: () => zoomed,
    layout: () => layout,
    figure: () => figure,
    stage: () => stage,
    settings: () => settings,
    onStick: at => {
      drawn = at
    },
    onTouch: () => {
      noticed++
      return away
    },
    // The realm is flat, and seen from above. There is nothing at its upper edge.
    spot: ({ x, y }) => (y > 60 ? { x, y: 0, z: y, far: false } : undefined),
    onTap: (spot, at) => tapped.push([spot, at]),
    aims: () => aims,
  })
}

function put<E extends HTMLElement>(el: E, at: Rect) {
  el.getBoundingClientRect = () => new DOMRect(at.x + pushed.x, at.y + pushed.y, at.w, at.h)
  places.set(el, at)
  root.append(el)
  return el
}
/** A button with a picture in it, which is what a finger really hits. */
function add(id: ActionId, at: Rect) {
  const el = document.createElement('button')
  el.dataset.do = id
  el.append(document.createElement('i'))
  return put(el, at)
}
const button = (id: ActionId) => root.querySelector<HTMLButtonElement>(`[data-do=${id}]`)!

const middle = ({ x, y, w, h }: Rect): Point => ({ x: x + w / 2, y: y + h / 2 })
const spot = (at: Button | Point) => (typeof at === 'string' ? middle(layout.places[slotOf(at, layout.alone)]!) : at)
/** Between the middle of the screen and the buttons, where nothing is but the view. */
const free = () => middle(layout.lane)
const under = (at: Point): Element => {
  const [el] = [...places].reverse().find(([el, r]) => el.isConnected && !el.hidden && inside(at, r)) ?? [view]
  return el.firstElementChild ?? el
}

/** The number of the next finger. In Safari it can be any, so here they are 0, -1, -2 and so on. */
let next: number
/** Every finger that touches the screen now. */
const glass = new Set<Finger>()
/** Who gets the pointer events of a finger, wherever it is. */
const owners = new Map<number, Element>()
const touchEvents = { down: 'touchstart', move: 'touchmove', up: 'touchend', cancel: 'touchcancel' } as const

class Finger {
  /** The mouse always has the same one. */
  readonly id: number
  readonly kind: string
  /** Its number in the list of touches is another one. The lowest that is free, so it soon comes back. */
  readonly touch: number
  at: Point
  /** What it came down on. All its touch events go there, even when that has left the page. */
  readonly on: Element
  /** Some browsers have a pen in their list of touches. */
  listed: boolean

  constructor(at: Button | Point, kind = 'touch', on?: Element) {
    this.id = kind === 'mouse' ? 1 : next--
    this.kind = kind
    this.touch = [0, 1, 2, 3, 4, 5].find(n => ![...glass].some(f => f.touch === n))!
    this.at = spot(at)
    this.on = on ?? under(this.at)
    this.listed = kind === 'touch'
    glass.add(this)
    if (kind !== 'mouse') owners.set(this.id, this.on)
  }

  /** A phone sends the pointer event first. */
  tell(what: keyof typeof touchEvents) {
    if (browser !== 'only touch events') this.point(`pointer${what}`)
    if (browser !== 'only pointer events' && this.listed) send(touchEvents[what], [this])
  }
  point(type: string, to: EventTarget = owners.get(this.id) ?? under(this.at), more: PointerEventInit = {}) {
    const who = { pointerId: this.id, pointerType: this.kind, buttons: /up|cancel|lost/.test(type) ? 0 : 1 }
    // Nobody knows where a cancelled finger is.
    const at = type === 'pointercancel' ? {} : { clientX: this.at.x + pushed.x, clientY: this.at.y + pushed.y }
    to.dispatchEvent(new PointerEvent(type, { ...who, ...at, bubbles: true, cancelable: true, ...more }))
    // At first the browser gives a finger to what it came down on, and it says so when somebody else takes it.
    if (type === 'pointerdown' && this.kind !== 'mouse' && owners.get(this.id) !== to) this.point(LOST, to)
    if (type === 'pointerup' || type === 'pointercancel') this.lose()
  }
  /** Nobody gets its events any more, except what is under it. */
  lose() {
    const owner = owners.get(this.id)
    owners.delete(this.id)
    if (owner) this.point(LOST, owner)
  }

  to(at: Button | Point) {
    this.at = spot(at)
    this.tell('move')
    return this
  }
  drag(dx: number, dy: number, steps = 1) {
    const { x, y } = this.at
    for (let i = 1; i <= steps; i++) this.to({ x: x + (dx * i) / steps, y: y + (dy * i) / steps })
    return this
  }
  lift() {
    this.vanish()
    this.tell('up')
  }
  cancel() {
    this.vanish()
    this.tell('cancel')
  }
  /** It goes, and the browser says nothing. iPhones do that. */
  vanish() {
    glass.delete(this)
  }
}
const LOST = 'lostpointercapture'

/** A list as browsers have it, which is no array. */
function list(fingers: Finger[]) {
  const all = fingers.map(({ touch, on, at }) => {
    return new Touch({ identifier: touch, target: on, clientX: at.x + pushed.x, clientY: at.y + pushed.y })
  })
  const like = {
    ...all,
    length: all.length,
    item: (i: number) => all[i] ?? null,
    [Symbol.iterator]: () => all.values(),
  }
  return like as unknown as Touch[]
}
function send(type: string, changed: Finger[], to = changed[0].on, more: TouchEventInit = {}) {
  const touches = list([...glass].filter(f => f.listed))
  const lists = { touches, changedTouches: list(changed) }
  const e = new TouchEvent(type, { ...lists, bubbles: true, cancelable: true, ...more })
  to.dispatchEvent(e)
  return e
}

function land(at: Button | Point, kind?: string) {
  const finger = new Finger(at, kind)
  finger.tell('down')
  return finger
}
/** Browsers count how often you clicked. A screen reader or the Enter key does not click, so that is 0. */
const click = (id: ActionId, detail = 1) =>
  button(id).firstElementChild!.dispatchEvent(new MouseEvent('click', { detail, bubbles: true, cancelable: true }))
/** A call comes in, the phone is turned, or you are somebody else now. This is what controls.ts does then. */
function letGo() {
  intents.clear()
  touch.forget()
  look.forget()
}

/** Without the last digits of a computer's sums. */
const even = (v: number) => Math.round(v * 1e6) / 1e6 + 0
/** Which way the stick sends you. */
const walks = () => {
  const { x, y } = intents.move.value
  return { x: even(x), y: even(y) }
}
const still = { x: 0, y: 0 }
const ahead = { x: 0, y: 1 }
const right = { x: 1, y: 0 }
/** How many degrees the view has turned since the last time you asked, to the right and up. */
function turned() {
  const { yaw, pitch } = look
  // By then everything that the fingers did has reached the view.
  look.update(0, still, false, performance.now() + 100)
  return [yaw - look.yaw, look.pitch - pitch].map(v => even((v * 180) / Math.PI))
}
/** What a drag is worth: a quarter turn for half of the shorter side of the screen. */
const worth = (dx: number, dy: number) =>
  [dx, -dy].map(points => even((points / (Math.min(stage.width, stage.height) / 2)) * 90))
/** What began and ended with buttons that can be held, since the last time you asked. */
const edges = () => intents.take().map(e => `${e.id} ${e.down ? 'down' : e.cancelled ? 'taken away' : 'up'}`)

beforeEach(() => {
  vi.useFakeTimers()
  browser = 'pointer and touch events'
  open()
})
afterEach(() => {
  vi.useRealTimers()
  Object.defineProperty(globalThis, 'PointerEvent', PointerEvents)
})

describe.each(browsers)('with %s', kind => {
  beforeEach(() => {
    browser = kind
    open()
  })

  describe('two thumbs', () => {
    it.each([
      ['upright', 'left', upright],
      ['upright', 'right', upright],
      ['sideways', 'left', sideways],
      ['sideways', 'right', sideways],
    ] as const)('walks round a gate, keeps it in view and fires: held %s, stick on the %s', (_, side, stage) => {
      open({ stage, side })
      const walk = land(layout.rest).drag(layout.radius, 0)
      expect([walks(), turned()]).toEqual([right, worth(0, 0)])
      const eye = land(free()).drag(-60, 0)
      expect([walks(), turned()]).toEqual([right, worth(-60, 0)])
      eye.drag(0, -40)
      expect(turned()).toEqual(worth(0, -40))
      eye.drag(0, 70)
      expect(turned()).toEqual(worth(0, 70))
      eye.lift()
      const { x, y } = free()
      const again = land({ x: x + 20, y: y - 50 })
      expect([walks(), turned()]).toEqual([right, worth(0, 0)])
      again.drag(-60, 0).lift()
      expect([walks(), turned()]).toEqual([right, worth(-60, 0)])
      const fire = land('fire')
      expect([edges(), turned()]).toEqual([['fire down'], worth(0, 0)])
      fire.drag(-30, -20)
      expect([walks(), turned()]).toEqual([right, worth(-30, -20)])
      fire.lift()
      expect([edges(), walks()]).toEqual([['fire up'], right])
      walk.lift()
      expect([walks(), turned()]).toEqual([still, worth(0, 0)])
    })

    it('goes on with one thumb, whichever came first and whichever is lifted', () => {
      for (const looksFirst of [true, false])
        for (const liftsEye of [true, false]) {
          open()
          const early = looksFirst ? land(free()) : undefined
          const walk = land(layout.rest)
          const eye = early ?? land(free())
          walk.drag(0, -layout.radius)
          eye.drag(50, 0)
          expect([walks(), turned()]).toEqual([ahead, worth(50, 0)])
          if (liftsEye) eye.lift()
          else walk.lift()
          expect([walks(), turned()]).toEqual([liftsEye ? ahead : still, worth(0, 0)])
          if (liftsEye) walk.drag(layout.radius, layout.radius)
          else eye.drag(0, 30)
          expect([walks(), turned()]).toEqual(liftsEye ? [right, worth(0, 0)] : [still, worth(0, 30)])
        }
    })

    it('keeps what a thumb is for when it crosses the middle of the screen', () => {
      const walk = land(layout.rest).drag(270, 0)
      const eye = land(free()).drag(-200, 60)
      expect([walks(), turned()]).toEqual([right, worth(-200, 60)])
      walk.lift()
      eye.drag(-30, 0)
      expect([walks(), turned()]).toEqual([still, worth(-30, 0)])
    })

    it('looks around with a finger on your own figure, also when that stands where you walk otherwise', () => {
      // As on a phone, with a pistol in your hands: from head to foot, and the feet are on the stick.
      const it = { x: 87, y: 460, w: 96, h: 320 }
      const hips = { x: 135, y: 600 }
      expect(walksAt(hips, layout, false)).toBe(true)
      figure = it
      const eye = land(hips).drag(30, 0)
      expect([walks(), turned()]).toEqual([still, worth(30, 0)])
      // At the same time the other thumb can walk, and it does so on the stick and close to it.
      for (const at of [layout.rest, { x: 135, y: layout.rest.y }, { x: 135, y: layout.rest.y - 70 }]) {
        const walk = land(at).drag(0, -layout.radius)
        expect(walks(), `${at.x}, ${at.y}`).toEqual(ahead)
        walk.lift()
      }
      eye.lift()
      // Beside the figure it is as always.
      land({ x: 80, y: 600 }).drag(0, -layout.radius)
      expect(walks()).toEqual(ahead)
    })

    it('has one stick: a second finger there does nothing until it comes down again', () => {
      const first = land(layout.rest).drag(layout.radius, 0)
      const second = land({ x: layout.rest.x, y: layout.rest.y - 90 }).drag(0, -layout.radius)
      expect([walks(), turned()]).toEqual([right, worth(0, 0)])
      first.lift()
      // Nor does it when somebody else comes.
      land('jump').lift()
      second.drag(0, -20)
      expect([walks(), turned()]).toEqual([still, worth(0, 0)])
      second.lift()
      land(layout.rest).drag(0, -layout.radius)
      expect(walks()).toEqual(ahead)
    })

    it('has one view: a second finger there does nothing until it comes down again', () => {
      const first = land(free()).drag(30, 0)
      const second = land({ x: free().x + 40, y: free().y - 100 }).drag(0, 50)
      expect(turned()).toEqual(worth(30, 0))
      first.lift()
      land('jump').lift()
      second.drag(0, 50)
      expect(turned()).toEqual(worth(0, 0))
      second.lift()
      land(free()).drag(0, 50)
      expect(turned()).toEqual(worth(0, 50))
    })

    it.each(['left', 'right'] as const)(
      'walks from the lower corner on the %s, and looks from everywhere else',
      side => {
        open({ side })
        const { x, y, w } = layout.region
        const [inner, out] = side === 'left' ? [x + w, 1] : [x, -1]
        const corner = [
          { x: inner, y },
          { x: inner - 60 * out, y: y + 100 },
          { x: inner, y: stage.height - 25 },
        ]
        const beside = [
          { x: inner + out, y },
          { x: inner, y: y - 1 },
          { x: inner - 60 * out, y: y - 100 },
        ]
        for (const at of [...corner, ...beside]) {
          const thumb = land(at).drag(20, -20)
          const walking = walks().x > 0 && walks().y > 0
          const [walk, turn] = corner.includes(at) ? [true, worth(0, 0)] : [false, worth(20, -20)]
          expect([walking, turned()], `from ${at.x}, ${at.y}`).toEqual([walk, turn])
          thumb.lift()
        }
      },
    )

    it('turns the view as far in one long move as in ten short ones', () => {
      const turn = (steps: number) => {
        open()
        land(free()).drag(100, 40, steps)
        return turned()
      }
      expect([turn(1), turn(10)]).toEqual([worth(100, 40), worth(100, 40)])
    })

    it('knows that a finger holds the view, also when that does not move', () => {
      const walk = land(layout.rest)
      expect(touch.looking).toBe(false)
      const eye = land(free())
      expect(touch.looking).toBe(true)
      walk.lift()
      expect(touch.looking).toBe(true)
      eye.lift()
      expect(touch.looking).toBe(false)
    })
  })

  describe('buttons', () => {
    it('jumps at once, and once for each press, whatever clicks the browser sends as well', () => {
      const thumb = land('jump')
      expect(edges()).toEqual(['jump down'])
      click('jump')
      vi.advanceTimersByTime(5000)
      thumb.lift()
      click('jump')
      vi.advanceTimersByTime(699)
      click('jump')
      expect(edges()).toEqual(['jump up'])
    })

    it('counts every tap, also when several fit between two steps of the game', () => {
      for (let i = 0; i < 3; i++) land('jump').lift()
      expect(edges()).toEqual(Array(3).fill(['jump down', 'jump up']).flat())
    })

    it('takes a third finger while the others walk and look', () => {
      const walk = land(layout.rest).drag(0, -layout.radius)
      const eye = land(free())
      land('jump').lift()
      const duck = land('duck')
      eye.drag(30, 0)
      expect([edges(), walks(), turned()]).toEqual([['jump down', 'jump up', 'duck down'], ahead, worth(30, 0)])
      walk.lift()
      eye.lift()
      expect([edges(), intents.holds('duck')]).toEqual([[], true])
      duck.lift()
      expect(edges()).toEqual(['duck up'])
    })

    it('holds a button until the last of two fingers has left it', () => {
      const [first, second] = [land('fire'), land('fire')]
      first.lift()
      expect(intents.holds('fire')).toBe(true)
      second.lift()
      expect(intents.holds('fire')).toBe(false)
    })

    it('does what a button says when you let go of it, and once', () => {
      button('interact').dataset.said = 'Open door'
      const thumb = land('interact')
      click('interact')
      expect(done).toEqual([])
      thumb.lift()
      click('interact')
      expect(done).toEqual(['interact'])
    })

    it('takes two quick taps for one when the button does something else by the second one', () => {
      const thing = button('interact')
      vi.advanceTimersByTime(5000)
      land('interact').lift()
      expect(done).toEqual(['interact'])
      // As when it was Drop, and is Fire now.
      thing.dataset.do = 'fire'
      vi.advanceTimersByTime(250)
      const second = land('interact')
      // That is no reason to keep other fingers waiting.
      const third = land('jump')
      expect(edges()).toEqual(['jump down'])
      third.lift()
      second.lift()
      click('fire')
      expect([done, edges()]).toEqual([['interact'], ['jump up']])
      vi.advanceTimersByTime(400)
      land('interact').lift()
      expect(edges()).toEqual(['fire down', 'fire up'])
      // Whoever fires goes on firing, however fast.
      land('interact').lift()
      expect(edges()).toEqual(['fire down', 'fire up'])
    })

    it('knows that also when another button stands there by the second tap, as the bag where Done was', () => {
      const [thing, at] = [button('interact'), layout.places.interact!]
      land('interact').lift()
      thing.hidden = true
      const bag = add('duck', at)
      bag.dataset.do = 'inventory'
      land('interact').lift()
      vi.advanceTimersByTime(399)
      expect(done).toEqual(['interact'])
      vi.advanceTimersByTime(1)
      land('interact').lift()
      expect(done).toEqual(['interact', 'inventory'])
    })

    it('does nothing when the finger slides off, farther than a finger slips', () => {
      const { x, y, w, h } = layout.places.interact!
      const lift = (at: Point) => {
        done = []
        land('interact').to(at).lift()
        return done.length
      }
      expect([lift({ x: x - 14, y: y - 14 }), lift({ x: x + w + 14, y: y + h + 14 })]).toEqual([1, 1])
      expect([lift({ x: x - 15, y }), lift({ x: x + w + 15, y })]).toEqual([0, 0])
      expect([lift({ x, y: y - 15 }), lift({ x, y: y + h + 15 })]).toEqual([0, 0])
      // It does not press the button either that the finger is on now.
      expect([lift(spot('jump')), edges()]).toEqual([0, []])
    })

    it('still acts when the finger has come back to the button', () => {
      land('interact').drag(0, -100).drag(0, 100).lift()
      expect(done).toEqual(['interact'])
    })

    it('goes by where the finger leaves the glass, even if nobody told about the way there', () => {
      const thumb = land('interact')
      thumb.at = free()
      thumb.lift()
      expect(done).toEqual([])
    })

    it.each<[string, (el: HTMLButtonElement) => void]>([
      ['says something else', el => el.setAttribute('data-said', 'Close door')],
      ['does something else', el => el.setAttribute('data-do', 'choose')],
      ['is hidden', el => el.setAttribute('hidden', '')],
      ['is switched off', el => el.setAttribute('disabled', '')],
      ['has left the page', el => el.remove()],
    ])('does nothing when the button %s before you let go', (_, change) => {
      const el = button('interact')
      el.dataset.said = 'Open door'
      const thumb = land('interact')
      change(el)
      thumb.lift()
      el.dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true }))
      expect(done).toEqual([])
    })

    it('does not press a button that appears under a finger', () => {
      const eye = land(free())
      const { x, y } = free()
      add('interact', { x: x - 40, y: y - 40, w: 80, h: 80 })
      add('sprint', { x: x - 40, y: y - 40, w: 80, h: 80 })
      eye.drag(5, 0).lift()
      expect([done, edges(), turned()]).toEqual([[], [], worth(5, 0)])
    })

    it('does nothing with a button that is switched off', () => {
      button('jump').disabled = true
      land('jump').lift()
      click('jump')
      expect(edges()).toEqual([])
    })

    it('shows at once which button is pressed, and when sliding off has ended that', () => {
      const lit = (id: ActionId) => button(id).classList.contains('down')
      const thumb = land('interact')
      const seen = [lit('interact')]
      for (const way of [-100, 100]) {
        thumb.drag(0, way)
        seen.push(lit('interact'))
      }
      thumb.lift()
      expect([...seen, lit('interact')]).toEqual([true, false, true, false])
      // This one is held wherever the thumb goes.
      const fire = land('fire').drag(-100, -100)
      expect(lit('fire')).toBe(true)
      fire.lift()
      expect(lit('fire')).toBe(false)
    })

    it('sounds the horn when you press it, and not again when you let go', () => {
      open({ context: 'driver', buttons: inCar })
      button('horn').dataset.now = ''
      const thumb = land('horn')
      expect(done).toEqual(['horn'])
      thumb.lift()
      click('horn')
      expect(done).toEqual(['horn'])
    })
  })

  describe('one thumb that fires and looks', () => {
    it('aims from where the thumb came down, also far beside Fire, until it is lifted', () => {
      const thumb = land('fire')
      expect([edges(), turned(), touch.looking]).toEqual([['fire down'], worth(0, 0), true])
      thumb.drag(-150, 30)
      expect([edges(), turned()]).toEqual([[], worth(-150, 30)])
      thumb.lift()
      expect([edges(), turned(), touch.looking]).toEqual([['fire up'], worth(0, 0), false])
    })

    it('never fires with a thumb that only passes over Fire', () => {
      const { x, y } = spot('fire')
      const eye = land(free())
      eye
        .to({ x: x - 20, y })
        .to({ x, y })
        .to({ x: x + 60, y })
        .to({ x, y })
      expect(edges()).toEqual([])
      eye.lift()
      expect([edges(), done]).toEqual([[], []])
    })

    it('leaves the view to a finger that already looks around', () => {
      const eye = land(free())
      const fire = land('fire').drag(-40, 0)
      expect([edges(), turned()]).toEqual([['fire down'], worth(0, 0)])
      eye.drag(20, 0)
      expect(turned()).toEqual(worth(20, 0))
      fire.lift()
      eye.drag(20, 0)
      expect([edges(), turned()]).toEqual([['fire up'], worth(20, 0)])
    })

    it('does not give the view to the thumb on Fire when that finger is lifted for a moment', () => {
      const eye = land(free())
      const fire = land('fire').drag(-10, 0)
      eye.lift()
      fire.drag(-10, 0).drag(-10, 0)
      expect(turned()).toEqual(worth(0, 0))
      land(free()).drag(30, 0)
      expect([turned(), intents.holds('fire')]).toEqual([worth(30, 0), true])
    })

    it('tells a trigger that was taken away from one that was let go of', () => {
      land('fire').cancel()
      expect([edges(), turned()]).toEqual([['fire down', 'fire taken away'], worth(0, 0)])
    })

    it('holds a pedal and looks around with the same thumb', () => {
      open({ context: 'driver', buttons: inCar })
      for (const pedal of ['gas', 'brake'] as const) {
        const thumb = land(pedal)
        // A thumb is never quite still. As with Jump, the first 8 points do not count.
        for (let i = 0; i < 20; i++) thumb.drag(3, 2).drag(-3, -2)
        expect([edges(), turned()]).toEqual([[`${pedal} down`], worth(0, 0)])
        thumb.drag(-30, 0)
        expect([edges(), turned()]).toEqual([[], worth(-22, 0)])
        thumb.lift()
        expect(edges()).toEqual([`${pedal} up`])
      }
    })

    it('leaves the view to the camera behind the car while it only drives, also after it has slipped', () => {
      open({ context: 'driver', buttons: inCar })
      for (const pedal of ['gas', 'brake', 'handbrake', 'boost'] as const) {
        const thumb = land(pedal)
        expect([edges(), touch.looking], pedal).toEqual([[`${pedal} down`], false])
        thumb.drag(-20, 0)
        expect([intents.holds(pedal), touch.looking], pedal).toEqual([true, false])
        thumb.lift()
        edges()
      }
    })

    it('gives the view to another finger that comes to look around, and only begins anew after that', () => {
      open({ context: 'driver', buttons: inCar })
      const thumb = land('gas').drag(-10, 0)
      turned()
      const eye = land(free())
      expect(touch.looking).toBe(true)
      thumb.drag(-30, 0)
      eye.drag(20, 0)
      expect([turned(), intents.holds('gas')]).toEqual([worth(20, 0), true])
      eye.lift()
      thumb.drag(-8, 0)
      expect([turned(), touch.looking]).toEqual([worth(0, 0), false])
      thumb.drag(-10, 0)
      expect([turned(), touch.looking]).toEqual([worth(-10, 0), false])
    })

    it('does not jump when a finger that looked is lifted and the thumb on Jump goes on', () => {
      const eye = land(free())
      const thumb = land('jump')
      thumb.drag(-60, -30)
      expect(turned()).toEqual(worth(0, 0))
      eye.lift()
      // It has gone far already. From here on it counts, and again not the first 8 points.
      thumb.drag(-4, 0)
      expect(turned()).toEqual(worth(0, 0))
      thumb.drag(-16, 0)
      expect(turned()).toEqual(worth(-12, 0))
    })

    it('looks around with the thumb that has jumped, once it goes farther than a thumb slips', () => {
      const thumb = land('jump').drag(-8, 0)
      expect([turned(), touch.looking]).toEqual([worth(0, 0), false])
      thumb.drag(-1, 0)
      // The first 8 points were no wish to turn.
      expect([turned(), touch.looking]).toEqual([worth(-1, 0), true])
      thumb.drag(-30, 0)
      expect([edges(), turned()]).toEqual([['jump down'], worth(-30, 0)])
    })

    it('looks as far with it in one long move as in ten short ones', () => {
      land('jump').drag(-60, -80).lift()
      const [x, y] = turned()
      expect([x, y].map(v => v.toFixed(3))).toEqual(worth(-60 * 0.92, -80 * 0.92).map(v => v.toFixed(3)))
      const thumb = land('jump')
      for (let i = 0; i < 10; i++) thumb.drag(-6, -8)
      expect(turned().map(v => v.toFixed(3))).toEqual([x, y].map(v => v.toFixed(3)))
    })

    it('never looks around with a thumb on a button that waits for you to let go', () => {
      land('interact').drag(-100, 0).drag(-50, 0)
      expect([turned(), touch.looking]).toEqual([worth(0, 0), false])
    })
  })

  describe('after everything was let go of', () => {
    it('wants nothing more from the fingers that are down, until they come again', () => {
      const all = [land(free()), land('fire'), land('jump'), land('interact')]
      edges()
      letGo()
      expect([intents.holds('fire'), intents.holds('jump'), touch.looking]).toEqual([false, false, false])
      for (const finger of all) finger.drag(-30, 0).drag(30, 0)
      expect([turned(), edges(), touch.looking]).toEqual([worth(0, 0), [], false])
      for (const finger of all) finger.lift()
      expect([edges(), done, touch.fingers.size]).toEqual([[], [], 0])
      land('interact').lift()
      land('fire').drag(30, 0)
      expect([done, edges(), turned()]).toEqual([['interact'], ['fire down'], worth(30, 0)])
    })

    it('shows no button as pressed and no stick as held', () => {
      land(layout.rest).drag(40, 0)
      land('fire')
      letGo()
      expect([drawn, button('fire').className]).toEqual([undefined, ''])
    })

    it('walks on with the same thumb once that has been back in the middle', () => {
      const walk = land(layout.rest).drag(0, -layout.radius)
      letGo()
      walk.drag(layout.radius, 0)
      expect([walks(), drawn]).toEqual([still, undefined])
      walk.to(layout.rest)
      expect(walks()).toEqual(still)
      walk.drag(0, -layout.radius)
      expect(walks()).toEqual(ahead)
      walk.lift()
      expect(walks()).toEqual(still)
    })

    it('gives the stick to a new thumb, and not back to the one that still lies there', () => {
      const old = land(layout.rest).drag(0, -layout.radius)
      letGo()
      const thumb = land({ x: layout.rest.x, y: layout.rest.y - 100 }).drag(layout.radius, 0)
      expect(walks()).toEqual(right)
      old.to(layout.rest).drag(0, layout.radius).lift()
      expect(walks()).toEqual(right)
      thumb.lift()
      expect(walks()).toEqual(still)
    })

    it('forgets what all fingers were for when the phone is turned', () => {
      const all = [land(layout.rest).drag(30, 0), land(free()), land('fire'), land('interact')]
      edges()
      stage = sideways
      layout = arrange(stage, { side: 'left', slots: onFoot.map(id => slots[id]) })
      for (const id of onFoot) put(button(id), layout.places[slotOf(id, layout.alone)]!)
      letGo()
      touch.drop()
      all[0].drag(-30, 0).drag(0, -layout.radius)
      for (const finger of all.slice(1)) finger.drag(30, 0)
      expect([walks(), turned(), edges()]).toEqual([still, worth(0, 0), []])
      const walk = land(layout.rest).drag(layout.radius, 0)
      land(free()).drag(30, 0)
      for (const finger of all) finger.lift()
      expect([walks(), turned(), edges(), done]).toEqual([right, worth(30, 0), [], []])
      walk.lift()
      expect(walks()).toEqual(still)
    })

    it('has no finger left over after twenty turns of the phone with thumbs on it', () => {
      for (let i = 0; i < 20; i++) {
        const all = [land(layout.rest).drag(30, 0), land(free()), land('jump')]
        letGo()
        touch.drop()
        for (const finger of all) finger.lift()
      }
      expect([touch.fingers.size, walks(), touch.looking, intents.holds('jump')]).toEqual([0, still, false, false])
    })
  })

  it('does nothing behind a window, nor afterwards until a finger comes down again', () => {
    plays = false
    const all = [land(layout.rest), land(free()), land('fire'), land('interact')]
    for (const finger of all) finger.drag(30, 0)
    click('jump', 0)
    plays = true
    for (const finger of all) finger.drag(-30, 0).drag(30, 0)
    expect([walks(), turned(), edges(), drawn]).toEqual([still, worth(0, 0), [], undefined])
    for (const finger of all) finger.lift()
    expect([edges(), done]).toEqual([[], []])
    land(layout.rest).drag(layout.radius, 0)
    // Whoever shows the buttons for thumbs has heard of all five.
    expect([walks(), noticed]).toEqual([right, 5])
  })

  it('finds everything where you see it when the phone has pushed the page away', () => {
    pushed = { x: 30, y: -120 }
    const walk = land(layout.rest).drag(0, -layout.radius)
    expect([walks(), drawn?.zero]).toEqual([ahead, layout.rest])
    const { x, y } = layout.places.interact!
    land('interact').to({ x, y }).lift()
    land({ x: layout.region.x, y: layout.region.y - 5 }).drag(30, 0)
    expect([done, turned(), walks()]).toEqual([['interact'], worth(30, 0), ahead])
    walk.lift()
    expect(walks()).toEqual(still)
  })

  it('holds nothing any more when all fingers have gone, whatever they did', () => {
    // Always the same fingers, but in no order that anybody would think of.
    let seed = 11
    const some = <T>(all: readonly T[]) => {
      seed = (seed * 16807) % 2147483647
      return all[seed % all.length]
    }
    let times = 0
    for (let i = 0; i < 400; i++) {
      const finger = some([...glass])
      const does = some(['land', 'land', 'drag', 'drag', 'drag', 'lift', 'lift', 'cancel', 'let go', 'turn'])
      if (does === 'land') land(some([layout.rest, free(), ...onFoot]))
      else if (does === 'drag') finger?.drag(some([-90, -9, 0, 60]), some([-60, 0, 9, 90]))
      else if (does === 'lift') finger?.lift()
      else if (does === 'cancel') finger?.cancel()
      else letGo()
      if (does === 'turn') touch.drop()
      if (glass.size) continue
      times++
      expect([touch.fingers.size, walks(), touch.looking, drawn]).toEqual([0, still, false, undefined])
      expect([onFoot.filter(id => intents.holds(id)), root.querySelector('.down')]).toEqual([[], null])
      const thumb = land(layout.rest).drag(0, -layout.radius)
      expect(walks()).toEqual(ahead)
      thumb.lift()
    }
    expect(times).toBeGreaterThan(20)
  })
})

describe('the stick', () => {
  it('has its middle where the thumb came down, however far the thumb goes', () => {
    const from = { x: layout.rest.x + 13, y: layout.rest.y - 70 }
    const thumb = land(from)
    expect(walks()).toEqual(still)
    thumb.drag(200, -300)
    expect(Math.hypot(walks().x, walks().y)).toBeCloseTo(1)
    thumb.to(from)
    expect(walks()).toEqual(still)
    thumb.drag(-layout.radius, 0)
    expect(walks()).toEqual({ x: -1, y: 0 })
  })

  it('does nothing for the first tenth of its way, and grows evenly from there', () => {
    const thumb = land(layout.rest)
    const push = (part: number) => {
      thumb.to({ x: layout.rest.x, y: layout.rest.y - part * layout.radius })
      return walks()
    }
    for (const part of [0, 0.05, 0.099]) expect(push(part)).toEqual(still)
    for (const part of [0.101, 0.4, 0.75, 0.999, 1])
      expect(push(part)).toEqual({ x: 0, y: expect.closeTo((part - 0.1) / 0.9, 5) })
    expect(push(2)).toEqual(ahead)
  })

  it('stops you at once when the thumb is lifted', () => {
    land(layout.rest).drag(0, -layout.radius).lift()
    expect([walks(), intents.move.device, intents.rim]).toEqual([still, undefined, false])
  })

  it('is drawn where the thumb came down, with a knob that stops at the rim', () => {
    expect(drawn).toBeUndefined()
    const zero = { x: 100, y: 600 }
    const thumb = land(zero)
    expect(drawn).toEqual({ zero, knob: still })
    thumb.drag(30, -20)
    expect(drawn).toEqual({ zero, knob: { x: expect.closeTo(30), y: expect.closeTo(-20) } })
    thumb.to({ x: 100, y: 100 })
    expect(drawn).toEqual({ zero, knob: { x: 0, y: -layout.radius } })
    thumb.lift()
    expect(drawn).toBeUndefined()
  })

  it('sprints from 95% of its way on, until it comes back below 88%', () => {
    const thumb = land(layout.rest)
    const sprints = [0.94, 0.951, 0.9, 0.881, 0.879, 0.94, 1].map(part => {
      thumb.to({ x: layout.rest.x + part * layout.radius, y: layout.rest.y })
      return intents.rim
    })
    expect(sprints).toEqual([false, true, true, true, false, false, true])
  })

  it('never sprints by itself for people who do not want that', () => {
    open({ settings: { edgeSprint: false } })
    land(layout.rest).drag(0, -100)
    expect([walks(), intents.rim]).toEqual([ahead, false])
  })

  it('steers a car only to the sides, so that the thumb may slip up and down', () => {
    open({ context: 'driver', buttons: inCar })
    const thumb = land(layout.rest).drag(28, 0)
    const steers = walks()
    expect(steers).toEqual({ x: expect.closeTo(4 / 9, 5), y: 0 })
    thumb.drag(0, -50)
    expect([walks(), drawn?.knob]).toEqual([steers, { x: expect.closeTo(28), y: 0 }])
  })

  it('also drives the car when there is only one hand', () => {
    open({ context: 'driver', buttons: ['menu', 'handbrake', 'boost', 'horn'], alone: 'stick' })
    land(layout.rest).drag(0, -layout.radius)
    expect(walks()).toEqual(ahead)
  })

  it('counts from the middle that you see when it stays in its place', () => {
    open({ settings: { stick: 'fixed' } })
    const { rest, radius } = layout
    const thumb = land({ x: rest.x + radius / 2, y: rest.y })
    expect(walks()).toEqual({ x: expect.closeTo(4 / 9, 5), y: 0 })
    expect(drawn).toEqual({ zero: rest, knob: { x: expect.closeTo(radius / 2), y: 0 } })
    thumb.to(rest)
    expect(walks()).toEqual(still)
    thumb.to({ x: rest.x, y: rest.y - radius })
    expect(walks()).toEqual(ahead)
  })

  it('begins under the only thumb, whatever was chosen for two', () => {
    open({ settings: { stick: 'fixed' }, alone: 'stick' })
    const thumb = land({ x: layout.rest.x - 40, y: layout.rest.y })
    expect(walks()).toEqual(still)
    thumb.drag(0, -layout.radius)
    expect(walks()).toEqual(ahead)
  })

  it('takes a thumb that misses it a little when it stays in its place, and leaves the rest for looking', () => {
    open({ settings: { stick: 'fixed' } })
    const above = (distance: number) => land({ x: layout.rest.x, y: layout.rest.y - layout.radius - distance })
    const near = above(20)
    expect(walks()).toEqual(ahead)
    near.lift()
    above(40).drag(30, 0)
    expect([walks(), turned()]).toEqual([still, worth(30, 0)])
  })

  it.each([
    [320, 568],
    [390, 844],
    [430, 932],
    [568, 320],
    [844, 390],
    [932, 430],
  ])('can be pushed all the way to every side from wherever a thumb comes down: %i x %i', (width, height) => {
    const safe =
      height > width ? { left: 0, top: 59, right: 8, bottom: 34 } : { left: 59, top: 0, right: 0, bottom: 21 }
    for (const side of ['left', 'right'] as const) {
      open({ stage: { width, height, safe }, side })
      const { x, y, w, h } = layout.region
      const corners = [x, x + w].flatMap(x => [y, y + h].map(y => ({ x, y })))
      // The last one is where a phone is about to take the thumb for itself.
      for (const from of [...corners, { x: side === 'left' ? 20 : width - 20, y: height - 20 }]) {
        const thumb = land(from)
        expect(walks()).toEqual(still)
        for (let i = 0; i < 8; i++) {
          const [dx, dy] = [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)].map(even)
          // As far as the stick goes, or the screen.
          const across = (dx < 0 ? from.x : width - from.x) / Math.abs(dx)
          const along = (dy < 0 ? from.y : height - from.y) / Math.abs(dy)
          const far = Math.min(layout.radius, across, along)
          thumb.to({ x: from.x + dx * far, y: from.y + dy * far })
          expect(walks(), `from ${from.x}, ${from.y}`).toEqual({ x: expect.closeTo(dx, 5), y: expect.closeTo(-dy, 5) })
        }
        thumb.to(from)
        expect(walks()).toEqual(still)
        thumb.lift()
      }
    }
  })

  it.each([
    ['upright', upright],
    ['sideways', sideways],
  ] as const)('does not begin so near to the edge of the glass that one side would be out of reach: %s', (_, stage) => {
    const { width, height } = stage
    for (const side of ['left', 'right'] as const) {
      const outer = (distance: number) => (side === 'left' ? distance : width - distance)
      const inwards = side === 'left' ? 1 : -1
      const { y } = arrange(stage, { side, slots: [] }).region
      const starts = (distance: number) => [
        { x: outer(distance), y: y + 60 },
        { x: outer(120), y: height - distance },
      ]
      for (const from of starts(15)) {
        open({ stage, side })
        const thumb = land(from).drag(60 * inwards, -60)
        expect([walks(), drawn, turned()], `${from.x}, ${from.y}`).toEqual([still, undefined, worth(0, 0)])
        // Nor does it keep the stick from the next one.
        const next = land(layout.rest).drag(0, -layout.radius)
        expect(walks()).toEqual(ahead)
        next.lift()
        thumb.lift()
      }
      for (const from of starts(16)) {
        open({ stage, side })
        const thumb = land(from)
        thumb.to({ x: outer(0), y: from.y })
        expect(Math.abs(walks().x), `${from.x}, ${from.y}`).toBe(1)
        thumb.to({ x: from.x, y: height })
        expect(walks()).toEqual({ x: 0, y: -1 })
        thumb.lift()
      }
    }
  })

  it('may be put down at the very edge when it stays in its place', () => {
    open({ settings: { stick: 'fixed' } })
    const { rest, radius } = layout
    land({ x: Math.max(1, rest.x - radius - 27), y: rest.y })
    expect(walks()).toEqual({ x: -1, y: 0 })
  })

  it('does not come back while a window lies over the game, not even through its middle', () => {
    const walk = land(layout.rest).drag(0, -layout.radius)
    intents.enter('menu')
    touch.forget()
    plays = false
    walk.to(layout.rest).drag(0, -layout.radius)
    expect([walks(), drawn]).toEqual([still, undefined])
  })
})

describe.each(browsers)('a single hand, with %s', kind => {
  /** Two buttons of the grid for one hand, one above the other. */
  const grid: Button[] = ['menu', 'jump', 'fire', 'aim', 'interact']
  beforeEach(() => {
    browser = kind
    open({ alone: 'stick', side: 'right', buttons: grid })
  })
  /** So far to the left of a button. */
  const beside = (id: Button, far: number): Point => {
    const { x, y, h } = layout.places[slotOf(id, layout.alone)]!
    return { x: x - far, y: y + h / 2 }
  }

  it('may slide a good way while it presses, and changes its mind farther away', () => {
    for (const far of [20, 55, 60]) {
      vi.advanceTimersByTime(1000)
      land('interact').to(beside('interact', far)).lift()
    }
    expect(done).toEqual(['interact', 'interact'])
    open()
    vi.advanceTimersByTime(1000)
    land('interact').to(beside('interact', 20)).lift()
    expect(done).toEqual([])
  })

  it('presses a button that it misses by a little, which two hands do not', () => {
    // At the outer edge there is nothing else beside it.
    const { x, y, w, h } = layout.places.menu!
    const [near, far] = [8, 9].map(by => ({ x: x + w / 2, y: y + h + by }))
    land(near).lift()
    expect(done).toEqual(['menu'])
    vi.advanceTimersByTime(1000)
    land(far).lift()
    expect(done).toEqual(['menu'])
    open({ buttons: grid })
    vi.advanceTimersByTime(1000)
    const two = layout.places.menu!
    land({ x: two.x + two.w / 2, y: two.y + two.h + 8 }).lift()
    expect(done).toEqual([])
  })

  it('never presses a button that is not there', () => {
    button('menu').hidden = true
    const { x, y, w, h } = layout.places.menu!
    land({ x: x + w / 2, y: y + h + 4 }).lift()
    button('menu').hidden = false
    button('menu').disabled = true
    vi.advanceTimersByTime(1000)
    land({ x: x + w / 2, y: y + h + 4 }).lift()
    expect(done).toEqual([])
  })

  it('does not undo with the second half of a double tap what the first one has done', () => {
    const go = button('interact')
    go.dataset.said = 'Go'
    land('interact').lift()
    // By now the button says something else.
    go.dataset.said = 'Stop'
    vi.advanceTimersByTime(200)
    land('interact').lift()
    expect(done).toEqual(['interact'])
    vi.advanceTimersByTime(600)
    land('interact').lift()
    expect(done).toEqual(['interact', 'interact'])
  })

  it('may press a button several times that goes on to say the same', () => {
    for (let i = 0; i < 3; i++) {
      land('interact').lift()
      vi.advanceTimersByTime(120)
    }
    expect(done).toEqual(['interact', 'interact', 'interact'])
  })

  it('does not look away when the second half of a double tap misses the button', () => {
    const { x, y, w } = layout.places.jump!
    const above: Point = { x: x + w / 2, y: y - 12 }
    land('jump').lift()
    vi.advanceTimersByTime(150)
    land(above).drag(-60, -60).lift()
    expect(turned()).toEqual(worth(0, 0))
    vi.advanceTimersByTime(600)
    land(above).drag(-60, -60)
    expect(turned()).toEqual(worth(-60, -60))
  })

  it('takes the stick along beyond its rim, so that every way back begins at once', () => {
    const { rest, radius } = layout
    const thumb = land(rest).drag(-radius - 30, 0)
    expect(walks()).toEqual({ x: -1, y: 0 })
    // With two hands the first 30 points back would do nothing at all.
    thumb.drag(radius, 0)
    expect(walks()).toEqual(still)
    thumb.drag(radius, 0)
    expect(walks()).toEqual(right)
  })

  it('has the rim of the stick for running, also when Sprint has a button for two hands', () => {
    open({ alone: 'stick', side: 'right', buttons: grid, settings: { edgeSprint: false } })
    land(layout.rest).drag(0, -layout.radius)
    expect(intents.rim).toBe(true)
  })

  it('brings back the buttons with a touch after a gamepad was used, and does nothing else with it', () => {
    away = true
    const thumb = land(layout.rest).drag(0, -layout.radius)
    expect([noticed, walks(), turned()]).toEqual([1, still, worth(0, 0)])
    thumb.lift()
    away = false
    land(layout.rest).drag(0, -layout.radius)
    expect(walks()).toEqual(ahead)
  })
})

describe.each(browsers)('a single hand with arrows, with %s', kind => {
  const wheel: Button[] = ['menu', 'boost', 'steerLeft', 'steerRight', 'gas', 'brake', 'handbrake']
  const feet: Button[] = ['menu', 'jump', 'turnLeft', 'turnRight', 'forward', 'back']
  const inCar = () => open({ alone: 'arrows', side: 'right', buttons: wheel, context: 'driver' })
  const afoot = () => open({ alone: 'arrows', side: 'right', buttons: feet })
  beforeEach(() => {
    browser = kind
  })

  it('goes on with an arrow under a thumb that strays or trembles, and does not look around with it', () => {
    for (const [begin, all] of [
      [inCar, ['steerLeft', 'gas', 'brake', 'handbrake']],
      [afoot, ['turnRight', 'forward', 'back']],
    ] as const)
      for (const id of all) {
        begin()
        const thumb = land(id)
        for (const by of [9, -18, 12, 4, -30]) thumb.drag(by, by / 2)
        expect([turned(), edges()]).toEqual([worth(0, 0), [`${id} down`]])
        thumb.lift()
        expect(edges()).toEqual([`${id} up`])
      }
  })

  it('still looks around after a jump with the same thumb', () => {
    afoot()
    land('jump').drag(-58, 0)
    expect(turned()).toEqual(worth(-50, 0))
  })

  it('presses the other arrow when the thumb slides onto that, as on the cross of a gamepad', () => {
    for (const [begin, left, other] of [
      [inCar, 'steerLeft', 'steerRight'],
      [afoot, 'turnLeft', 'turnRight'],
    ] as const) {
      begin()
      const thumb = land(left)
      expect(button(left).classList.contains('down')).toBe(true)
      thumb.to(other)
      // The first one was not a short press.
      expect(edges()).toEqual([`${left} down`, `${left} taken away`, `${other} down`])
      expect([left, other].map(id => button(id).classList.contains('down'))).toEqual([false, true])
      thumb.to(left)
      expect(edges()).toEqual([`${other} taken away`, `${left} down`])
      thumb.lift()
      expect(edges()).toEqual([`${left} up`])
    }
  })

  it('does not stop the car with a thumb that slides over the lower arrow, or onto one that is not there', () => {
    inCar()
    const thumb = land('steerLeft').to('brake')
    expect(edges()).toEqual(['steerLeft down'])
    button('steerRight').hidden = true
    thumb.to('steerRight')
    expect(edges()).toEqual([])
    thumb.lift()
    expect(edges()).toEqual(['steerLeft up'])
  })

  it('presses the other arrow with two hands only when the thumb is lifted', () => {
    open({ buttons: ['menu', 'gas', 'brake'], context: 'driver' })
    land('gas').to('brake')
    expect(edges()).toEqual(['gas down'])
  })
})

describe.each(browsers)('just after a list has gone from under the thumb, with %s', kind => {
  beforeEach(() => {
    browser = kind
    open({ alone: 'tap', side: 'right', buttons: ['menu', 'jump', 'interact'] })
    early = true
  })

  it('presses nothing, not even what it misses by a little, and goes nowhere', () => {
    land('jump').lift()
    const { x, y, w } = layout.places.menu!
    land({ x: x + w / 2, y: y - 6 }).lift()
    land({ x: 120, y: 300 }).lift()
    expect([done, tapped, edges()]).toEqual([[], [], []])
    early = false
    vi.advanceTimersByTime(600)
    land('jump').lift()
    land({ x: 120, y: 300 }).lift()
    expect([done, tapped.length, edges()]).toEqual([[], 1, ['jump down', 'jump up']])
  })

  it('looks around and walks at once, because nobody does that by accident', () => {
    land({ x: 120, y: 300 }).drag(60, 0).lift()
    expect(turned()).toEqual(worth(48, 0))
    open({ alone: 'stick', side: 'right', buttons: ['menu', 'jump'] })
    early = true
    land(layout.rest).drag(0, -layout.radius)
    expect(walks()).toEqual(ahead)
  })
})

describe.each(browsers)('somebody who only taps, with %s', kind => {
  const few: Button[] = ['menu', 'jump', 'interact']
  beforeEach(() => {
    browser = kind
    open({ alone: 'tap', side: 'right', buttons: few })
  })
  const there: Point = { x: 120, y: 300 }

  it('goes to the place where the finger came down, once it is lifted', () => {
    const finger = land(there)
    expect(tapped).toEqual([])
    // A hand that trembles, or that slides a little as it lets go.
    finger.drag(6, 6).lift()
    expect(tapped).toEqual([[{ x: 120, y: 0, z: 300, far: false }, there]])
    expect(turned()).toEqual(worth(0, 0))
  })

  it.each([
    // As long as a press takes, and what that thumb gets of it. Each step is one picture.
    ['usual', 1, 1],
    ['slower', 1, 1],
    ['trembling', 0.9, 0.75],
    ['weak', 1, 1],
  ] as const)('hears a thumb that shakes: the %s one', (name, quick, slow) => {
    const shakes = shaking(thumbs[name], dice(3))
    for (const [steps, heard] of [
      [7, quick],
      [24, slow],
    ]) {
      let was = shakes()
      tapped = []
      for (let i = 0; i < 100; i++) {
        const finger = land(there)
        for (let step = 0; step < steps; step++) {
          vi.advanceTimersByTime(1000 / 60)
          const now = shakes()
          finger.drag((now.x - was.x) * 58, (now.y - was.y) * 58)
          was = now
        }
        finger.lift()
        vi.advanceTimersByTime(1000)
      }
      expect(tapped.length).toBeGreaterThanOrEqual(100 * heard)
      expect(tapped.every(([, at]) => at.x === there.x && at.y === there.y)).toBe(true)
    }
  })

  it.each([
    ['a quick look to the side', 40, 200, 0],
    ['a small one that takes its time', 25, 700, 0],
    ['one that slips and is over at once', 25, 200, 1],
    ['a slow touch that stays there', 10, 5000, 1],
  ])('knows a tap from looking around: %s', (_, far, time, taps) => {
    const finger = land(there).drag(far, 0)
    vi.advanceTimersByTime(time)
    finger.lift()
    expect(tapped).toHaveLength(taps)
  })

  it.each([
    ['a small correction of the aim', 25, 0],
    ['a tap that stays there', 6, 1],
  ])('knows a tap from aiming, however quick that is: %s', (_, far, taps) => {
    aims = true
    const finger = land(there).drag(far, 0)
    vi.advanceTimersByTime(200)
    finger.lift()
    expect(tapped).toHaveLength(taps)
  })

  it('goes nowhere after a look around that ends where it began', () => {
    land(there).drag(41, 0).drag(-41, 0).lift()
    expect(tapped).toEqual([])
  })

  it('looks around by dragging, and goes nowhere then', () => {
    const finger = land(there).drag(60, 0)
    // The beginning of the way, which could have been a tap, does not count.
    expect(turned()).toEqual(worth(48, 0))
    finger.drag(-60, 0).lift()
    expect([tapped, turned()]).toEqual([[], worth(-60, 0)])
  })

  it('has no stick anywhere', () => {
    land({ x: 300, y: 700 }).drag(0, -60)
    expect([walks(), drawn]).toEqual([still, undefined])
  })

  it.each<[string, () => void]>([
    ['a call comes in', letGo],
    ['another window opens', () => (plays = false)],
  ])('goes nowhere when %s before the finger is lifted', (_, happens) => {
    const finger = land(there)
    happens()
    if (!plays) letGo()
    finger.lift()
    expect(tapped).toEqual([])
  })

  it('goes nowhere with a finger that the browser takes away', () => {
    land(there).cancel()
    expect(tapped).toEqual([])
  })

  it('goes nowhere when there is nothing, or when a button was meant', () => {
    land({ x: 200, y: 30 }).lift()
    const { x, y, w } = layout.places.interact!
    land({ x: x + w / 2, y: y - 12 }).lift()
    expect([tapped, done]).toEqual([[], []])
  })

  it('does not go to a place when somebody plays with a stick or arrows, or with two hands', () => {
    for (const alone of ['stick', 'arrows', undefined] as const) {
      open({ alone, side: 'right', buttons: few })
      land(there).lift()
      expect(tapped).toEqual([])
    }
  })

  it('looks around as a passenger, and drives as somebody at the wheel', () => {
    open({ alone: 'tap', side: 'right', buttons: ['menu', 'horn'], context: 'passenger' })
    land(there).lift()
    expect(tapped).toEqual([])
    open({ alone: 'tap', side: 'right', buttons: ['menu', 'horn'], context: 'driver' })
    land(there).lift()
    expect(tapped).toHaveLength(1)
  })
})

describe.each(browsers)('when a finger was there, with %s', kind => {
  beforeEach(() => {
    browser = kind
    open()
  })

  it.each([
    ['a little before the page hears of it', (now: number) => now - 7, (now: number) => now - 7],
    ['never after that', (now: number) => now + 4, (now: number) => now],
    // The years since 1970, or nothing at all.
    ['is unknown where the browser counts otherwise', () => 1.7e12, (now: number) => now],
    ['is unknown where it does not count', () => 0, (now: number) => now],
  ])('%s', (_, says, counts) => {
    const now = 50_000
    vi.spyOn(performance, 'now').mockReturnValue(now)
    vi.spyOn(Event.prototype, 'timeStamp', 'get').mockReturnValue(says(now))
    const drag = vi.spyOn(look, 'drag')
    land(free()).drag(30, 0).lift()
    const times = drag.mock.calls.map(([, , , , at]) => at)
    expect(new Set(times)).toEqual(new Set([counts(now)]))
  })
})

describe('clicks', () => {
  it('counts them for people with a keyboard or a screen reader, also right after a touch', () => {
    click('jump', 0)
    click('interact', 1)
    land('interact').lift()
    click('interact', 0)
    expect([edges(), done]).toEqual([
      ['jump down', 'jump up'],
      ['interact', 'interact', 'interact'],
    ])
  })

  it('counts them again some time after the last touch', () => {
    land('interact').lift()
    vi.advanceTimersByTime(700)
    click('interact')
    expect(done).toEqual(['interact', 'interact'])
  })

  it('does not count them after a touch, also when two buttons were tapped and the clicks come late', () => {
    land('jump').lift()
    land('interact').lift()
    click('jump')
    click('interact')
    expect([edges(), done]).toEqual([['jump down', 'jump up'], ['interact']])
  })

  it('does not count the one of a finger that came down on a window which has closed since then', () => {
    plays = false
    const finger = land('interact')
    plays = true
    finger.lift()
    click('interact')
    expect(done).toEqual([])
    vi.advanceTimersByTime(700)
    click('interact')
    expect(done).toEqual(['interact'])
  })

  it('tells them from touches, because the page shows other hints for a keyboard', () => {
    const by: string[] = []
    intents.onAction = (_, device) => by.push(device)
    land('interact').lift()
    click('interact', 0)
    expect(by).toEqual(['touch', 'keys'])
    land('jump')
    expect(intents.take()[0].device).toBe('touch')
  })

  it('switches sprinting on by a click, as by a finger on the same button', () => {
    const sprints = (press: () => void) => {
      open({ buttons: ['sprint'] })
      const stance = new Stance()
      press()
      for (const edge of intents.take()) stance.edge(edge, settings)
      return stance.step(bodyFrom(1), true).sprint
    }
    expect(sprints(() => land('sprint').lift())).toBe(true)
    expect(sprints(() => click('sprint', 0))).toBe(true)
  })

  it('does nothing for a click beside the buttons', () => {
    view.click()
    expect([done, edges(), noticed]).toEqual([[], [], 0])
  })
})

describe('a finger that goes without a word, as on iPhones', () => {
  it.each<[string, (other: Finger) => void]>([
    ['comes', () => land('jump')],
    ['moves', other => other.drag(5, 0)],
    ['is lifted', other => other.lift()],
    ['is taken away', other => other.cancel()],
  ])('no longer walks or fires as soon as another one %s', (_, tell) => {
    const other = land('interact')
    const lost = [land(layout.rest).drag(0, -layout.radius), land('fire')]
    for (const finger of lost) finger.vanish()
    tell(other)
    expect([walks(), drawn, intents.holds('fire')]).toEqual([still, undefined, false])
  })

  it('has not let go on purpose, so a weapon with a charge does not fire', () => {
    const eye = land(free())
    land('fire').vanish()
    eye.drag(5, 0)
    expect(edges()).toEqual(['fire down', 'fire taken away'])
  })

  it('leaves the stick to the next thumb at once, and the others go on with what they do', () => {
    const eye = land(free())
    land(layout.rest).drag(0, -layout.radius).vanish()
    const thumb = land({ x: layout.rest.x + 20, y: layout.rest.y })
    expect(walks()).toEqual(still)
    thumb.drag(layout.radius, 0)
    eye.drag(30, 0)
    expect([walks(), turned()]).toEqual([right, worth(30, 0)])
  })

  it('leaves the stick to the next thumb, also when Safari tells about both in one event', () => {
    const lost = land(layout.rest).drag(0, -layout.radius)
    lost.vanish()
    const thumb = new Finger({ x: layout.rest.x + 20, y: layout.rest.y })
    thumb.point('pointerdown')
    // The late end of the old thumb. For the new one no touchstart comes.
    send('touchend', [lost])
    thumb.drag(layout.radius, 0)
    expect(walks()).toEqual(right)
  })

  it('leaves the stick to a thumb that comes down on the very same spot', () => {
    land(layout.rest).vanish()
    land(layout.rest).drag(layout.radius, 0)
    expect(walks()).toEqual(right)
  })

  it('leaves a stick that you see under the next thumb, before that has moved', () => {
    land(layout.rest).drag(0, -layout.radius).vanish()
    const thumb = land({ x: layout.rest.x + 20, y: layout.rest.y })
    expect(drawn).toEqual({ zero: thumb.at, knob: still })
  })

  it('leaves the view to the next finger at once', () => {
    land(free()).drag(30, 0).vanish()
    turned()
    land({ x: free().x - 20, y: free().y }).drag(20, 0)
    expect(turned()).toEqual(worth(20, 0))
  })

  it('leaves the view to a thumb that comes down on Fire', () => {
    land(free()).drag(30, 0).vanish()
    const fire = land('fire').drag(-20, 0)
    turned()
    fire.drag(-20, 0)
    expect(turned()).toEqual(worth(-20, 0))
  })

  it('does not leave the view to a thumb on Fire while another finger has it', () => {
    const eye = land(free())
    land('interact').vanish()
    land('fire').drag(-20, 0)
    expect(turned()).toEqual([0, 0])
    eye.drag(30, 0)
    expect(turned()).toEqual(worth(30, 0))
  })

  it('leaves the view to a thumb on Jump only after the first points of its way, as always', () => {
    land(free()).vanish()
    const jump = land('jump').drag(5, 0)
    expect(turned()).toEqual([0, 0])
    jump.drag(60, 0)
    expect(turned()[0]).toBeGreaterThan(10)
  })

  it('does not leave the view to a thumb that was on Fire before, when the one that looked comes back', () => {
    const eye = land(free())
    const fire = land('fire')
    eye.vanish()
    land({ x: free().x + 10, y: free().y }).drag(30, 0)
    fire.drag(-5, 0)
    expect(turned()).toEqual(worth(30, 0))
  })

  it('leaves nothing to a second finger that was there before: that one has to come down again', () => {
    const first = land(layout.rest).drag(layout.radius, 0)
    const second = land({ x: layout.rest.x, y: layout.rest.y - 90 })
    first.vanish()
    land('jump').lift()
    second.drag(0, -layout.radius)
    expect(walks()).toEqual(still)
  })

  it('leaves nothing to a finger that came down behind a window', () => {
    plays = false
    const early = land(layout.rest)
    plays = true
    land({ x: layout.rest.x, y: layout.rest.y - 90 }).vanish()
    land('jump').lift()
    early.drag(3, 0).drag(0, -layout.radius)
    expect(walks()).toEqual(still)
  })
})

describe('a finger that comes without a word, as on iPhones', () => {
  it('walks from where the list of touches first has it', () => {
    const eye = land(free())
    const thumb = new Finger(layout.rest)
    eye.drag(5, 0)
    expect([walks(), drawn?.zero]).toEqual([still, layout.rest])
    thumb.drag(0, -layout.radius, 4)
    expect(walks()).toEqual(ahead)
    thumb.lift()
    expect([walks(), touch.fingers.size]).toEqual([still, 1])
  })

  it.each(browsers.slice(0, 2))('is heard from its first move on when it is alone, with %s', kind => {
    browser = kind
    open()
    const thumb = new Finger(layout.rest).drag(2, 0)
    expect(walks()).toEqual(still)
    thumb.drag(0, -layout.radius)
    expect(walks()).toEqual(ahead)
    thumb.lift()
    expect([walks(), touch.fingers.size]).toEqual([still, 0])
  })

  it.each(browsers.slice(0, 2))('is heard from its first move on beside another one, too, with %s', kind => {
    browser = kind
    open()
    const eye = land(free())
    new Finger(layout.rest).drag(2, 0).drag(0, -layout.radius)
    eye.drag(30, 0)
    expect([walks(), turned()]).toEqual([ahead, worth(30, 0)])
  })

  it('presses a button once, although both kinds of events tell about it', () => {
    const eye = land(free())
    const finger = new Finger('jump')
    eye.drag(5, 0)
    finger.drag(20, 0).drag(-15, 5)
    new Finger('duck').drag(2, 0)
    expect(edges()).toEqual(['jump down', 'duck down'])
  })

  it('presses a button once, also when it then moves fast', () => {
    const eye = land(free())
    const finger = new Finger('fire')
    eye.drag(5, 0)
    finger.drag(-60, 0)
    expect(edges()).toEqual(['fire down'])
  })

  it('is not one that has just gone, although a last word about that comes late', () => {
    const fire = land('fire')
    fire.lift()
    fire.point('pointermove', undefined, { buttons: 0 })
    expect(edges()).toEqual(['fire down', 'fire up'])
  })

  it('does what the button says when it is lifted, like any other', () => {
    const eye = land(free())
    const [fire, interact] = [new Finger('fire'), new Finger('interact')]
    eye.drag(5, 0)
    fire.lift()
    interact.lift()
    click('interact')
    expect([edges(), done]).toEqual([['fire down', 'fire up'], ['interact']])
  })
})

describe('capture', () => {
  const refuse = () => {
    throw new DOMException('There is no such pointer', 'NotFoundError')
  }

  it('gives every finger to the game as a whole, so that nothing on the page can lose one', () => {
    const all = [land(layout.rest), land(free()), land('fire'), land('jump', 'mouse')]
    expect(all.map(finger => owners.get(finger.id))).toEqual([root, root, root, root])
  })

  it.each(browsers.slice(0, 2))('goes on without it when the browser refuses, with %s', kind => {
    browser = kind
    open()
    root.setPointerCapture = refuse
    const walk = land(layout.rest).drag(0, -layout.radius)
    const fire = land('fire').drag(-30, 0)
    expect([walks(), edges(), turned()]).toEqual([ahead, ['fire down'], worth(-30, 0)])
    walk.lift()
    fire.cancel()
    expect([walks(), edges()]).toEqual([still, ['fire taken away']])
  })

  it('stops firing when the browser refuses and the mouse button comes up beside the game', () => {
    root.setPointerCapture = refuse
    land('fire', 'mouse').point('pointerup', document.body)
    expect(intents.holds('fire')).toBe(false)
  })

  it('stops what a finger does when the browser takes it away', () => {
    const [walk, fire] = [land(layout.rest).drag(0, -layout.radius), land('fire')]
    walk.lose()
    fire.lose()
    expect([walks(), drawn, edges()]).toEqual([still, undefined, ['fire down', 'fire taken away']])
  })

  it('does not fire again with a finger that was taken away, until a fresh press', () => {
    const fire = land('fire')
    fire.lose()
    edges()
    fire.drag(2, 0)
    expect(edges()).toEqual([])
    fire.lift()
    land('fire')
    expect(edges()).toEqual(['fire down'])
  })

  it('keeps a finger whose button has left the page', () => {
    const fire = land('fire')
    button('fire').remove()
    land(layout.rest).lift()
    fire.drag(-30, 0)
    expect(turned()).toEqual(worth(-30, 0))
    fire.lift()
    expect(edges()).toEqual(['fire down', 'fire up'])
  })
})

describe('the mouse', () => {
  it('presses buttons like a finger, and is not taken for one that needs them big', () => {
    land('interact', 'mouse').lift()
    click('interact')
    land('fire', 'mouse').drag(-20, 0).lift()
    expect([done, edges(), turned()]).toEqual([['interact'], ['fire down', 'fire up'], worth(-20, 0)])
    expect(noticed).toBe(0)
  })

  it('has its own way beside the buttons, and with its other keys, see mouse.ts', () => {
    land(free(), 'mouse').drag(30, 0).lift()
    new Finger('fire', 'mouse').point('pointerdown', undefined, { button: 2 })
    // Its key went down somewhere else.
    new Finger('jump', 'mouse').drag(3, 0)
    expect([turned(), edges(), touch.fingers.size, noticed]).toEqual([worth(0, 0), [], 0, 0])
  })

  it('is not taken for a lost finger, although no list of touches has it', () => {
    land('fire', 'mouse')
    land(free()).drag(5, 0).lift()
    expect(edges()).toEqual(['fire down'])
  })
})

describe('a pen', () => {
  it('does all that a finger does', () => {
    const walk = land(layout.rest, 'pen').drag(0, -layout.radius)
    land(free(), 'pen').drag(30, 0)
    expect([walks(), turned(), noticed]).toEqual([ahead, worth(30, 0), 2])
    walk.lift()
    land('interact', 'pen').lift()
    expect([walks(), done]).toEqual([still, ['interact']])
  })

  it.each([true, false])('is not taken for a lost finger, whether or not the list of touches has it: %s', listed => {
    const pen = new Finger('fire', 'pen')
    pen.listed = listed
    pen.tell('down')
    land(free()).drag(5, 0).lift()
    expect(edges()).toEqual(['fire down'])
  })
})

describe('the browser', () => {
  /** Whether it may do what it usually does with a touch, and with a long one. */
  function may(finger: Finger) {
    if (browser !== 'only touch events') finger.point('pointerdown')
    const start = send('touchstart', [finger])
    const long = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
    finger.on.dispatchEvent(long)
    return [!start.defaultPrevented, !long.defaultPrevented]
  }

  it.each([browsers[0], browsers[2]])('may not scroll, zoom or open its menu in the game, with %s', kind => {
    browser = kind
    open()
    expect(may(new Finger(free()))).toEqual([false, false])
    expect(may(new Finger('jump'))).toEqual([false, false])
    plays = false
    const behind = new Finger(layout.rest)
    expect(may(behind)).toEqual([true, true])
    expect(owners.get(behind.id)).toBe(view)
  })

  it.each([browsers[0], browsers[2]])('may zoom out again once the page is zoomed, and nothing else, with %s', kind => {
    browser = kind
    open()
    zoomed = true
    expect(may(new Finger(free()))).toEqual([true, false])
    expect(may(new Finger('jump'))).toEqual([true, false])
    zoomed = false
    expect(may(new Finger(layout.rest))).toEqual([false, false])
  })

  it.each(['input', 'select', 'textarea', 'a', 'form'])('has its own way with <%s>', name => {
    const { x, y } = free()
    const own = put(document.createElement(name), { x: x - 60, y: y - 20, w: 120, h: 40 })
    // The page can say of anything else that it is the browser's, with all that is in it.
    if (name === 'form') {
      own.dataset.browser = ''
      own.append(document.createElement('b'))
    }
    const finger = new Finger(free())
    expect(may(finger)).toEqual([true, true])
    expect(owners.get(finger.id)).toBe(finger.on)
    finger.drag(30, 0)
    const walk = land(layout.rest).drag(0, -layout.radius)
    expect([turned(), walks(), touch.fingers.size]).toEqual([worth(0, 0), ahead, 2])
    finger.lift()
    walk.lift()
    expect(touch.fingers.size).toBe(0)
  })

  it('is not told to stop when it is too late for that, because it would complain', () => {
    const finger = new Finger(free())
    const stop = vi.spyOn(TouchEvent.prototype, 'preventDefault')
    send('touchstart', [finger], finger.on, { cancelable: false })
    expect(stop).not.toHaveBeenCalled()
    stop.mockRestore()
  })

  it('may tell about fingers beside the game, which mean nothing here', () => {
    const beside = document.createElement('dialog')
    document.body.append(beside)
    const walk = land(layout.rest).drag(0, -layout.radius)
    const other = new Finger(free(), 'touch', beside)
    other.tell('down')
    walk.drag(0, -5)
    other.drag(30, 0).lift()
    expect([walks(), turned(), touch.fingers.size]).toEqual([ahead, worth(0, 0), 1])
  })
})

describe('a page that the phone pushes away', () => {
  it('does not turn the view when it moves under a finger and another one comes', () => {
    const eye = land(free())
    pushed = { x: 0, y: -120 }
    // The finger is still where it was on the glass.
    eye.at = { x: eye.at.x, y: eye.at.y + 120 }
    land('jump').lift()
    eye.drag(10, 0)
    expect(turned()).toEqual(worth(10, 0))
  })

  it('is measured again after the phone was turned, although a finger still lies there', () => {
    land(layout.rest)
    pushed = { x: 0, y: -120 }
    letGo()
    touch.drop()
    land(layout.rest)
    expect(drawn?.zero).toEqual(layout.rest)
  })
})

describe('an old phone, which has only touch events', () => {
  beforeEach(() => {
    browser = 'only touch events'
    open()
  })

  it('hears two fingers that come at the very same moment', () => {
    const [walk, fire] = [new Finger(layout.rest), new Finger('fire')]
    // The browser tells about both to each of the things that they came down on.
    for (const { on } of [walk, fire]) send('touchstart', [walk, fire], on)
    walk.drag(0, -layout.radius)
    fire.drag(-30, 0)
    expect([walks(), edges(), turned()]).toEqual([ahead, ['fire down'], worth(-30, 0)])
  })

  it('is not confused by a finger that was never announced', () => {
    land(layout.rest).drag(0, -layout.radius)
    new Finger(free()).drag(30, 0).lift()
    expect(walks()).toEqual(ahead)
  })

  it('stops walking when the list of touches does not have the thumb any more', () => {
    const eye = land(free())
    land(layout.rest).drag(0, -layout.radius).vanish()
    eye.drag(5, 0)
    expect(walks()).toEqual(still)
  })

  it('does not press the button on which a finger was lost', () => {
    const eye = land(free())
    land('interact').vanish()
    eye.drag(5, 0)
    expect(done).toEqual([])
    land('interact').lift()
    expect(done).toEqual(['interact'])
  })

  it('stops walking when the next finger gets the number of a lost thumb', () => {
    land(layout.rest).drag(0, -layout.radius).vanish()
    land('jump')
    expect(walks()).toEqual(still)
  })

  it('stops firing when the button has left the page and then the finger the glass', () => {
    const eye = land(free())
    const fire = land('fire')
    button('fire').remove()
    fire.lift()
    eye.drag(5, 0)
    expect(intents.holds('fire')).toBe(false)
  })
})
