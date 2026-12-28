/** Jumping, crouching and sprinting: which of them are switched on, which last while held, and which happen once. */
import type { Edge } from './intents.ts'

/** What the simulation says about your body. */
export interface Body {
  /** Something to stand on. */
  ground: boolean
  /** Low because you want to be, or because there is no room above. */
  ducked: boolean
  /** You want to stand up, and something is in the way. */
  keptDown: boolean
  swims: boolean
  /** You have just been put somewhere else, and still hold what you held before. The simulation takes no notice of it. */
  stale: boolean
}

/** The bits of `Client.stance()`, in crates/core/src/client.rs. */
export const bodyFrom = (bits: number): Body => ({
  ground: !!(bits & 1),
  ducked: !!(bits & 2),
  keptDown: !!(bits & 4),
  swims: !!(bits & 8),
  stale: !!(bits & 16),
})

/** For the actions that can be either, what the player prefers. */
export type Way = 'toggle' | 'hold'
export interface Ways {
  duck: Way
  /** On the keyboard. A button on the screen or on a gamepad always switches, because a thumb has better things to do. */
  sprint: Way
}

/** Steps for which a jump still counts when you press a little before you land. */
export const PATIENCE = 9

export class Stance {
  /** Switched to low, whatever is held besides. */
  low = false
  /** Switched to sprinting. Ends when you stop. Before you set off it waits for you. */
  fast = false
  private lowWhile = new Set<string>()
  private fastWhile = new Set<string>()
  private swimsUp = new Set<string>()
  private jump = 0
  private leaping = false
  private moved = false

  edge({ id, down, device, source }: Edge, ways: Ways) {
    if (id === 'jump') {
      if (down) {
        this.jump = PATIENCE
        this.low = false
        this.swimsUp.add(source)
      } else this.swimsUp.delete(source)
    } else if (id === 'duck' && ways.duck === 'toggle') {
      if (down) this.low = !this.low
      // Whoever has just gone down does not want to run any more.
      if (this.low) this.fast = false
    } else if (id === 'duck' || id === 'duckWhile') {
      // They may have switched to low before they chose to hold the key instead.
      if (id === 'duck') this.low = false
      if (down) this.lowWhile.add(source)
      else this.lowWhile.delete(source)
    } else if (id === 'sprint') {
      if (device !== 'keys' || ways.sprint === 'toggle') {
        if (down) this.fast = !this.fast
      } else if (down) this.fastWhile.add(source)
      else this.fastWhile.delete(source)
      // Nobody sprints crouched. They get up for it, as for a jump.
      if (down) this.low = false
    }
  }

  get ducks() {
    return this.low || this.lowWhile.size > 0
  }

  /** What to tell the simulation in this step. One press is one jump, however long it lasts. */
  step(body: Body, moves: boolean) {
    // Off the ground: that was the jump.
    if (this.leaping && !body.ground) this.jump = 0
    const jump = body.swims ? this.swimsUp.size > 0 || this.jump > 0 : this.jump > 0
    this.leaping = jump && body.ground
    if (this.jump) this.jump--
    if (this.moved && !moves) this.fast = false
    this.moved = moves
    return { jump, duck: this.ducks, sprint: this.fast || this.fastWhile.size > 0 }
  }

  /** Nothing is held or wished for any more. You stay low if you had switched to it, unless you are a new person. */
  clear(reborn = false) {
    this.fast = false
    this.jump = 0
    this.leaping = false
    this.moved = false
    for (const held of [this.lowWhile, this.fastWhile, this.swimsUp]) held.clear()
    if (reborn) this.low = false
  }
}
