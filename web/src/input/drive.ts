/**
 * Two pedals and a gear. The brake only brakes: to go backwards you let go of it at a standstill and press it again,
 * and the same goes for the accelerator after driving backwards. For a single hand, cruise.ts chooses the gear instead.
 */
import { clamp } from './axes.ts'

/** As good as standing, in metres per second. */
export const REST = 0.5
/** A pedal pressed less than this is not pressed. */
const TOUCHED = 0.05

/** Forwards or backwards. */
export type Gear = 'D' | 'R'

export interface Pedals {
  gas: number
  brake: number
  /** To the right, from -1 to 1. */
  steer: number
  handbrake: boolean
  boost: boolean
  /** In metres per second, below 0 when it rolls backwards. */
  speed: number
  /** The way that `gas` should go. The brake always brakes then. */
  gear?: Gear
}

export class Drive {
  gear: Gear = 'D'
  private gas = false
  private brake = false

  /** What the simulation gets in this step. `z` is below 0 for a push forwards. */
  step(p: Pedals) {
    const gas = p.gas > TOUCHED
    const brake = p.brake > TOUCHED
    const rests = Math.abs(p.speed) <= REST
    // A fresh press at a standstill, and with nothing else pressed, is what changes the direction.
    if (p.gear) this.gear = rests ? p.gear : this.gear
    else if (rests && gas && !this.gas && !brake) this.gear = 'D'
    else if (rests && brake && !this.brake && !gas) this.gear = 'R'
    this.gas = gas
    this.brake = brake
    const forwards = this.gear === 'D'
    const stands = !p.gear || p.gear === this.gear
    const [go, stop] = p.gear ? [p.gas, stands ? p.brake : 1] : forwards ? [p.gas, p.brake] : [p.brake, p.gas]
    let push = 0
    let holds = p.handbrake
    if (stop > TOUCHED) {
      // Against the way it rolls, and no longer once it stands: else it would set off the other way.
      if (rests) holds = true
      else push = -Math.sign(p.speed) * Math.max(stop, go)
    } else if (go > TOUCHED) push = forwards ? go : -go
    return { x: clamp(p.steer, -1, 1), z: -push || 0, handbrake: holds, boost: p.boost && forwards && go > TOUCHED }
  }

  /** Somebody else takes the wheel. */
  clear() {
    this.gear = 'D'
    this.gas = false
    this.brake = false
  }
}
