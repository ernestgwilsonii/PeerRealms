/** Looking around: how far a drag, the mouse, a stick or a key turns you. */
import { clamp, type Point, perPoint, STEEPEST } from './axes.ts'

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
  private right = 0
  private up = 0
  /** How far you have turned since then, in radians, where to and fro is nothing. */
  private sway: Point = { x: 0, y: 0 }
  private dragged = Number.NEGATIVE_INFINITY
  private feel: () => Feel

  constructor(feel: () => Feel) {
    this.feel = feel
  }

  /** Something was dragged by so many points on a screen of this size. Dragging right turns right, up looks up. */
  drag(dx: number, dy: number, width: number, height: number, by: 'touch' | 'mouse' = 'touch') {
    this.add(dx, dy, perPoint(width, height) * this.feel()[by])
  }

  mouse(dx: number, dy: number) {
    this.add(dx, dy, MOUSE * this.feel().mouse)
  }

  private add(dx: number, dy: number, k: number) {
    this.right += dx * k
    this.up -= dy * k
  }

  /**
   * Once for each picture, after `dt` seconds. A drag is a distance and is used up here, whatever the frame rate is.
   * A stick or a key has a speed. While you drag, they wait, so that nothing turns you twice.
   */
  update(dt: number, turn: Point, aims: boolean, now: number) {
    const { horizontal, vertical, aimed, stick, invertY } = this.feel()
    if (this.right || this.up) this.dragged = now
    const rate = now - this.dragged < DRAGS ? 0 : dt * stick
    const right = this.right + turn.x * TURN * rate
    const up = this.up + turn.y * TILT * rate
    this.forget()
    if (!right && !up) return
    const k = aims ? aimed : 1
    const [across, along] = [right * horizontal * k, up * vertical * k * (invertY ? -1 : 1)]
    this.yaw -= across
    this.pitch = clamp(this.pitch + along, -STEEPEST, STEEPEST)
    this.sway = { x: this.sway.x + across, y: this.sway.y + along }
    if (Math.hypot(this.sway.x, this.sway.y) < MEANT) return
    this.looked = now
    this.sway = { x: 0, y: 0 }
  }

  /** What was dragged and not used yet belongs to the past. */
  forget() {
    this.right = 0
    this.up = 0
  }

  /** Straight ahead, or where a car is heading. */
  recenter(heading = this.yaw) {
    this.forget()
    this.yaw = heading
    this.pitch = -0.1
    this.looked = Number.NEGATIVE_INFINITY
  }
}
