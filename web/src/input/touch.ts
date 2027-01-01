/**
 * Fingers. One walks with a stick, one looks around, and the others press buttons, all at the same time.
 *
 * Everything is caught by one element that is always there, so a button that disappears takes no finger with it. The
 * browser gets no say in what a finger does on it: no scrolling, no zooming, no magnifier, and no click, which would
 * press a button a second time. A click would not even come while another finger is down.
 */
import { type ActionId, actions } from './actions.ts'
import { EdgeSprint, type Point, push, rim } from './axes.ts'
import { moving } from './context.ts'
import { type Finger, type FingerId, Fingers, type Listed, type Role } from './fingers.ts'
import type { Spot } from './guide.ts'
import type { Intents } from './intents.ts'
import { hasRoom, inside, type Layout, type Rect, reachFrom, type Stage, walksAt } from './layout.ts'
import type { Look } from './look.ts'
import type { Settings } from './settings.ts'

/** A button on the screen, as it was when the finger came down. */
export interface Pressed {
  el: HTMLElement
  id: ActionId
  rect: Rect
  /** What it said. When it says something else by the time you let go, you did not mean that. */
  said: string
}

/** What somebody can hold and aim with at once, with the same thumb. */
const aimsAlong = new Set<ActionId>(['fire'])
/**
 * One hand gets about by holding these, and has no other thumb for the view. So one that strays on them, or trembles, must
 * not begin to look around: then an arrow would not turn any more, and the view would stay behind the car.
 */
const carries = (id: ActionId) => actions[id].group === 'Driving' || arrows.has(id)
const arrows = new Set<ActionId>(['forward', 'back', 'turnLeft', 'turnRight', 'lookUp', 'lookDown'])
/** From the left arrow straight onto the right one, as on the cross of a gamepad. The lower one has no part in that. */
const across: Partial<Record<ActionId, ActionId>> = {
  steerLeft: 'steerRight',
  steerRight: 'steerLeft',
  turnLeft: 'turnRight',
  turnRight: 'turnLeft',
}
/** Whoever rests a thumb on a pedal drives with it, and does not look anywhere until it is dragged. */
const drives = ({ control }: Finger<Pressed>) => !!control && actions[control.id].group === 'Driving'
/** After this way a finger that has pressed Jump or a pedal looks around as well, in points. */
const DRAGS = 8
/** Letting go this far beside a button still counts. Farther away, you have changed your mind. */
const SLACK = 14
/** The same for a hand that holds the phone as well, and slides a good way while it presses. */
const SLIDES = 56
/** With one hand, a touch in the gap between two buttons means the nearer one, up to so far from it. */
const BESIDE = 8
/** Up to so far beside a button nobody means the realm behind it. */
const NEAR = 14
/** How long a click after a touch is taken for the same press, in milliseconds. */
const ECHO = 700
/** Some people tap everything twice. This soon after a tap, another one there still means the same button. */
const TWICE = 400
/** A single hand gets a little longer, and there the same button may say something else by now: Stop instead of Go. */
const UNDONE = 500
/** Whoever taps to get about looks around by dragging. From this way on the view turns along, in points. */
const TREMBLES = 12
/**
 * A thumb that trembles gets farther than that. It is a tap all the same when it never was farther away than the first of
 * these, ends no farther away than the second one, and is over after so many milliseconds. A slower one has to stay nearer.
 */
const [STRAYS, ENDS, QUICK] = [40, 28, 600]

/** When this happened to the finger itself, which is a little before we hear of it. Some old browsers count otherwise. */
function timeOf({ timeStamp }: Event) {
  const now = performance.now()
  return Math.abs(now - timeStamp) < 100 ? Math.min(now, timeStamp) : now
}

/** Our name for a finger that has no pointer events. */
const byTouch = ({ identifier }: Touch) => `touch ${identifier}`

export interface Surface {
  /** Fingers do something: nothing lies over the game. */
  plays(): boolean
  /** Something that lay there has just gone, so the second half of a double tap must not press what is there now. */
  tooEarly(): boolean
  /** The page is zoomed in, and has to be zoomed out again. */
  zoomed(): boolean
  layout(): Layout
  /** Where your own figure is. Nowhere, when you see through its eyes. */
  figure(): Rect | undefined
  stage(): Stage
  settings(): Settings
  /** Where the stick is, or that nobody holds it. For drawing. */
  onStick(at?: { zero: Point; knob: Point }): void
  /** A finger is on the glass. True when that brings back the buttons, and must not do anything else. */
  onTouch(): boolean
  /** What there is at this point of the picture. */
  spot(at: Point): Spot | undefined
  /** Somebody has tapped there who gets about like that. */
  onTap(spot: Spot, at: Point): void
  /** The sights are up. A small drag corrects the aim then, however quick it is. */
  aims(): boolean
}

/** How far a finger is from where it came down, in points. */
const wayOf = ({ from, at }: Finger<unknown>) => Math.hypot(at.x - from.x, at.y - from.y)

/** How far a point is from a button, in points. */
const distance = ({ x, y }: Point, r: Rect) =>
  Math.hypot(Math.max(r.x - x, 0, x - r.x - r.w), Math.max(r.y - y, 0, y - r.y - r.h))

export class TouchInput {
  readonly fingers = new Fingers<Pressed>()
  private sprint = new EdgeSprint()
  private root: HTMLElement
  private intents: Intents
  private look: Look
  private surface: Surface
  /** When a finger or the mouse has last pressed each button, or let go of it. */
  private echoes = new WeakMap<HTMLElement, number>()
  /** When the last finger went that had come down while nothing was to be pressed. */
  private ignored = Number.NEGATIVE_INFINITY
  /** The buttons that were let go of a moment ago, and when. */
  private taps: (Omit<Pressed, 'el'> & { at: number })[] = []
  /** Where the game begins in the window. A phone can have pushed the page away, and then that is not 0, 0. */
  private origin: Point = { x: 0, y: 0 }
  /** What was under each finger that may still become a tap, and when it came down. */
  private spots = new Map<FingerId, { spot: Spot; since: number }>()

  constructor(root: HTMLElement, intents: Intents, look: Look, surface: Surface) {
    this.root = root
    this.intents = intents
    this.look = look
    this.surface = surface
    if ('PointerEvent' in globalThis) this.byPointers()
    else this.byTouches()
    root.addEventListener('click', e => this.click(e))
    // A long press would open the browser's own menu.
    root.addEventListener('contextmenu', e => {
      if (surface.plays() && !this.browsers(e.target)) e.preventDefault()
    })
  }

  /** Whether somebody holds the view at this moment, even without moving it. */
  get looking() {
    const finger = this.fingers.looking(this.intents.round)
    return !!finger && !drives(finger)
  }

  /** Measured when the first finger comes down, and not again while any of them does something. */
  private locate() {
    if ([...this.fingers].some(({ role }) => role !== 'none')) return
    const { left: x, top: y } = this.root.getBoundingClientRect()
    this.origin = { x, y }
  }

  private place({ clientX, clientY }: { clientX: number; clientY: number }): Point {
    return { x: clientX - this.origin.x, y: clientY - this.origin.y }
  }

  private byPointers() {
    const { root, fingers } = this
    const at = (e: PointerEvent) => this.place(e)
    root.addEventListener('pointerdown', e => {
      this.locate()
      const listed = ({ mouse: 'no', touch: 'yes' } as const)[e.pointerType] ?? 'perhaps'
      // The mouse looks around in its own way, see mouse.ts. On a button it is as good as a finger.
      if (listed === 'no' && (e.button !== 0 || !this.buttonAt(e.target))) return
      if (this.down(e.pointerId, at(e), e.target, listed)) this.capture(e.pointerId)
    })
    root.addEventListener('pointermove', e => {
      const finger = fingers.get(e.pointerId)
      if (finger) this.moved(finger, at(e), timeOf(e))
      // iPhones can leave out the beginning of a touch when another finger is lifted at that very moment.
      else if (e.pointerType === 'touch' && e.buttons && !this.followed() && this.down(e.pointerId, at(e), e.target))
        this.capture(e.pointerId)
    })
    // Also beside the game, where they come when the browser has not given us the finger.
    addEventListener('pointerup', e => this.up(e.pointerId, false, at(e), timeOf(e)))
    addEventListener('pointercancel', e => this.up(e.pointerId, true))
    root.addEventListener('lostpointercapture', e => {
      const finger = fingers.get(e.pointerId)
      // Lost by us, and not by a button from which we have taken it. After its usual end the finger is not there.
      if (e.target !== root || !finger) return
      this.up(finger.id, true)
      // It still lies on the glass, and must not be taken for a new one when it moves.
      fingers.begin(finger.id, finger.at, 'none', -1, undefined, finger.listed)
    })
    // Only a touch event can keep the magnifier away, and only it knows for sure which fingers are there.
    root.addEventListener('touchstart', e => this.begins(e), { passive: false })
    const compare = (e: TouchEvent) => this.compare(e.touches)
    root.addEventListener('touchend', e => {
      // Those that we follow by their touches have no other event that ends them.
      for (const t of e.changedTouches) this.up(byTouch(t), false, this.place(t), timeOf(e))
      compare(e)
    })
    root.addEventListener('touchcancel', compare, { passive: true })
    const follow = (e: TouchEvent) => {
      this.follow(e.touches, timeOf(e))
      if (e.touches.length !== fingers.count) this.compare(e.touches)
    }
    root.addEventListener('touchmove', follow, { passive: true })
  }

  /** For browsers from before there were pointer events. */
  private byTouches() {
    const { root, fingers } = this
    const at = (t: Touch) => this.place(t)
    /** A finger that is not in the list has gone without a word. So has one whose number a new one has now. */
    const missing = (e: TouchEvent, began: readonly Touch[] = []) => {
      const there = new Set<FingerId>(Array.from(e.touches, t => t.identifier))
      for (const { identifier } of began) there.delete(identifier)
      for (const { id } of fingers) if (!there.has(id)) this.up(id, true)
    }
    const begin = (e: TouchEvent) => {
      this.keep(e)
      // Two that come at the same moment on two buttons are told to both of these.
      const began = Array.from(e.changedTouches).filter(t => t.target === e.target)
      missing(e, began)
      this.locate()
      for (const t of began) this.down(t.identifier, at(t), t.target)
    }
    root.addEventListener('touchstart', begin, { passive: false })
    root.addEventListener('touchmove', e => {
      missing(e)
      for (const t of e.changedTouches) {
        const finger = fingers.get(t.identifier)
        if (finger) this.moved(finger, at(t), timeOf(e))
      }
    })
    for (const type of ['touchend', 'touchcancel'] as const)
      root.addEventListener(type, e => {
        for (const t of e.changedTouches) this.up(t.identifier, type === 'touchcancel', at(t), timeOf(e))
        missing(e)
      })
  }

  /** Keeps a touch from the browser, except on what is its own, and while two fingers have to zoom out again. */
  private keep(e: TouchEvent) {
    const { surface } = this
    if (surface.plays() && !surface.zoomed() && e.cancelable && !this.browsers(e.target)) e.preventDefault()
  }

  private capture(id: number) {
    try {
      this.root.setPointerCapture(id)
    } catch {
      // The finger has gone already, or the browser cannot do it. Then it still belongs to what it came down on.
    }
  }

  private buttonAt(target: EventTarget | null) {
    const el = (target as Element | null)?.closest?.<HTMLElement>('[data-do]')
    return el && !(el as HTMLButtonElement).disabled ? el : undefined
  }

  /** What the browser has to deal with itself, like a text field, which gets its keyboard only from a real tap. */
  private browsers(target: EventTarget | null) {
    return !!(target as Element | null)?.closest?.('input, select, textarea, a, [data-browser]')
  }

  /** True when the finger is ours from now on. */
  private down(id: FingerId, at: Point, target: EventTarget | null, listed: Listed = 'yes') {
    const { fingers, intents, surface } = this
    // Where they are now. A moment later they may be somewhere else.
    const near = this.near(at)
    const el = this.buttonAt(target) ?? (near && near.far <= BESIDE ? near.el : undefined)
    const control = el && this.what(el)
    const shows = listed !== 'no' && surface.onTouch()
    const early = surface.tooEarly()
    if (!surface.plays() || (shows && !el) || (early && el)) {
      // It means nothing now, and it will not begin to while it is down. Nor will its click.
      fingers.begin(id, at, 'none', -1, undefined, listed)
      return false
    }
    if (!el && this.browsers(target)) {
      fingers.begin(id, at, 'browser', intents.round, undefined, listed)
      return false
    }
    if (this.again(at, control)) {
      fingers.begin(id, at, 'none', -1, undefined, listed)
      return false
    }
    if (control) this.pressed(fingers.begin(id, at, 'control', intents.round, control, listed))
    else {
      const finger = fingers.begin(id, at, this.roleAt(at), intents.round, undefined, listed)
      if (finger.role === 'stick') this.stick(finger)
      else if (finger.role === 'look' && this.alone === 'tap' && moving(intents.context)) {
        finger.looks = false
        const spot = near || early ? undefined : surface.spot(at)
        if (spot) this.spots.set(id, { spot, since: performance.now() })
      }
    }
    return true
  }

  /** How a single hand gets about on this screen, if that is all there is. */
  private get alone() {
    return this.surface.layout().alone
  }

  /** The nearest button, for a hand that does not always hit it. Two hands have more room, and hit better. */
  private near(at: Point) {
    if (!this.surface.plays() || !this.alone) return
    let nearest: { el: HTMLElement; far: number } | undefined
    for (const el of this.root.querySelectorAll<HTMLElement>('[data-do]')) {
      if (el.hidden || (el as HTMLButtonElement).disabled) continue
      const { rect } = this.what(el)
      const far = distance(at, rect)
      if (rect.w && far <= (nearest?.far ?? NEAR)) nearest = { el, far }
    }
    return nearest
  }

  /**
   * The second half of a double tap, but by now something else is there, such as Fire where Drop was. A single hand may
   * hit the gap beside the button with it, and must not switch off what the first half has just switched on.
   */
  private again(at: Point, now?: Pressed) {
    const { alone } = this
    const time = performance.now()
    this.taps = this.taps.filter(tap => time - tap.at < UNDONE)
    return this.taps.some(tap => {
      const soon = time - tap.at < TWICE
      if (!now) return !!alone && soon && inside(at, tap.rect, NEAR)
      if (now.id !== tap.id) return soon && inside(at, tap.rect)
      return !!alone && now.said !== tap.said
    })
  }

  /** What a finger that comes down beside all buttons is for. */
  private roleAt(at: Point): Role {
    const { fingers, intents, surface } = this
    const fixed = !this.alone && surface.settings().stick === 'fixed'
    if (moving(intents.context) && walksAt(at, surface.layout(), fixed, surface.figure()))
      return fingers.with('stick', intents.round) || !(fixed || hasRoom(at, surface.stage())) ? 'none' : 'stick'
    const other = fingers.looking(intents.round)
    // Whoever comes to look around has the view before a thumb that rests on a pedal.
    if (other && drives(other)) other.looks = false
    else if (other) return 'none'
    return 'look'
  }

  private what(el: HTMLElement): Pressed {
    const { left, top, width: w, height: h } = el.getBoundingClientRect()
    const { x, y } = this.place({ clientX: left, clientY: top })
    return { el, id: el.dataset.do as ActionId, rect: { x, y, w, h }, said: el.dataset.said ?? '' }
  }

  private pressed(finger: Finger<Pressed>) {
    const { intents, fingers } = this
    const { el, id } = finger.control!
    this.echoes.set(el, performance.now())
    el.classList.add('down')
    // These act at once. The others wait until you let go, so that you can still think better of it.
    if (!this.instant(finger.control!)) return
    const acts = intents.press(id, 'touch', `finger ${finger.id}`)
    if (acts && aimsAlong.has(id) && !fingers.looking(intents.round)) finger.looks = true
  }

  private instant({ id, el }: Pressed) {
    return actions[id].kind === 'hold' || el.dataset.now !== undefined
  }

  private moved(finger: Finger<Pressed>, to: Point, time: number) {
    const { intents, look, fingers, surface } = this
    const { x, y } = fingers.move(finger, to)
    const { role, control } = finger
    if (finger.round !== intents.round) {
      // Everything was let go of since it came down. A stick counts again once it has been in its middle.
      const other = fingers.with('stick', intents.round)
      if (role !== 'stick' || other || !surface.plays() || this.pushOf(finger).r > 0) return
      finger.round = intents.round
    }
    if (role === 'stick') return this.stick(finger)
    const { width, height } = surface.stage()
    if (wayOf(finger) > STRAYS) this.spots.delete(finger.id)
    if (finger.looks) look.drag(x, y, width, height, time)
    else if (role === 'look') this.drags(finger, TREMBLES, time)
    if (!control) return
    const now = this.instant(control)
    control.el.classList.toggle('down', now || inside(to, control.rect, this.slack))
    if (!now || finger.looks || aimsAlong.has(control.id)) return
    if (this.alone && carries(control.id)) return this.slides(finger, to)
    if (fingers.looking(intents.round)) {
      // Another finger has the view. When that goes, only what this one does from then on counts.
      finger.from = to
      return
    }
    // Jump and drag: the same thumb goes on to look around.
    this.drags(finger, DRAGS, time)
  }

  private slides(finger: Finger<Pressed>, to: Point) {
    const { el, id } = finger.control!
    const other = across[id] && this.root.querySelector<HTMLElement>(`[data-do="${across[id]}"]`)
    if (!other || other.hidden) return
    const next = this.what(other)
    if (!inside(to, next.rect)) return
    el.classList.remove('down')
    this.intents.lift(id, `finger ${finger.id}`, true)
    finger.control = next
    this.pressed(finger)
  }

  /** From this way on it looks around. Only the beginning of its way does not count. */
  private drags(finger: Finger<Pressed>, least: number, time: number) {
    const { from, at } = finger
    const [dx, dy] = [at.x - from.x, at.y - from.y]
    const far = wayOf(finger)
    if (far <= least) return
    finger.looks = true
    const rest = 1 - least / far
    const { width, height } = this.surface.stage()
    this.look.drag(dx * rest, dy * rest, width, height, time)
  }

  private get slack() {
    return this.alone ? SLIDES : SLACK
  }

  /** Where the stick is, as far as the simulation is concerned and as far as you see it. */
  private pushOf(finger: Finger<Pressed>) {
    const { surface, intents } = this
    const { radius, rest, alone } = surface.layout()
    const fixed = !alone && surface.settings().stick === 'fixed'
    if (alone) this.follows(finger, radius)
    const { from, at } = finger
    const zero = fixed ? rest : from
    const sides = fixed
      ? { left: radius, top: radius, right: radius, bottom: radius }
      : reachFrom(from, surface.stage(), radius)
    // A steering wheel only turns to the sides, unless the same thumb has to drive as well.
    const steers = intents.context === 'driver' && !alone
    const [dx, dy] = [at.x - zero.x, steers ? 0 : at.y - zero.y]
    const far = rim(dx, dy, sides)
    const p = push(dx / far, dy / far)
    const k = p.r / (Math.hypot(dx, dy) || 1)
    return { ...p, r: p.x || p.y ? p.r : 0, zero, knob: { x: dx * k * radius, y: dy * k * radius } }
  }

  /** The stick comes along with a thumb that goes on beyond its rim. So every way back begins at once. */
  private follows(finger: Finger<Pressed>, radius: number) {
    const { from, at } = finger
    const stage = this.surface.stage()
    const [dx, dy] = [at.x - from.x, at.y - from.y]
    const beyond = 1 - rim(dx, dy, reachFrom(from, stage, radius)) / (Math.hypot(dx, dy) || 1)
    const next = { x: from.x + dx * beyond, y: from.y + dy * beyond }
    if (beyond > 0 && hasRoom(next, stage)) finger.from = next
  }

  private stick(finger: Finger<Pressed>) {
    const { intents, surface } = this
    const { x, y, r, zero, knob } = this.pushOf(finger)
    intents.move.set('touch', x, -y)
    // A single hand has no button for sprinting instead.
    intents.rim = this.sprint.update(r, surface.settings().edgeSprint || !!this.alone)
    surface.onStick({ zero, knob })
  }

  private up(id: FingerId, cancelled: boolean, at?: Point, time = performance.now()) {
    const { fingers, intents } = this
    const finger = fingers.get(id)
    if (!finger) return
    if (at) this.moved(finger, at, time)
    fingers.end(id)
    const { role, control } = finger
    if (role === 'stick' && finger.round === intents.round) this.letGo()
    if (finger.round < 0) this.ignored = performance.now()
    const tap = this.spots.get(id)
    this.spots.delete(id)
    if (tap && !cancelled && finger.round === intents.round) {
      const quick = performance.now() - tap.since < QUICK
      const slips = quick && wayOf(finger) <= ENDS && !this.surface.aims()
      if (!finger.looks || slips) this.surface.onTap(tap.spot, finger.from)
    }
    if (!control) return
    const { el, said, rect } = control
    this.echoes.set(el, performance.now())
    this.taps.push({ id: control.id, rect, said, at: performance.now() })
    el.classList.remove('down')
    const source = `finger ${id}`
    if (this.instant(control)) return intents.lift(control.id, source, cancelled)
    const { hidden, disabled, dataset } = el as HTMLButtonElement
    const same = dataset.do === control.id && (dataset.said ?? '') === said && el.isConnected && !hidden && !disabled
    if (!cancelled && finger.round === intents.round && same && inside(finger.at, rect, this.slack))
      intents.press(control.id, 'touch', source)
  }

  private letGo() {
    this.intents.move.set('touch', 0, 0)
    this.intents.rim = this.sprint.on = false
    this.surface.onStick()
  }

  /** Everything was let go of. Fingers that are still down keep their place, and mean nothing until they come again. */
  forget() {
    for (const { control } of this.fingers) control?.el.classList.remove('down')
    this.letGo()
  }

  /** The screen was turned. Where the fingers are has nothing to do any more with where they came down. */
  drop() {
    for (const finger of this.fingers) finger.role = 'none'
  }

  /** From the keyboard, or from a screen reader or a switch, which know nothing but clicks. */
  private click(e: MouseEvent) {
    const el = this.buttonAt(e.target)
    if (!el || !this.surface.plays()) return
    // The browser's own click for what a finger or the mouse has done already.
    if (e.detail && performance.now() - Math.max(this.ignored, this.echoes.get(el) ?? -ECHO) < ECHO) return
    const id = el.dataset.do as ActionId
    // Nobody can hold a click. Sprint and Aim switch on and off by it, as they do under a finger.
    this.intents.press(id, actions[id].kind === 'hold' ? 'touch' : 'keys', 'click')
    this.intents.lift(id, 'click')
  }

  private begins(e: TouchEvent) {
    this.keep(e)
    this.compare(e.touches)
  }

  /** Makes our list of fingers match the one of the browser. */
  private compare(touches: TouchList) {
    const { fingers, root, intents } = this
    // A touch keeps the button on which it began, even when that has left the page.
    const ours = ({ target }: Touch) => root.contains(target as Node) || !(target as Node).isConnected
    const there = [...touches].filter(ours)
    const { gone, strange } = fingers.compare(there.map(t => this.place(t)))
    for (const finger of gone) this.up(finger.id, true)
    // One that we were never told about. We follow it by its touches until it goes.
    for (const i of strange) this.down(byTouch(there[i]), this.place(there[i]), there[i].target)
    // Whoever came down while a finger that was long gone still held the stick or the view can have it now.
    for (const finger of fingers) {
      if (gone.length && !finger.settled && finger.round === intents.round) this.inherit(finger)
      finger.settled = true
    }
  }

  private inherit(finger: Finger<Pressed>) {
    const { fingers, intents } = this
    const { role, control, from, round } = finger
    if (role === 'none') {
      finger.role = this.roleAt(from)
      finger.looks = finger.role === 'look'
      if (finger.role === 'stick') this.stick(finger)
    } else if (control && aimsAlong.has(control.id) && intents.holds(control.id) && !fingers.looking(round))
      finger.looks = true
  }

  private follow(touches: TouchList, time: number) {
    for (const t of touches) {
      const finger = this.fingers.get(byTouch(t))
      if (finger) this.moved(finger, this.place(t), time)
    }
  }

  /** Whether we follow any finger by its touches. Then these tell about every finger, and pointer events only again. */
  private followed() {
    return [...this.fingers].some(({ id }) => typeof id === 'string')
  }
}
