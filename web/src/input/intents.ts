/**
 * What the player wants, gathered from keys, mouse, fingers and gamepad, which may all be used at once. Each has its
 * own claims: letting go of one never ends what another still holds, and only one at a time walks, steers or turns.
 */
import { type Ability, type ActionId, actions, type Context, works } from './actions.ts'
import { MEANT, type Point, within } from './axes.ts'
import { onFoot } from './context.ts'

export type Device = 'keys' | 'mouse' | 'touch' | 'pad'

/** The start or the end of something that can be held. */
export interface Edge {
  id: ActionId
  down: boolean
  device: Device
  /** Which finger, key or button it is. */
  source: string
  /** It was taken away and not let go: a call came in, or the browser lost the finger. */
  cancelled?: boolean
}

const far = ({ x, y }: Point) => Math.hypot(x, y)

/** Several devices can move one thing. The one that began last does it, and the others wait until it is done. */
export class Shared {
  /** In the order in which they began. */
  private claims = new Map<Device, Point>()

  /** `x` to the right and `y` forwards or up, from -1 to 1. Both 0 gives up the claim. */
  set(device: Device, x: number, y: number) {
    const [before, now] = [this.claims.get(device), within(x, y)]
    const begins = !before || (far(before) <= MEANT && far(now) > MEANT)
    if (begins || !(x || y)) this.claims.delete(device)
    if (x || y) this.claims.set(device, now)
  }

  /** The last one that is meant. When none is pushed far, the one that is pushed farthest. */
  private get first(): [Device, Point] | undefined {
    const all = [...this.claims]
    return all.findLast(([, at]) => far(at) > MEANT) ?? all.sort(([, a], [, b]) => far(b) - far(a))[0]
  }

  get device() {
    return this.first?.[0]
  }

  get value(): Point {
    return this.first?.[1] ?? { x: 0, y: 0 }
  }

  clear() {
    this.claims.clear()
  }
}

type Ways = Partial<Record<ActionId, readonly [number, number]>>
const walking: Ways = {
  left: [-1, 0],
  right: [1, 0],
  back: [0, -1],
  forward: [0, 1],
  steerLeft: [-1, 0],
  steerRight: [1, 0],
}
const turning: Ways = { turnLeft: [-1, 0], turnRight: [1, 0], lookDown: [0, -1], lookUp: [0, 1] }
const moves = [...Object.keys(walking), 'gas', 'brake'] as ActionId[]

export class Intents {
  context: Context = 'menu'
  /** What the realm you are in, and its host, can do. */
  can: (ability: Ability) => boolean = () => false
  /** An action that happens once, at the moment you press for it. */
  onAction: (id: ActionId, device: Device) => void = () => {}
  /** Walking and steering. */
  readonly move = new Shared()
  /** Turning by keys and sticks, which has a speed. Drags and the mouse have a distance instead: see look.ts. */
  readonly turn = new Shared()
  /** The stick on the screen is pushed to its rim, which sprints. */
  rim = false
  /** Counts how often everything was let go of. What was held before then needs a fresh press. */
  round = 0
  private held = new Map<ActionId, Map<string, { device: Device; level: number }>>()
  private edges: Edge[] = []

  /** A fresh press. False when it means nothing here. `level` is how far a trigger or pedal is pressed, up to 1. */
  press(id: ActionId, device: Device, source: string, level = 1) {
    if (!works(id, this.context, this.can)) return false
    if (actions[id].kind === 'press') {
      this.onAction(id, device)
      return true
    }
    // Still held? Then nobody told us that it was let go of.
    this.lift(id, source, true)
    const holders = this.held.get(id) ?? new Map()
    this.held.set(id, holders.set(source, { device, level }))
    this.edges.push({ id, down: true, device, source })
    this.keys(id)
    return true
  }

  /** It is pressed farther now, or less far. False when it is not held any more, and needs a fresh press. */
  adjust(id: ActionId, source: string, level: number) {
    const holder = this.held.get(id)?.get(source)
    if (holder) holder.level = level
    return !!holder
  }

  lift(id: ActionId, source: string, cancelled = false) {
    const holders = this.held.get(id)
    const holder = holders?.get(source)
    if (!holder) return
    holders!.delete(source)
    this.edges.push({ id, down: false, device: holder.device, source, cancelled })
    this.keys(id)
  }

  /** Everything that one device holds is let go of, because it is gone. */
  quit(device: Device) {
    for (const [id, holders] of this.held)
      for (const [source, holder] of holders) if (holder.device === device) this.lift(id, source, true)
    this.move.set(device, 0, 0)
    this.turn.set(device, 0, 0)
  }

  /** How far something is pressed, from 0 to 1. With `by`, only by sources whose name begins like that. */
  level(id: ActionId, by = '') {
    let most = 0
    for (const [source, { level }] of this.held.get(id) ?? []) if (source.startsWith(by)) most = Math.max(most, level)
    return most
  }

  holds(id: ActionId) {
    return this.level(id) > 0
  }

  /** Somebody walks or drives with a keyboard at this moment. */
  get keyed() {
    return moves.some(id => this.by(id, device => device === 'keys'))
  }

  private by(id: ActionId, counts: (device: Device) => boolean) {
    for (const { device } of this.held.get(id)?.values() ?? []) if (counts(device)) return true
    return false
  }

  /** What began and ended since the last time, in order. Even a tap between two steps of the simulation is in here. */
  take() {
    return this.edges.splice(0)
  }

  /**
   * Another context. From walking to building and back you simply walk on, and only what means nothing there ends.
   * Anywhere else everything ends: a trigger must not become an accelerator. True when that happened.
   */
  enter(next: Context) {
    const walksOn = onFoot(this.context) && onFoot(next)
    if (next === this.context) return false
    this.context = next
    if (!walksOn) this.clear()
    else
      for (const [id, holders] of this.held)
        if (!works(id, next, this.can)) for (const source of holders.keys()) this.lift(id, source, true)
    return !walksOn
  }

  /** Lets go of everything, and forgets what has not been dealt with yet. */
  clear() {
    this.round++
    this.held.clear()
    this.edges = []
    this.rim = false
    this.move.clear()
    this.turn.clear()
  }

  /**
   * Four keys together are like one stick. Two opposite ones cancel each other out. The arrows on the screen are no
   * stick: one press of them lasts. See stride.ts and cruise.ts.
   */
  private keys(id: ActionId) {
    for (const [ways, shared] of [
      [walking, this.move],
      [turning, this.turn],
    ] as const) {
      if (!ways[id]) continue
      let [x, y] = [0, 0]
      for (const [way, [dx, dy]] of Object.entries(ways))
        if (this.by(way as ActionId, device => device !== 'touch')) {
          x += dx
          y += dy
        }
      shared.set('keys', x, y)
    }
  }
}
