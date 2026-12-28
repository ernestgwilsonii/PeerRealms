/**
 * The way of a finger that turns the view, as even as the finger went.
 *
 * A finger is measured at moments of its own, and the page hears of it a little later. Some pictures would get two of
 * those steps and others none, so the view would stutter although every picture is in time. That is why each picture
 * shows where the finger was a moment before it, worked out from the steps on both sides of that moment. How long that
 * moment has to be is different on every device, and none of them tells, so it is learned from the steps themselves.
 */
import { clamp, type Point } from './axes.ts'

/** So long before a picture, in milliseconds: at first, at least, and at most. */
const [AT_FIRST, LEAST, LONGEST] = [24, 16, 40]
/** With each step it grows by so much at most if a picture had to do without that one, and falls by so much if not. */
const [GROWS, FALLS] = [2, 0.01]
/** A finger that says nothing for so long has rested, and its next step took no longer than one between two pictures. */
const [RESTS, STEP] = [40, 16]
/** What takes longer than this was no picture, but a pause. */
const PAUSE = 50
/** More than that many steps are never needed. */
const MOST = 32

interface Step extends Point {
  t: number
}

export class Glide {
  /** So long before each picture the finger was where the picture has it, in milliseconds. */
  late = AT_FIRST
  /** Where the finger was, counted from where the first one came down. */
  private steps: Step[] = []
  private shown: Point = { x: 0, y: 0 }
  /** The time of the last picture, and how long after the one before that it came. */
  private last = 0
  private every = STEP
  /** How old the newest step was in that picture. */
  private waited = 0

  /** It has gone on by so much, and was there at this time. */
  add(x: number, y: number, t: number) {
    const { steps, every, waited } = this
    let from = steps.at(-1)
    // Some browsers make one step of all that came while the page was busy with a picture.
    if (!from || t - from.t > Math.max(RESTS, every * 2.2)) {
      from = { ...(from ?? this.shown), t: t - Math.max(STEP, every) }
      steps.push(from)
    } else {
      const lacks = waited - this.late
      this.late = clamp(this.late + (lacks > 0 ? Math.min(GROWS, lacks) : -FALLS), LEAST, LONGEST)
    }
    this.waited = 0
    const next = { x: from.x + x, y: from.y + y, t: Math.max(t, from.t) }
    // Two at the same time are one, or it would be infinitely fast.
    if (next.t === from.t) Object.assign(from, next)
    else steps.push(next)
    if (steps.length > MOST) steps.splice(0, steps.length - MOST)
  }

  /** How far to go on for the picture at this time. */
  take(now: number): Point {
    const { shown, steps } = this
    this.every = clamp(now - this.last, 0, PAUSE)
    this.last = now
    this.waited = now - (steps.at(-1)?.t ?? now)
    const { x, y } = this.at(now - this.late)
    this.shown = { x, y }
    return { x: x - shown.x, y: y - shown.y }
  }

  /** Where it was. Nobody knows how it went on after its last step, and it may have stopped there. */
  private at(t: number): Point {
    const { steps } = this
    const i = steps.findLastIndex(step => step.t <= t)
    const [from, to] = [steps[i], steps[i + 1]]
    if (!from || !to) return from ?? this.shown
    const k = (t - from.t) / (to.t - from.t)
    return { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k }
  }

  /** What was not shown yet belongs to the past. */
  forget() {
    this.steps = []
  }
}
