/**
 * The way past something that stands in the street, for a car that holds its lane by itself: see lane.ts. It is a line along
 * the street on which nothing stands, and no farther to the side than it has to be. So a car that comes the other way can
 * most often go on beside it.
 */
import { laneOf } from '../shared/city-plan.ts'
import { ahead, NOSE, type Ride, ROWS, roomFor, SIDE, type Street } from './ride.ts'

/** To each side of its line a car needs so much room, and it looks for that in steps like this, in metres. */
const [WIDE, FINE] = [1.2, 0.2]
/** The line is free up to so many metres behind the thing. */
const BEYOND = 10
/** What stands no farther ahead than this, in metres, is something to get past. And so near before it a car has stopped. */
const [ROUND, RIGHT] = [15, 4]
/** The last crossing: so far before its middle, in metres, a car has got past things and goes round the corner. */
export const ENDS = 1
/** Up to so many metres before its nose, a car turns away from a thing as sharply as it can. And this near is right beside it. */
const [CLOSE, FLANK] = [1.5, 0.2]
/** Before a car can turn away from something, there have to be so many metres between them. */
export const TURNS = 3
/**
 * Those who come the other way go on when their line and that of the car are so many metres apart. It looks so far for them,
 * and only half as far when it has waited for long: they see it as well, and those who are not near can stop.
 */
const [APART, COMES] = [2.7, 60]
/** So many metres beside its lane a car stands parked at the kerb. Before it drives off it looks back so far. */
const [KERB, BACK] = [2, 25]

const { abs, max, min } = Math

/** A way past something: on which side of that, and its line in metres to the right of the middle of the street. */
export interface Past {
  side: -1 | 1
  line: number
}

/** From the middle of the car to what stands so far to its right, along the street or back along it. */
function along({ way }: Street, { x, y, z, far }: Ride, by: number, most: number, stays: boolean, back = 1) {
  const from = { x: x - way.z * by, y: y - ROWS[0][0], z: z + way.x * by }
  return far(from, { x: way.x * back, y: 0, z: way.z * back }, most, stays)
}

/**
 * Whether something stands before the car that will not go away by itself, and nearer than the next crossing. For a car that
 * `halts` before it that may also be in the crossing: from there nobody can turn into the other street any more.
 */
export function stands(ride: Ride, { next, last }: Street, halts = false) {
  // From the middle of the last crossing on, the only way past it is round the corner.
  if (last <= ENDS) return false
  const most = max(min(ROUND, next - ride.city!.road / 2), halts ? RIGHT : 0)
  return most > 0 && roomFor(ride, false, true, most) <= most
}

/** The line of such a way. Nothing where there is no room on that side. */
export function lineBeside(side: -1 | 1, street: Street, ride: Ride): number | undefined {
  const most = min(roomFor(ride, false, true, ROUND), ROUND) + NOSE + BEYOND
  const { right } = street
  const [edge, lane] = [ride.city!.road / 2, laneOf(ride.city!)]
  let free = 0
  // From the near side of the car outwards, until there is a gap as wide as a car. A car beside the street comes back to it.
  const start = side < 0 ? min(right + WIDE, edge) : max(right - WIDE, -edge)
  for (let at = start; abs(at) <= edge; at += FINE * side) {
    free = along(street, ride, at - right, most, true) < most ? 0 : free + 1
    const line = at - WIDE * side
    // Whoever comes from the kerb and goes to the left wants to be in the lane, and not beside it.
    if ((free - 1) * FINE > 2 * WIDE - FINE / 2 && (side > 0 || line < lane + FINE)) return line
  }
}

/**
 * From the nose of the car along the street to whatever stands between its side and the far side of that way, in metres.
 * Below 0 it is beside the car, which then cannot turn to that side.
 */
export function roomBeside({ side, line }: Past, street: Street, ride: Ride, most = TURNS) {
  const { right } = street
  let room = Number.POSITIVE_INFINITY
  for (let at = right + SIDE * side; (line + SIDE * side - at) * side > 0; at += FINE * side)
    room = min(room, along(street, ride, at - right, most + NOSE, true))
  return room - NOSE
}

/**
 * Whether the thing is still right before that half of the nose on whose side it is, for a car that turns to the other one.
 * What is beyond its way past, such as a lamp at the kerb, is something else.
 */
export function isBefore({ side, line }: Past, street: Street, { x, y, z, heading, far }: Ride) {
  const [way, road] = [ahead(heading), street.way]
  for (let by = WIDE; by > -FINE / 2; by -= FINE) {
    const r = -side * by
    const [dx, dz] = [way.x * NOSE - way.z * r, way.z * NOSE + way.x * r]
    const free = far({ x: x + dx, y: y - ROWS[0][0], z: z + dz }, { ...way, y: 0 }, CLOSE, true)
    if (free >= CLOSE) continue
    const right = street.right - road.z * (dx + way.x * free) + road.x * (dz + way.z * free)
    if ((line - right) * side > 0) return true
  }
  return false
}

/** Whether the thing is right beside the front half of the car. Turning back towards it would touch it. */
export function isBeside({ x, y, z, heading, far }: Ride, side: -1 | 1) {
  const [way, r] = [ahead(heading), -side * (SIDE + FLANK)]
  return far({ x: x - way.z * r, y: y - ROWS[0][0], z: z + way.x * r }, { ...way, y: 0 }, NOSE, true) < NOSE
}

/** Whether the car stands parked at the kerb. */
export const parked = ({ right }: Street, { city }: Ride) => right > laneOf(city!) + KERB

/**
 * Whether somebody comes the other way who would meet the car on that line, or from behind when it leaves its place at the
 * kerb. `late`: it has waited for long.
 */
export function meets(line: number, street: Street, ride: Ride, late = false) {
  const lane = laneOf(ride.city!)
  const comes = (on: number, most: number, back: 1 | -1) => {
    const near = along(street, ride, on - street.right, most, false, back)
    return near < most && near < along(street, ride, on - street.right, most, true, back) - 1
  }
  return (
    (line + lane <= APART && comes(-lane, late ? COMES / 2 : COMES, 1)) ||
    (parked(street, ride) && comes(lane, BACK, -1))
  )
}
