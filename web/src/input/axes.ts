/** The arithmetic of sticks and drags. It knows nothing about the page, so every number here can be tested. */

export interface Point {
  x: number
  y: number
}

/** How far something may go to each side. */
export interface Sides {
  left: number
  top: number
  right: number
  bottom: number
}

/** Parts of a stick's way from its middle to the rim. Up to `DEAD` nothing happens. */
export const DEAD = 0.1
/** From here on a push is a sprint, and it stays one until it comes back below `SPRINT_ENDS`, so that it never flickers. */
export const SPRINT_STARTS = 0.95
export const SPRINT_ENDS = 0.88
/** Pushed this far, somebody means it. A worn stick never comes quite to rest, but it does not go this far either. */
export const MEANT = 0.3
/** You can look almost straight up and down, but never over your own back. */
export const STEEPEST = (85 * Math.PI) / 180

export const clamp = (v: number, least: number, most: number) => Math.max(least, Math.min(most, v))

/** Never longer than 1, so that walking at an angle is no faster. Small pushes stay as small as they are. */
export function within(x: number, y: number): Point {
  const length = Math.hypot(x, y)
  return length > 1 ? { x: x / length, y: y / length } : { x, y }
}

/** A push whose middle does nothing, and which grows from there evenly to 1. `x` and `y` from -1 to 1. */
export function push(x: number, y: number, dead = DEAD): Point & { r: number } {
  const length = Math.hypot(x, y)
  const r = Math.min(1, length)
  if (r <= dead) return { x: 0, y: 0, r }
  const k = (r - dead) / (1 - dead) / length
  return { x: x * k, y: y * k, r }
}

/** One way of a push, without its first part up to `slack`. The rest grows evenly to 1. */
export const soft = (v: number, slack: number) => (Math.sign(v) * Math.max(0, Math.abs(v) - slack)) / (1 - slack)

/**
 * How far a thumb has to go in this direction for a full push. It is `sides` when it goes straight to one of them, and
 * something in between at an angle. So near the edge of the screen a shorter way is enough, and no direction is lost.
 */
export function rim(dx: number, dy: number, sides: Sides) {
  const length = Math.hypot(dx, dy)
  if (!length) return Math.min(sides.left, sides.top, sides.right, sides.bottom)
  const across = dx / length / (dx < 0 ? sides.left : sides.right)
  const along = dy / length / (dy < 0 ? sides.top : sides.bottom)
  return 1 / Math.hypot(across, along)
}

/** What a stick is doing, in words, for the help and for looking inside. */
export function pace(r: number, sprints = false) {
  if (r <= DEAD) return 'idle'
  if (sprints) return 'sprint'
  return r < 0.4 ? 'slow walk' : r < 0.75 ? 'walk' : 'run'
}

/** Radians for each point that a finger is dragged: a quarter turn for half of the shorter side of the screen. */
export const perPoint = (width: number, height: number) => Math.PI / Math.max(1, Math.min(width, height))

/** An angle as you would turn, the shorter way round. */
export const shorter = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle))

/** A stick that springs back goes through everything between where it was and its middle. That takes so many steps. */
const SPRINGS = 12

/** What somebody has done last with a stick that they have let go of, and how long ago. Springing back does not count. */
export class Lately {
  /** Steps of the simulation. */
  ago = Number.POSITIVE_INFINITY
  private strength = 0
  private weaker = 0

  /** They do something, as strongly as this. True when it counts from now on. */
  see(strength: number) {
    const springs = strength < this.strength && this.ago < SPRINGS && this.weaker < SPRINGS
    this.ago = 0
    this.weaker = springs ? this.weaker + 1 : 0
    if (!springs) this.strength = strength
    return !springs
  }

  forget() {
    this.ago = Number.POSITIVE_INFINITY
  }
}

/** Sprinting at the rim of the stick, without a button. */
export class EdgeSprint {
  on = false
  update(r: number, allowed = true) {
    this.on = allowed && r >= (this.on ? SPRINT_ENDS : SPRINT_STARTS)
    return this.on
  }
}

/** What browsers on a Mac report for one slow click of a mouse wheel. Faster ones are multiples of it. */
const CLICK = 4.000244140625
/** What `wheelDelta` counts for one click, however many lines the player wants for it. */
const NOTCH = 120

/** A mouse wheel turns in clicks, and a trackpad slides on for a while. Both become single steps: -1, 0 or 1. */
export class WheelSteps {
  private sum = 0
  private last = Number.NEGATIVE_INFINITY
  private stepped = Number.NEGATIVE_INFINITY

  /** `mode` is what the browser counts in: 0 points, 1 lines, 2 pages. `notches` is its `wheelDelta`. */
  add(delta: number, mode: number, now: number, notches = 0) {
    // After a rest, or the other way: what was left over no longer counts.
    if (now - this.last > 200 || delta * this.sum < 0) this.sum = 0
    this.last = now
    const click = mode === 0 && delta % CLICK === 0
    const by = delta * (click ? 50 / CLICK : [1, 50, 400][mode])
    // Whole clicks are steps, also when a page would scroll by only one line.
    const whole = notches && notches % NOTCH === 0 ? (Math.abs(notches) / NOTCH) * 50 : 0
    this.sum += Math.sign(by) * Math.max(Math.abs(by), whole)
    if (Math.abs(this.sum) < 50 || now - this.stepped < 60) return 0
    const step = Math.sign(this.sum)
    this.sum = 0
    this.stepped = now
    return step
  }
}
