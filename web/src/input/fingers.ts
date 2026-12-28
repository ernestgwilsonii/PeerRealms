/** Every finger on the glass: what it was put down for, and where it is. The mouse counts as one on a button. */
import type { Point } from './axes.ts'

/**
 * What a finger is there for, decided when it comes down and never changed: walking, looking, a button, or something
 * that is the browser's own, such as a text field. `none` has no use, like a second one on the stick.
 */
export type Role = 'stick' | 'look' | 'control' | 'browser' | 'none'

export type Listed = 'yes' | 'perhaps' | 'no'

/** The browser's own number, which can be any, also below zero. A text for those that we count ourselves. */
export type FingerId = number | string

export interface Finger<Control> {
  id: FingerId
  role: Role
  /** Where it came down. */
  from: Point
  /** Where it was last. */
  at: Point
  control?: Control
  /** Its movements turn the view: it looks around, or holds a button that lets you look at the same time. */
  looks: boolean
  /** The round of Intents.round in which it came down. In a later one it only waits to be lifted. */
  round: number
  /** Whether the browser has it in its list of touches. Every finger is there, a pen in some browsers, no mouse. */
  listed: Listed
  /** Such a list has come since, so the others that were there when it came down really were. */
  settled: boolean
}

export class Fingers<Control> {
  private all = new Map<FingerId, Finger<Control>>()

  get size() {
    return this.all.size
  }

  /** How many the browser should have in its list as well. */
  get count() {
    let count = 0
    for (const { listed } of this.all.values()) if (listed === 'yes') count++
    return count
  }

  [Symbol.iterator]() {
    return this.all.values()
  }

  get(id: FingerId) {
    return this.all.get(id)
  }

  begin(id: FingerId, at: Point, role: Role, round: number, control?: Control, listed: Listed = 'yes') {
    const looks = role === 'look'
    const finger: Finger<Control> = { id, role, from: at, at, control, looks, round, listed, settled: false }
    this.all.set(id, finger)
    return finger
  }

  /** How far it has gone since the last time. */
  move(finger: Finger<Control>, to: Point): Point {
    const { at } = finger
    finger.at = to
    return { x: to.x - at.x, y: to.y - at.y }
  }

  end(id: FingerId) {
    const finger = this.all.get(id)
    this.all.delete(id)
    return finger
  }

  /** The one that does this, among those that came down since everything was last let go of. */
  with(role: Role, round: number) {
    for (const finger of this.all.values()) if (finger.role === role && finger.round === round) return finger
  }

  looking(round: number) {
    for (const finger of this.all.values()) if (finger.looks && finger.round === round) return finger
  }

  /**
   * iPhones sometimes never say that a finger has gone, or that one has come. The list of all touches that comes with
   * every touch event is right, though. It counts fingers in its own way, so they are told apart by where they are.
   */
  compare(there: readonly Point[]) {
    // Where two are at the same place, the one that came last is the one that is still there.
    const gone = new Set([...this.all.values()].reverse().filter(finger => finger.listed !== 'no'))
    const strange = new Set(there.keys())
    const pairs = [...gone].flatMap(finger =>
      there.map((p, i) => ({ finger, i, far: Math.hypot(p.x - finger.at.x, p.y - finger.at.y) })),
    )
    for (const { finger, i } of pairs.sort((a, b) => a.far - b.far))
      if (gone.has(finger) && strange.has(i)) {
        gone.delete(finger)
        strange.delete(i)
      }
    return { gone: [...gone].filter(finger => finger.listed === 'yes'), strange: [...strange] }
  }
}
