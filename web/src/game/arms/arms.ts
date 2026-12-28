/** The arms of somebody who holds something: takes it out, raises it, lets it jump when it fires, and puts it away. */
import type * as THREE from 'three/webgpu'
import { Carried } from './carried.ts'
import { fires, type Held } from './held.ts'
import { Hold, type Holding } from './hold.ts'
import type { ArmId } from './models.ts'

/** What somebody has in their hands, and what they are doing with it. */
export interface Doing {
  what: Held
  /** Aimed, or only just fired: it is at their eye then. */
  up?: boolean
  /** How far the string of the bow is drawn, and how far loading has got, from 0 to 1. */
  draw?: number
  load?: number
  /** There is no arrow left for the bow. */
  bare?: boolean
  /** How far up they look, in radians. */
  pitch: number
  /** You see it through your own eyes, so it stays in the picture. */
  own?: boolean
}

/** How long it takes to take something out or put it away, to raise it, and until a shot is no longer felt. */
const [TAKES, RAISES, JUMPS] = [0.18, 0.12, 0.13]
/** The string comes back so fast, in seconds. */
const SNAPS = 0.05
/** Through your own eyes you see a weapon when it is raised so far, also if you do not aim. */
const SEEN = 0.5

const nearer = (value: number, goal: number, step: number) => value + Math.max(-step, Math.min(step, goal - value))

export class Arms {
  private hold: Hold
  private carried = new Carried()
  private now?: Holding
  private out = 0
  private fired = false
  private pitch = 0
  private how: { lit?: boolean; bare?: boolean } = {}
  private feet: number

  /** `body` has the bones. `group` is where they are, and `feet` how far they stand below that. */
  constructor(body: THREE.Object3D, group: THREE.Object3D, feet: number) {
    this.hold = new Hold(body)
    this.feet = feet
    group.add(this.carried.group)
  }

  get head() {
    return this.hold.head
  }

  /** How far their chest is turned to the left of where they look, in radians. */
  get chest() {
    return this.hold.chest
  }

  /** Where their eyes are, seen from where they are. */
  eyes(out: THREE.Vector3) {
    out.copy(this.hold.eyes).multiplyScalar(0.01).y -= this.feet
    return out
  }

  set shadow(on: boolean) {
    this.carried.shadow = on
  }

  /** What they hold at this moment. While they change it, it is still the old one for a while. */
  get what(): ArmId | undefined {
    return this.now?.what
  }

  /** A shot. What they fire is in their hands then, also if they were still waving or held something else. */
  jump() {
    this.fired = true
    if (this.now) this.now.kick = 1
  }

  /** How much they still feel it, from 1 to 0. */
  get kick() {
    return this.now?.kick ?? 0
  }

  /** For each picture. `doing` is what they want to hold, or nothing. */
  update(dt: number, doing?: Doing) {
    const what = doing && doing.what !== 'nothing' ? (doing.what === 'light' ? 'lamp' : doing.what) : undefined
    const fired = this.fired && !!what
    this.fired = false
    if (what !== this.now?.what && (fired || !this.out))
      this.now = what && { what, up: 0, draw: 0, load: 0, kick: fired ? 1 : 0, own: 0 }
    const { now } = this
    this.out = fired ? 1 : nearer(this.out, now && now.what === what ? 1 : 0, dt / TAKES)
    if (!now) return
    // While they put something away, all that is known is about what comes next.
    if (now.what === what) {
      this.how = { lit: doing?.what === 'light', bare: doing?.bare }
      now.load = doing?.load ?? 0
    }
    this.pitch = doing?.pitch ?? this.pitch
    now.own = doing?.own ? 1 : 0
    const low = fires(now.what) ? SEEN : 1
    now.up = nearer(now.up, doing?.up || doing?.draw ? 1 : low * now.own, dt / RAISES)
    const draw = doing?.draw ?? 0
    now.draw = draw > now.draw ? draw : nearer(now.draw, draw, dt / SNAPS)
    now.kick = nearer(now.kick, 0, dt / JUMPS)
  }

  undo() {
    this.hold.undo()
  }

  /** After the clip has moved the bones. `aside` is how far they look to the left of where their hips point. */
  pose(aside: number) {
    const { now, out, hold, carried } = this
    if (now && out) hold.pose(out * out * (3 - 2 * out), now, aside, this.pitch)
    carried.show(out ? now : undefined, hold, this.feet, this.how)
  }

  /** Where a shot leaves it, in the realm. */
  muzzle(at: THREE.Vector3) {
    return this.carried.muzzle(at)
  }

  dispose() {
    this.carried.dispose()
  }
}
