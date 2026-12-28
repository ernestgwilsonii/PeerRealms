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

export class Trigger {
  private fingers = new Set<string>()
  private sights = new Set<string>()
  /** Switched on by a tap. */
  private aiming = false
  private presses = 0
  private released = false
  private cancelled = false

  edge({ id, down, source, cancelled }: Edge, way: Way) {
    if (id === 'fire') {
      if (down) {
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
