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
/** Whoever rests a thumb on a pedal drives with it, and does not look anywhere until it is dragged. */
const drives = ({ control }: Finger<Pressed>) => !!control && actions[control.id].group === 'Driving'
/** After this way a finger that has pressed Jump or a pedal looks around as well, in points. */
const DRAGS = 8
/** Letting go this far beside a button still counts. Farther away, you have changed your mind. */
const SLACK = 14
/** How long a click after a touch is taken for the same press, in milliseconds. */
const ECHO = 700
/** Some people tap everything twice. This soon after a tap, another one there still means the same button. */
const TWICE = 400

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
  /** The page is zoomed in, and has to be zoomed out again. */
  zoomed(): boolean
  layout(): Layout
  /** Where your own figure is. Nowhere, when you see through its eyes. */
  figure(): Rect | undefined
  stage(): Stage
  settings(): Settings
  /** Where the stick is, or that nobody holds it. For drawing. */
  onStick(at?: { zero: Point; knob: Point }): void
  /** A finger is on the glass. */
  onTouch(): void
}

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
  private taps: { id: ActionId; rect: Rect; at: number }[] = []
  /** Where the game begins in the window. A phone can have pushed the page away, and then that is not 0, 0. */
  private origin: Point = { x: 0, y: 0 }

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
    if (listed !== 'no') surface.onTouch()
    if (!surface.plays()) {
      // It means nothing now, and it will not begin to while it is down. Nor will its click.
      fingers.begin(id, at, 'none', -1, undefined, listed)
      return false
    }
    const el = this.buttonAt(target)
    if (!el && this.browsers(target)) {
      fingers.begin(id, at, 'browser', intents.round, undefined, listed)
      return false
    }
    if (el && this.again(el, at)) {
      fingers.begin(id, at, 'none', -1, undefined, listed)
      return false
    }
    if (el) this.pressed(fingers.begin(id, at, 'control', intents.round, this.what(el), listed))
    else {
      const finger = fingers.begin(id, at, this.roleAt(at), intents.round, undefined, listed)
      if (finger.role === 'stick') this.stick(finger)
    }
    return true
  }

  /** The second half of a double tap, but by now something else is there, such as Fire where Drop was. */
  private again({ dataset }: HTMLElement, at: Point) {
    const now = performance.now()
    this.taps = this.taps.filter(tap => now - tap.at < TWICE)
    return this.taps.some(({ id, rect }) => id !== dataset.do && inside(at, rect))
  }

  /** What a finger that comes down beside all buttons is for. */
  private roleAt(at: Point): Role {
    const { fingers, intents, surface } = this
    const fixed = surface.settings().stick === 'fixed'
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
    if (finger.looks) look.drag(x, y, width, height, time)
    if (!control) return
    const now = this.instant(control)
    control.el.classList.toggle('down', now || inside(to, control.rect, SLACK))
    if (!now || finger.looks || aimsAlong.has(control.id)) return
    if (fingers.looking(intents.round)) {
      // Another finger has the view. When that goes, only what this one does from then on counts.
      finger.from = to
      return
    }
    // Jump and drag: the same thumb goes on to look around. Only the beginning of its way does not count.
    const [dx, dy] = [to.x - finger.from.x, to.y - finger.from.y]
    const far = Math.hypot(dx, dy)
    if (far <= DRAGS) return
    finger.looks = true
    const rest = 1 - DRAGS / far
    look.drag(dx * rest, dy * rest, width, height, time)
  }

  /** Where the stick is, as far as the simulation is concerned and as far as you see it. */
  private pushOf({ from, at }: Finger<Pressed>) {
    const { surface, intents } = this
    const { radius, rest, oneThumb } = surface.layout()
    const fixed = surface.settings().stick === 'fixed'
    const zero = fixed ? rest : from
    const sides = fixed
      ? { left: radius, top: radius, right: radius, bottom: radius }
      : reachFrom(from, surface.stage(), radius)
    // A steering wheel only turns to the sides, unless the same thumb has to drive as well.
    const steers = intents.context === 'driver' && !oneThumb
    const [dx, dy] = [at.x - zero.x, steers ? 0 : at.y - zero.y]
    const far = rim(dx, dy, sides)
    const p = push(dx / far, dy / far)
    const k = p.r / (Math.hypot(dx, dy) || 1)
    return { ...p, r: p.x || p.y ? p.r : 0, zero, knob: { x: dx * k * radius, y: dy * k * radius } }
  }

  private stick(finger: Finger<Pressed>) {
    const { intents, surface } = this
    const { x, y, r, zero, knob } = this.pushOf(finger)
    intents.move.set('touch', x, -y)
    intents.rim = this.sprint.update(r, surface.settings().edgeSprint)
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
    if (!control) return
    const { el, said, rect } = control
    this.echoes.set(el, performance.now())
    this.taps.push({ id: control.id, rect, at: performance.now() })
    el.classList.remove('down')
    const source = `finger ${id}`
    if (this.instant(control)) return intents.lift(control.id, source, cancelled)
    const { hidden, disabled, dataset } = el as HTMLButtonElement
    const same = dataset.do === control.id && (dataset.said ?? '') === said && el.isConnected && !hidden && !disabled
    if (!cancelled && finger.round === intents.round && same && inside(finger.at, rect, SLACK))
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
