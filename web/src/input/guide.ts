/**
 * Getting about for somebody who only taps. On foot you walk straight to the place. In a car it is the way there, or along
 * the streets of a city: a tap beside the middle means to turn off there. Distances on a phone's picture are too small to
 * hit a place on a street, which is why it is not that. See docs/architecture.md.
 */
import { type CityPlan, laneOf, pitchOf } from '../shared/city-plan.ts'
import { clamp, shorter } from './axes.ts'
import { type Aid, CALM, NOBODY } from './cruise.ts'
import { clear, lock, type Place, type Ride, type Street } from './ride.ts'

const { PI, abs, atan2, cos, hypot, max, min, sin, sqrt } = Math

/** What somebody has tapped. */
export interface Spot extends Place {
  /** The height, for whoever draws a mark there. */
  y: number
  /** It is the sky, or too far away to tell a distance. Then it is only a direction. */
  far: boolean
}

/** So near, in metres, you are there: on foot, and with a car. The last one is for a car that can get no nearer. */
const [THERE, PARKED, BEFORE] = [0.5, 2.5, 6]
/** You run to what is farther away than this, until you are as near as the other. */
const [RUNS, WALKS] = [12, 6]
/** Who has not moved any farther than this in so many steps does not get there. */
const [STUCK, TRIES] = [0.5, 60]
/** A place behind a car, turned away from its nose by more than this and no farther away, is reached backwards. */
const [BEHIND, NEAR] = [(110 / 180) * PI, 8]
/** How far ahead on its way a car aims, at least and in seconds. */
const [AIMS, EARLY] = [7, 0.75]
/** With a sharp turn before it, it is no faster than this, in metres per second. */
const TURNS = 5
/** The brake for the place itself, in metres per second and second. */
const SOFTLY = 6
/**
 * Through a corner of a street it is this fast, and it aims nearer: at least so far, and so many seconds. A car that is past
 * the corner already is slower by one for each metre, down to the other speed, because then it needs less room.
 */
const [CORNER, TIGHT] = [6.5, 3]
const [CLOSE, SOON] = [6, 0.6]
/** Turned by this much of a quarter, the lane help does the rest. Sooner, the car would speed up in the bend. */
const DONE = 0.83
/** A corner is near when it begins in so many seconds. */
const NEXT = 2
/** Whoever has just turned off means nothing yet by an arrow, for so many steps: they still have that turn in mind. */
const JUST = 60
/** So many metres before a corner it is too late to turn off there, and the faster the sooner: see `late` below. */
const [LATE, HASTE, FREE] = [6.5, 1.5, 15]
/** And so many for a car that has just got past something there, and is slow. */
const SLOW = 2.5

/** The tightest circle that a car can drive at this speed: its radius, in metres. */
const circle = (v: number) => max(v, 5) / lock(max(v, 5))

/** The wheel for a point that is so far away, and turned so far from the nose to the left. */
const towards = (err: number, far: number, v: number) =>
  clamp((-(2 * sin(clamp(err, -PI / 2, PI / 2))) / far) * (max(v, 1) / lock(max(v, 1))), -1, 1)

/** Where a car turns off: the middle of the crossing, the way on which it comes, and to which side. */
export interface Turning {
  middle: Place
  way: Place
  side: -1 | 1
}

export class Guide {
  goal?: Spot
  turning?: Turning
  /** This corner comes after something that the car gets past first. */
  after?: Turning
  /** The corner is near, or the car is going round it. */
  bends = false
  /** Steps since it has gone round one. */
  private since = JUST
  /** The lane from which it turns off: 1 is the one for its direction, and -1 the other. */
  private from: 1 | -1 = 1
  /** Somebody wanted to turn off where no street leads. Whoever tells them so puts it back. */
  nowhere = false
  /** They run there. */
  private runs = false
  /** The car goes there backwards. It is decided when somebody taps. */
  private backs?: boolean
  private last?: Place
  private steps = 0

  /** Somebody has tapped there. */
  go(goal: Spot) {
    this.goal = goal
    this.turning = this.after = undefined
    this.runs = false
    this.backs = undefined
    this.last = undefined
    this.steps = 0
  }

  /** Where to walk from here, as a stick would be pushed when you look that way. Nothing when you are there. */
  walk(at: Place, yaw: number): { x: number; y: number; runs: boolean } | undefined {
    const { goal } = this
    if (!goal) return
    const [dx, dz] = [goal.x - at.x, goal.z - at.z]
    const d = hypot(dx, dz)
    if ((!goal.far && d < THERE) || this.stuck(at)) return this.clear()
    this.runs = goal.far || d > (this.runs ? WALKS : RUNS)
    // Slower for the last step, or you would be past it.
    const k = min(1, goal.far ? 1 : max(0.4, d)) / d
    const [f, r] = [
      { x: -sin(yaw), z: -cos(yaw) },
      { x: cos(yaw), z: -sin(yaw) },
    ]
    return { x: (dx * r.x + dz * r.z) * k, y: (dx * f.x + dz * f.z) * k, runs: this.runs }
  }

  /** Whether a car is there already, or it is the car itself that they have tapped. */
  reached({ x, z, far }: Spot, ride: Place) {
    return !far && hypot(x - ride.x, z - ride.z) < PARKED
  }

  /** Where that is, as the view has it. */
  heading(at: Place) {
    const { goal } = this
    return goal && atan2(at.x - goal.x, at.z - goal.z)
  }

  /** Nobody gets nearer any more. */
  private stuck({ x, z }: Place) {
    if (this.steps++ % TRIES) return false
    const { last } = this
    this.last = { x, z }
    return !!last && hypot(x - last.x, z - last.z) < STUCK
  }

  /** The way of a car to the place. Nothing when it is there. `halts`: something is in its way, such as a tapped house. */
  chase({ x, z, heading, speed }: Ride, halts = false): (Aid & { backs: boolean }) | undefined {
    const { goal } = this
    if (!goal) return
    const [dx, dz] = [goal.x - x, goal.z - z]
    const d = hypot(dx, dz)
    if (!goal.far && d < (halts ? BEFORE : PARKED)) return this.clear()
    const v = abs(speed)
    const err = shorter(atan2(-dx, -dz) - heading)
    this.backs ??= !goal.far && abs(err) > BEHIND && d < NEAR
    const stop = max(1.5, sqrt(2 * SOFTLY * max(0, d - PARKED * 0.6)))
    if (this.backs) {
      // From its tail. Once the place is beside it, it is nearer the other way.
      const tail = shorter(err + PI)
      if (abs(tail) > 1.75) this.backs = false
      return { ...NOBODY, steer: -towards(tail, d, v), most: stop, backs: true }
    }
    // The circle through the place, and how fast the car can drive that.
    const needs = d / (2 * max(0.05, sin(min(abs(err), PI / 2))))
    let most = min(stop, abs(err) > 0.7 ? TURNS : CALM * 4)
    while (!goal.far && most > 3 && circle(most) > needs * 0.85) most -= 0.25
    const steer = abs(err) > PI / 2 ? -Math.sign(err) : towards(err, min(d, max(AIMS, v * EARLY)), v)
    return { ...NOBODY, steer, most, backs: false }
  }

  /** At the next crossing the car turns off to this side, or at the one in which it is `here`. 0 is straight on. */
  turn(side: -1 | 0 | 1, ride: Ride, street: Street, here = false) {
    this.goal = this.after = undefined
    // Whoever says it twice still means this corner, also when the car is just going round it.
    if (side && side === this.turning?.side && !here) return
    this.turning = undefined
    this.nowhere = !!side && side === street.outside
    const city = ride.city!
    if (side && !this.nowhere) this.notes(side, ride, street, here ? -pitchOf(city) / 2 : late(ride.speed, side, city))
  }

  /** It is the first crossing that is so many metres ahead. There is none behind the last. */
  private notes(side: -1 | 1, { x, z, city }: Ride, { way, right, next, last }: Street, least: number) {
    const pitch = pitchOf(city!)
    let far = next - pitch
    while (far < least && far < last - 1) far += pitch
    this.from = right < 0 ? -1 : 1
    // The car is on its lane, and not in the middle of the street.
    const middle = { x: x + way.x * far + way.z * right, z: z + way.z * far - way.x * right }
    this.turning = { side, way, middle }
  }

  /**
   * The way round the corner, into the lane on the right. Nothing as long as the car just follows the street, and before the
   * corner itself only how fast: until then somebody has to hold the lane.
   */
  corner({ x, z, heading, speed, city }: Ride): { most: number; steer?: number } | undefined {
    const { turning } = this
    this.since++
    this.bends = false
    if (!turning || !city) return
    const { middle, way, side } = turning
    const right = { x: -way.z, z: way.x }
    // Where the lanes meet. It comes sooner for a turn to the right.
    const [lane, own] = [laneOf(city), laneOf(city) * this.from]
    const cx = middle.x + own * right.x - lane * side * way.x - x
    const cz = middle.z + own * right.z - lane * side * way.z - z
    const left = cx * way.x + cz * way.z
    const turned = shorter(heading - atan2(-way.x, -way.z))
    // Who is past the corner has gone straight on, and who is far beside this street is in another one.
    const beside = abs(cx * right.x + cz * right.z) > city.road
    if (abs(turned) > (PI / 2) * DONE || left < -2 * CLOSE || beside) this.turning = undefined
    const v = max(speed, 1)
    const far = max(CLOSE, v * SOON)
    this.bends = !!this.turning && left < far + v * NEXT
    // As long as it follows the street it may still change its lane.
    if (left > far) this.from = (x - middle.x) * right.x + (z - middle.z) * right.z < 0 ? -1 : 1
    if (!this.turning || left > far + v) return
    const most = clamp(CORNER + left, TIGHT, CORNER)
    if (left > far) return { most }
    this.since = 0
    // Who is past it already comes back to that lane later. Until then the point on it may be on the wrong side.
    if (left < -1) return { most, steer: side }
    const on = (far - left) * side
    const [dx, dz] = [cx + right.x * on, cz + right.z * on]
    return { most, steer: towards(shorter(atan2(-dx, -dz) - heading), max(2, hypot(dx, dz)), v) }
  }

  /** The car has only just come round a corner. */
  get just() {
    return this.since < JUST
  }

  /** The car gets past something now, and no longer to a place. A corner that is near already has to wait for that. */
  waits() {
    const { turning, bends, after } = this
    this.clear()
    if (bends) this.after = turning
    else [this.turning, this.after] = [turning, after]
  }

  /**
   * It is past that, and turns off there if it still can, or else at the next one. That is also for a corner in which something
   * stays. In another street it has turned off on the way.
   */
  goesOn(ride: Ride, street?: Street) {
    const { after } = this
    if (!after || !street) return
    this.after = undefined
    const { way, side } = after
    if (way.x !== street.way.x || way.z !== street.way.z) return
    const [lane, edge] = [laneOf(ride.city!), ride.city!.road / 2]
    const there = { way: { x: -way.z * side, z: way.x * side }, right: side * street.next }
    const free = clear(lane, there, ride, 0, edge - side * street.right, true)
    this.notes(side, ride, street, free ? SLOW + side * lane : street.next + 1)
  }

  clear(): undefined {
    this.goal = this.turning = this.after = undefined
    this.bends = false
    this.since = JUST
    this.backs = undefined
    this.nowhere = false
  }
}

/**
 * From here on it is too late to turn off, in metres to the middle of the crossing. The corner on the right comes sooner.
 * With these numbers no car of any speed gets farther than 2 metres beside its lane.
 */
export const late = (speed: number, side: -1 | 1, city: CityPlan) =>
  max(LATE, HASTE * speed - FREE) + side * laneOf(city)
