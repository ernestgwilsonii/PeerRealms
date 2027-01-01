/** Looking around: how far a drag, the mouse, a stick or a key turns you. */
import { clamp, type Point, perPoint, STEEPEST } from './axes.ts'
import { Glide } from './glide.ts'

/** What the player has set. 1 is the usual speed. */
export interface Feel {
  horizontal: number
  vertical: number
  touch: number
  mouse: number
  stick: number
  /** Also applies while you aim. */
  aimed: number
  invertY: boolean
}

/** Radians for each point the mouse travels. */
const MOUSE = 0.0022
/** Radians per second with the stick pushed all the way, or a key held: to the side, and up or down. */
export const TURN = 2.7
export const TILT = 1.9
/** For so long after you looked around the camera leaves the view alone, in milliseconds. */
export const LEAVE_ALONE = 1200
/** For so long after a drag sticks and keys wait: a finger does not report for every picture. */
const DRAGS = 100
/** Turned this far, in radians, and somebody looks around. A thumb or a table that trembles goes to and fro in there. */
const MEANT = 0.025

export class Look {
  /** Radians. More is further to the left, as the simulation has it. */
  yaw = 0
  /** Radians above the horizon. */
  pitch = -0.18
  /** When you last looked around, in milliseconds. A tremble does not count. */
  looked = Number.NEGATIVE_INFINITY
  /** The same for looking up or down. */
  tilted = Number.NEGATIVE_INFINITY
  private right = 0
  private up = 0
  /** In radians, to the right and up, whatever the speeds are that somebody has set. */
  private exact: Point = { x: 0, y: 0 }
  private glide = new Glide()
  /** How far you have turned since then, in radians, where to and fro is nothing. */
  private sway: Point = { x: 0, y: 0 }
  private dragged = Number.NEGATIVE_INFINITY
  private feel: () => Feel

  constructor(feel: () => Feel) {
    this.feel = feel
  }

  /**
   * A finger was dragged by so many points on a screen of this size, and was there at this time. Dragging right turns
   * right, up looks up.
   */
  drag(dx: number, dy: number, width: number, height: number, at: number) {
    const k = perPoint(width, height) * this.feel().touch
    this.glide.add(dx * k, -dy * k, at)
  }

  /** So long after a finger the view shows its way, in milliseconds. */
  get late() {
    return this.glide.late
  }

  /** The same with the mouse. The browser tells how far that went just before each picture, so there it is even. */
  pull(dx: number, dy: number, width: number, height: number) {
    this.add(dx, dy, perPoint(width, height) * this.feel().mouse)
  }

  mouse(dx: number, dy: number) {
    this.add(dx, dy, MOUSE * this.feel().mouse)
  }

  private add(dx: number, dy: number, k: number) {
    this.right += dx * k
    this.up -= dy * k
  }

  /** Exactly so far to the right and up in the next picture, in radians. */
  by({ x, y }: Point) {
    this.exact = { x: this.exact.x + x, y: this.exact.y + y }
  }

  /**
   * Once for each picture, after `dt` seconds. `now` is the time of the picture itself, and not when we get round to
   * working on it. A drag is a distance and is used up here, whatever the frame rate is.
   * A stick or a key has a speed. While you drag, they wait, so that nothing turns you twice.
   */
  update(dt: number, turn: Point, aims: boolean, now: number) {
    const { horizontal, vertical, aimed, stick, invertY } = this.feel()
    const { exact } = this
    const way = this.glide.take(now)
    const dragged = { x: this.right + way.x, y: this.up + way.y }
    this.right = this.up = 0
    this.exact = { x: 0, y: 0 }
    if (dragged.x || dragged.y) this.dragged = now
    const rate = now - this.dragged < DRAGS ? 0 : dt * stick
    const right = dragged.x + turn.x * TURN * rate
    const up = dragged.y + turn.y * TILT * rate
    if (!right && !up && !exact.x && !exact.y) return
    const k = aims ? aimed : 1
    const across = right * horizontal * k + exact.x
    const along = (up * vertical * k + exact.y) * (invertY ? -1 : 1)
    if (along) this.tilted = now
    this.yaw -= across
    this.pitch = clamp(this.pitch + along, -STEEPEST, STEEPEST)
    this.sway = { x: this.sway.x + across, y: this.sway.y + along }
    if (Math.hypot(this.sway.x, this.sway.y) < MEANT) return
    this.looked = now
    this.sway = { x: 0, y: 0 }
  }

  /** What was dragged and not used yet belongs to the past. */
  forget() {
    this.right = this.up = 0
    this.exact = { x: 0, y: 0 }
    this.glide.forget()
  }

  /** Straight ahead, or where a car is heading. */
  recenter(heading = this.yaw) {
    this.forget()
    this.yaw = heading
    this.pitch = -0.1
    this.looked = this.tilted = Number.NEGATIVE_INFINITY
  }
}
