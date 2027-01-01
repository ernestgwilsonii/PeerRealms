/**
 * A phone goes dark when nobody touches it, also when somebody plays on it with a gamepad, or lets a car keep its speed.
 * This keeps the screen on for them. Browsers do it only for pages with https. An iPhone says yes in the five seconds
 * after a tap, and once it has done so for as long as the page is open, but a button of a gamepad is no tap for it. So the
 * first tap asks, whoever makes it.
 */

/** What the browser gives for it. When the page is hidden it takes that back by itself. */
interface Lock {
  readonly released: boolean
  release(): Promise<void>
}

/** After a no we ask again, this many milliseconds later. A tap counts for longer than that, so the next one helps. */
const AGAIN = 2000
/** So long after a tap the browser surely knows of it, whichever of its events that takes. */
const SOON = 100

export class Awake {
  private lock?: Lock
  /** The browser has said yes before. */
  private may = false
  /** It has not answered yet. */
  private asks = false
  private asked = Number.NEGATIVE_INFINITY
  private wanted = false
  /** Nobody has touched the page yet, and the browser has said no. Those that want a tap first say yes after one. */
  private untouched = true
  private refused = false

  constructor() {
    const first = () => {
      if (!this.may) this.ask()
    }
    const tapped = () => {
      this.untouched = false
      if (!this.may) setTimeout(first, SOON)
    }
    addEventListener('pointerup', tapped, true)
  }

  /** Call it for each picture, with whether the screen has to stay on. `now` in milliseconds. */
  keep(wanted: boolean, now = performance.now()) {
    this.wanted = wanted
    if (!wanted) return this.release()
    if ((this.lock && !this.lock.released) || document.hidden || now - this.asked < AGAIN) return
    this.asked = now
    this.ask()
  }

  /** The screen goes dark unless somebody touches it once. */
  get needsTap() {
    return this.wanted && this.refused && this.untouched
  }

  private ask() {
    const { wakeLock } = navigator as { wakeLock?: { request(what: 'screen'): Promise<Lock> } }
    if (!wakeLock || this.asks) return
    this.asks = true
    const answered = (lock?: Lock) => {
      this.asks = false
      this.lock = lock
      this.may ||= !!lock
      // Nobody needs it yet, or nobody does any more.
      if (!this.wanted) this.release()
    }
    const no = () => {
      this.refused = true
      answered()
    }
    wakeLock.request('screen').then(answered, no)
  }

  private release() {
    this.lock?.release().catch(() => {})
    this.lock = undefined
    this.asked = Number.NEGATIVE_INFINITY
  }
}
