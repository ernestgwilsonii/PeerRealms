/** One hand at the wheel, in the real simulation: with a stick, with arrows or with nothing but taps. */
import type { ActionId } from '../../web/src/input/actions.ts'
import { Alone } from '../../web/src/input/alone.ts'
import { Drive } from '../../web/src/input/drive.ts'
import { streetFor } from '../../web/src/input/ride.ts'
import type { Moves } from '../../web/src/input/settings.ts'
import type { Driver } from './ride.ts'

export const STEP = 1 / 60
/** So far to the right of the middle of a street is its lane, in metres. */
export const LANE = 2.38

export type Hand = ReturnType<typeof hand>

export function hand(game: Driver, moves: Moves, helps = true, keeps = true) {
  const [alone, pedals] = [new Alone(), new Drive()]
  let push = { x: 0, y: 0 }
  let handbrake = false
  return {
    game,
    alone,
    push: (x: number, y: number) => (push = { x, y }),
    edge: (id: ActionId, down: boolean) => alone.edge({ id, down, device: 'touch', source: 'finger 1' }),
    /** A place, or a side of the picture. */
    tap(x: number, z: number, { far = false, aside = 0 } = {}) {
      alone.tap({ x, y: 0, z, far }, aside, game.here)
    },
    turn: (aside: number) => alone.tap({ x: 0, y: 0, z: 0, far: true }, aside, game.here),
    /** The button Turn round. */
    round: () => alone.round(game.here),
    /** A short press of an arrow. */
    short(id: ActionId, seconds = 0.12) {
      this.edge(id, true)
      this.wait(seconds)
      this.edge(id, false)
      this.wait(STEP)
    },
    /** A short push of the stick. */
    pushed(x: number, y: number, seconds = 0.3) {
      push = { x, y }
      this.wait(seconds)
      push = { x: 0, y: 0 }
      this.wait(STEP)
    },
    /** The handbrake, for so long. */
    holds(seconds: number) {
      handbrake = true
      this.wait(seconds)
      handbrake = false
    },
    /** To the left or to the right, each in their own way. It is -1 or 1. */
    aside(side: number) {
      if (moves === 'arrows') return this.short(side < 0 ? 'steerLeft' : 'steerRight')
      if (moves === 'tap') return this.turn(side * 0.3)
      this.pushed(side * 0.7, 0.5)
    },
    /** Drives on until the middle of the next crossing is so near. */
    until(next: number) {
      for (let i = 0; i < 900 && streetFor(game.ride)!.next > next; i++) this.wait(STEP)
    },
    wait(seconds: number, each: () => void = () => {}) {
      for (let t = 0; t < seconds; t += STEP) {
        const p = alone.drive({ push, brake: 0, handbrake, keeps }, game.here, { moves, helps })
        const bits = pedals.step(p)
        game.step(bits.x, bits.z, +bits.handbrake | (+bits.boost << 1))
        each()
      }
      return game.ride
    },
  }
}
