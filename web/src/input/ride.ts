/**
 * A car as the page knows it, and what whoever sits in it sees: how much room there is before it, and on which street it is.
 * The simulation has the rules for how it moves, in crates/core/src/car.rs.
 */
import { type CityPlan, pitchOf, streetAt } from '../shared/city-plan.ts'
import { clamp } from './axes.ts'

export interface Place {
  x: number
  z: number
}
export type High = Place & { y: number }

/** A car, as the page knows it. It fills one and the same object for every step, so keep the numbers and never the object. */
export interface Ride extends Place {
  /** The height of the middle of whoever sits in it. */
  y: number
  heading: number
  /** How far its nose points up, and how much higher its right side is than the left one, in radians. */
  pitch: number
  roll: number
  speed: number
  /** The streets around it, where there are some. */
  city?: CityPlan
  /**
   * Metres from a point to the next thing in this direction that would stop a car. Infinity when there is none so near.
   * `stays`: only what will not go away by itself, so nobody on foot, and no car of somebody who will drive on.
   */
  far(from: High, way: High, most: number, stays?: Stays): number
}
/**
 * `empty`: only things without anybody at the wheel, even if those who are there will not go away either. `parked`: these and
 * whoever stands at the kerb, but nobody in a lane. `then`: what would still be there if this car went away, so nobody who
 * only waits for it.
 */
export type Stays = boolean | 'empty' | 'parked' | 'then'

const { PI, abs, ceil, cos, max, min, round, sin } = Math

/**
 * From the middle of whoever sits in a car to its nose, to its tail and to where its sides are, in metres. The last one has to
 * be as wide as the solid part in the simulation with what that leaves to other things, or the car drives into their edges.
 */
export const [NOSE, TAIL, SIDE] = [2.35, 1.95, 1.03]
/** It looks out from so far inside of its nose, or its tail. */
const INSIDE = 0.35
/**
 * In four rows, from its belly to its roof: so far below the middle of whoever sits in it, and with so many steps from one
 * side to the other. No lamp post fits between two rays of the lowest one: those are 0.2 m thick. What hangs in the air is
 * wide, but it may be as thin as the way from one row to the next.
 */
export const ROWS = [
  [0.46, 11],
  [0.2, 2],
  [-0.05, 2],
  [-0.28, 2],
] as const
/** The fastest that the wheel can turn a car, in radians per second. This is a rule of the simulation. */
export const lock = (speed: number) => (min(max(abs(speed), 0.5) / 5, 1) * 2.3) / (1 + abs(speed) / 16)

/** Where the nose of a car points. */
export const ahead = (heading: number): Place => ({ x: -sin(heading), z: -cos(heading) })

/** A car that is so fast looks so far ahead, in metres. That is enough to stop. */
export const sees = (speed: number) => 2.5 + abs(speed) / 4 + speed ** 2 / 16

/**
 * From the end of the car to what is in its way, in metres. `backs`: it goes backwards. For `stays`, see `Ride.far`. `least`:
 * it looks at least so far, also when it is slow. `side`: from its middle to where its sides are, or a little more.
 */
export function roomFor(ride: Ride, backs = false, stays: Stays = false, least = 0, side = SIDE) {
  const { x, y, z, heading, speed, far } = ride
  const [pitch, roll] = backs ? [-ride.pitch, -ride.roll] : [ride.pitch, ride.roll]
  // Straight on, also in a bend: along the bend it would brake for every house at the corner. And not from the middle
  // of the car, or whatever stands beside it would keep it from going anywhere. On a ramp it looks along the ramp.
  const flat = ahead(backs ? heading + PI : heading)
  const start = (backs ? TAIL : NOSE) - INSIDE
  const way = { x: flat.x * cos(pitch), y: sin(pitch), z: flat.z * cos(pitch) }
  const most = max(least, sees(speed))
  let room = Number.POSITIVE_INFINITY
  for (const [low, steps] of ROWS)
    for (let i = 0; i <= steps; i++) {
      const by = side * ((2 * i) / steps - 1)
      const from = {
        x: x + way.x * start - flat.z * by,
        y: y - low + way.y * start + sin(roll) * by,
        z: z + way.z * start + flat.x * by,
      }
      room = min(room, far(from, way, min(most, room), stays))
    }
  return room - INSIDE
}

/** A street with a car on it, as the driver sees it. */
export interface Street {
  /** Which one, and which way along it. */
  id: string
  /** The way along it, north, west, south or east. */
  way: Place
  /** How far the car is to the right of the middle, in metres, and how far its nose points to the left, in radians. */
  right: number
  turned: number
  /** As far as this to the middle of the next crossing, and of the last one. */
  next: number
  last: number
  /** The side on which the city ends, so that no street leads there: -1 is the left one, and 0 is neither. */
  outside: -1 | 0 | 1
}

/**
 * Whether this line along the street is free, from so far behind the car to so far before it. It is that many metres to the
 * right of the middle. For `stays`, see `Ride.far`.
 */
export function clear(
  line: number,
  { way, right }: Pick<Street, 'way' | 'right'>,
  { x, y, z, far }: Ride,
  behind: number,
  before: number,
  stays: Stays = false,
) {
  const long = behind + before
  const [low, steps] = ROWS[0]
  for (let i = 0; i <= steps; i++) {
    const over = line - right + SIDE * ((2 * i) / steps - 1)
    const from = { x: x - way.x * behind - way.z * over, y: y - low, z: z - way.z * behind + way.x * over }
    if (far(from, { ...way, y: 0 }, long, stays) < long) return false
  }
  return true
}

/** Whether the middle of a car is in a crossing, or no farther than `before` metres before that. */
export function isCrossing({ next }: Street, { city }: Pick<Ride, 'city'>, before = 0) {
  const edge = city!.road / 2
  return next < edge + before || next > pitchOf(city!) - edge
}

/** None where there is no street, or where the car stands across it. `beside`: so many metres beside it count as well. */
export function streetFor(
  { x, z, heading, city }: Place & Pick<Ride, 'heading' | 'city'>,
  beside = 0,
): Street | undefined {
  if (!city?.blocks) return
  const quarter = round(heading / (PI / 2))
  const [ax, az] = [[0, -1] as const, [-1, 0] as const, [0, 1] as const, [1, 0] as const][((quarter % 4) + 4) % 4]
  const [along, across] = [x * ax + z * az, z * ax - x * az]
  const [half, end] = [city.blocks / 2, streetAt(city, city.blocks)]
  const number = clamp(round(across / pitchOf(city) + half), 0, city.blocks)
  const right = across - streetAt(city, number)
  if (abs(right) > city.road / 2 + beside || abs(along) > end + city.road / 2) return
  const next = streetAt(city, max(0, ceil(along / pitchOf(city) + half))) - along
  return {
    id: `${quarter & 3} ${number}`,
    way: { x: ax, z: az },
    right,
    turned: heading - quarter * (PI / 2),
    next,
    last: end - along,
    outside: number === 0 ? -1 : number === city.blocks ? 1 : 0,
  }
}
