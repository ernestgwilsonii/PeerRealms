/** The trigger and the sights of whatever is in your hands. What a shot does is up to the thing, and to the host. */
import type { Edge } from './intents.ts'
import type { Way } from './stance.ts'

export interface Pull {
  /** Held in this step, or pressed and let go of since the last one. */
  down: boolean
  /** Fresh presses since the last step. A thing that fires once for each press counts these. */
  presses: number
  /** Let go of on purpose. A thing that is charged fires now, and only now. */
  released: boolean
  /** Taken away. What was charged before is lost, also when something is pressed or let go of in the same step. */
  cancelled: boolean
  aims: boolean
}

/** Nobody holds it any more, but it still fires. */
const HELD = 'by itself'

export class Trigger {
  private fingers = new Set<string>()
  private sights = new Set<string>()
  /** Switched on by a tap. */
  private aiming = false
  private presses = 0
  private released = false
  private cancelled = false

  /** `way` is for aiming. `lasts`: one press of Fire holds it, and the next one lets go of it. */
  edge({ id, down, source, cancelled }: Edge, way: Way, lasts = false) {
    if (id === 'fire') {
      if (lasts) {
        if (!down) return
        if (this.fingers.delete(HELD)) this.released = true
        else {
          this.fingers.add(HELD)
          this.presses++
        }
      } else if (down) {
        this.fingers.add(source)
        this.presses++
      } else if (this.fingers.delete(source) && !this.fingers.size) {
        if (cancelled) this.cancelled = true
        else this.released = true
      }
    } else if (id === 'aim') {
      if (way === 'toggle') {
        if (down) this.aiming = !this.aiming
      } else if (down) this.sights.add(source)
      else this.sights.delete(source)
    }
  }

  get aims() {
    return this.aiming || this.sights.size > 0
  }

  get held() {
    return this.fingers.size > 0
  }

  step(): Pull {
    const { presses, released, cancelled, aims } = this
    this.presses = 0
    this.released = this.cancelled = false
    return { down: this.held || presses > 0, presses, released, cancelled, aims }
  }

  /** There is nothing left to fire. Whoever holds it by one press has to press again. */
  rest() {
    this.fingers.delete(HELD)
  }

  /** Another thing in your hands, or none, or you are not in control: only a fresh press counts now. */
  clear() {
    this.cancelled ||= this.held || this.released
    this.fingers.clear()
    this.sights.clear()
    this.aiming = false
    this.presses = 0
    this.released = false
  }
}
