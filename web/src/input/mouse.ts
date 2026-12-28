/**
 * The mouse. A click gives it to the game, and from then on it turns the view. When the browser does not allow that,
 * you can still look around by dragging.
 */
import type { ActionId, MouseInput as Input } from './actions.ts'
import { type Point, WheelSteps } from './axes.ts'
import type { Bindings } from './bindings.ts'
import type { Intents } from './intents.ts'
import type { Stage } from './layout.ts'
import type { Look } from './look.ts'

/** Whether it turns the view, is free, or is not given to us by the browser. */
export type MouseState = 'locked' | 'free' | 'refused'

/** Mouse events that follow a finger come within this time, in milliseconds. */
const AFTER_TOUCH = 1000
/** Farther than a hand can move it between two reports. Some browsers tell of such leaps. */
const LEAP = 600
/** So many points away within this time, in milliseconds, and somebody means it. A table that shakes goes nowhere. */
const MEANT = [10, 250] as const

const inputs: Record<number, Input> = { 0: 'left', 2: 'right' }

export interface Desk {
  plays(): boolean
  stage(): Stage
  /** When a finger was on the glass for the last time. */
  touched(): number
  /** It is used. */
  onUse(): void
  onState(): void
  /** The player has taken it back from the game, with Esc for example. */
  onLost(): void
}

export class MouseControl {
  state: MouseState = 'free'
  private root: HTMLElement
  private intents: Intents
  private bindings: Bindings
  private look: Look
  private desk: Desk
  private wheel = new WheelSteps()
  private doing = new Map<number, ActionId>()
  /** The button went down over the game while the mouse was free: where it was last, and in which `Intents.round`. */
  private drags?: Point & { round: number }
  /** The first movement after we got it is a leap of the pointer. */
  private fresh = false
  /** The game has it or has asked for it, and still needs it when the browser gives it to us a moment later. */
  wanted = false
  /** Nobody has clicked for it, so when the browser says no there is nothing to tell. */
  private again = false
  /** We have given it back, and the browser has not taken it yet. */
  private givesBack = false
  /** What it has reported since the last picture, one by one. The next event tells only the sum. */
  private reports: readonly MouseEvent[] = []
  private stirred = { x: 0, y: 0, since: Number.NEGATIVE_INFINITY }

  constructor(root: HTMLElement, intents: Intents, bindings: Bindings, look: Look, desk: Desk) {
    this.root = root
    this.intents = intents
    this.bindings = bindings
    this.look = look
    this.desk = desk
    root.addEventListener('mousedown', e => this.press(e))
    addEventListener('mouseup', e => this.lift(e.button))
    addEventListener('pointermove', e => {
      // Browsers only tell this to pages that came over https, or from this computer.
      this.reports = e.getCoalescedEvents?.() ?? []
    })
    addEventListener('mousemove', e => this.move(e))
    root.addEventListener('wheel', e => this.roll(e), { passive: true })
    document.addEventListener('pointerlockchange', () => this.changed())
    document.addEventListener('pointerlockerror', () => this.refused())
  }

  /**
   * Asks the browser for the mouse. Most only listen when the player has just clicked or pressed a key. With `again`
   * the game had it until a moment ago, and it is no news when the browser wants another click first.
   */
  grab(again = false) {
    if (this.state === 'locked' && !this.givesBack) return
    this.wanted = true
    this.again = again
    // While it is still on its way back to the browser, it is too early to ask.
    if (this.state !== 'locked') this.ask()
  }

  private ask() {
    try {
      const asked = this.root.requestPointerLock() as Promise<void> | undefined
      asked?.catch(() => this.refused())
    } catch {
      this.refused()
    }
  }

  /** Gives it back, because the player needs it for something else. */
  release() {
    this.wanted = false
    this.drags = undefined
    if (this.state !== 'locked') return
    this.givesBack = true
    document.exitPointerLock()
  }

  private changed() {
    const { desk, intents } = this
    const was = this.state
    this.state = document.pointerLockElement === this.root ? 'locked' : 'free'
    if (this.state === was) return
    this.fresh = true
    this.drags = undefined
    if (was === 'locked') intents.quit('mouse')
    desk.onState()
    const { givesBack } = this
    this.givesBack = false
    if (was === 'locked' && !givesBack) {
      this.wanted = false
      desk.onLost()
    }
    if (givesBack && this.wanted) this.ask()
    if (this.state === 'locked' && !this.wanted) this.release()
  }

  private refused() {
    if (this.state === 'locked' || this.again) return
    this.state = 'refused'
    this.desk.onState()
  }

  /** Over the game, and not over a button or a list. */
  private ours(e: MouseEvent) {
    const { desk } = this
    const other = (e.target as Element | null)?.closest?.('button, a, form, [data-browser]')
    return desk.plays() && !other && performance.now() - desk.touched() > AFTER_TOUCH
  }

  private press(e: MouseEvent) {
    const { state, desk, intents, bindings } = this
    // Nobody may have told us that it came up.
    this.lift(e.button, true)
    // A button that keeps the focus would be pressed again by the space bar.
    if ((e.target as Element | null)?.closest?.('button, input[type=color]')) e.preventDefault()
    if (!this.ours(e)) return
    desk.onUse()
    if (state !== 'locked') {
      // This click only gives us the mouse. It must not fire or place something as well.
      if (e.button !== 0) return
      this.drags = { x: e.clientX, y: e.clientY, round: intents.round }
      return this.grab()
    }
    const input = inputs[e.button]
    const id = input && bindings.mouse(input, intents.context, intents.can)
    if (id && intents.press(id, 'mouse', `mouse ${e.button}`)) this.doing.set(e.button, id)
  }

  private lift(button: number, cancelled = false) {
    if (button === 0) this.drags = undefined
    const id = this.doing.get(button)
    this.doing.delete(button)
    if (id) this.intents.lift(id, `mouse ${button}`, cancelled)
  }

  private move(e: MouseEvent) {
    const { look, desk, drags } = this
    if (!desk.plays()) return
    if (this.state === 'locked') {
      const [dx, dy] = this.way(e)
      if (!(dx || dy)) return
      if (!this.fresh) look.mouse(dx, dy)
      this.fresh = false
      this.stir(dx, dy)
    } else if (drags && drags.round === this.intents.round && e.buttons & 1) {
      const { width, height } = desk.stage()
      look.drag(e.clientX - drags.x, e.clientY - drags.y, width, height, 'mouse')
      Object.assign(drags, { x: e.clientX, y: e.clientY })
    }
  }

  /**
   * How far the hand has gone, without leaps. When a slow computer draws few pictures, the sum of many reports can be as
   * large as a leap, so then they count one by one.
   */
  private way(e: MouseEvent) {
    const leaps = (r: MouseEvent) => Math.max(Math.abs(r.movementX), Math.abs(r.movementY)) > LEAP
    const good = leaps(e) ? this.reports.filter(r => !leaps(r)) : [e]
    return [good.reduce((sum, r) => sum + r.movementX, 0), good.reduce((sum, r) => sum + r.movementY, 0)]
  }

  private stir(dx: number, dy: number) {
    const [far, soon] = MEANT
    const now = performance.now()
    if (now - this.stirred.since > soon) this.stirred = { x: 0, y: 0, since: now }
    this.stirred.x += dx
    this.stirred.y += dy
    if (Math.hypot(this.stirred.x, this.stirred.y) >= far) this.desk.onUse()
  }

  private roll(e: WheelEvent) {
    const { intents, bindings } = this
    // Firefox counts in lines only for those who ask for this first.
    const { deltaMode } = e
    // With Ctrl, or two fingers on a trackpad, it zooms the page.
    if (e.ctrlKey || !this.ours(e)) return
    // Not every browser has this one, which goes by the clicks of the wheel and not by how far a page would scroll.
    const { wheelDelta } = e as { wheelDelta?: number }
    // With Shift, a Mac rolls to the side.
    const delta = e.deltaY || (e.shiftKey ? e.deltaX : 0)
    const step = this.wheel.add(delta, deltaMode, performance.now(), wheelDelta)
    if (!step) return
    const id = bindings.mouse(step < 0 ? 'wheel up' : 'wheel down', intents.context, intents.can)
    if (id) intents.press(id, 'mouse', 'wheel')
  }
}
