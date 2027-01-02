/** What the page finds out about the realm for whoever cannot look and drive at once, or taps where they want to go. */
import type * as THREE from 'three/webgpu'
import { clamp } from '../input/axes.ts'
import { GAP } from '../input/cruise.ts'
import { isCrossing, NOSE, ahead as nose, SIDE, type Stays, streetFor } from '../input/ride.ts'
import { laneOf } from '../shared/city-plan.ts'
import type { Car } from './cars.ts'
import type { Session } from './session.ts'

type There = Pick<Session, 'client' | 'afoot' | 'taken' | 'left' | 'position' | 'driving'> & {
  realm: Pick<Session['realm'], 'terrain' | 'city'>
  objects: Pick<Session['objects'], 'things' | 'cars'>
}
interface Flat {
  x: number
  z: number
}
type High = Flat & { y: number }

/** A car pushes these aside. */
const LOOSE = new Set(['crate', 'ball'])
/** So many of them one behind the other. Whatever comes after that is far enough away. */
const MOST = 8
/** What faces up more than this is a ramp or a hill, and a car drives up. */
const SLOPE = 0.5
/** So far inside the square of its ground a realm ends, at a wall that nobody sees, in metres. */
const EDGE = 0.5
/** A car does not stop at the very place where it wants to, in metres. */
const ALMOST = 1
/** Half as wide as a person, with a little room, and how much higher or lower they can stand, in metres. */
const [WIDE, HIGH] = [0.5, 2]
/** The way over hills is looked at in pieces. The first is so long, in metres, and what is farther away needs less care. */
const [PIECE, LONGER] = [3, 0.2]
/** Two of them are one when the ground between them is no farther from it than this, in metres. */
const EVEN = 0.1
/** So far above the ground that goes, at least and at most. A car farther up than the last one is on a ramp or a bridge. */
const [LOW, TOP, OFF] = [0.4, 1.15, 1.2]
/** So far a tap on the picture finds the place that it means, in metres. Beyond that it is only a direction. */
const SEES = 90
/** Whoever drives stops no farther than this before what is in their way, in metres. */
const WAITS = 2.5
/** Where they turn off they look along their bend, and so as much farther to each side. */
const BENDS = 2.5
/** Hardly anybody waits at a crossing for longer than this, in seconds. Red lights are over sooner. */
const LONG = 20
/** Somebody else has parked if they stand so many metres beside the middle of a lane, not always close to the kerb, for so long. */
const [PARKED, RESTS] = [1.5, 1]
/** A tap on a wall means the ground before it: so far before it, and no farther down than this. */
const [BEFORE, DOWN] = [0.35, 40]

/** Whether that car stands there only because this one is in its way. The traffic looks ahead like that: see `reach` in car.rs. */
function waits({ position, driving, realm }: There, car: Car) {
  if (!driving || !car.stood) return false
  const [heading, { x, z }] = [car.heading(), car.group.position]
  const [way, dx, dz] = [nose(heading), position.x - x, position.z - z]
  const turned = driving.heading - heading
  const [s, c] = [Math.abs(Math.sin(turned)), Math.abs(Math.cos(turned))]
  const [along, across] = [dx * way.x + dz * way.z, Math.abs(dx * way.z - dz * way.x)]
  const street = streetFor({ x, z, heading, city: realm.city })
  const beside = street && isCrossing(street, realm) ? BENDS : 0
  return along > 0 && along < NOSE + WAITS + NOSE * c + SIDE * s && across < SIDE + NOSE * s + SIDE * c + beside
}

/** Whether somebody drives it: it is one of the traffic, or there is a player at its wheel. */
function isDriven(there: There, id: string, car: Car) {
  // Those that stand parked at the kerbs of a city have the numbers after these.
  const number = Number(/^traffic(\d+)$/.exec(id)?.[1] ?? Number.NaN)
  return (number < (there.realm.city?.cars ?? 0) && !there.left.has(car)) || there.taken(car).has(0)
}

/** Whether somebody has parked that car at one of the kerbs of a street. */
function isParked(car: Car, { city }: There['realm']) {
  if (car.stood <= RESTS) return false
  const { x, z } = car.group.position
  const street = streetFor({ x, z, heading: car.heading(), city })
  return !!street && !isCrossing(street, { city }) && Math.abs(street.right) > laneOf(city!) + PARKED
}

/** Whether this is a car that will drive away before long. For `empty` it is enough that somebody could do so. */
function goes(there: There, id: string, stays: Stays) {
  const car = there.objects.cars.get(id)
  if (!car || !isDriven(there, id, car)) return false
  if (stays === 'empty') return true
  if (isParked(car, there.realm)) return false
  if (stays === 'parked') return true
  // Two that wait for each other would stand there for ever, unless one of them makes room.
  return waits(there, car) ? stays === 'then' : car.stood <= LONG
}

/** How far it is to the edge of the realm, which a ray that looks for things goes through. */
function toEdge({ size }: { size: number }, from: Flat, way: Flat) {
  const end = size / 2 - EDGE
  const each = (['x', 'z'] as const).map(a => (way[a] ? (Math.sign(way[a]) * end - from[a]) / way[a] : Infinity))
  return Math.max(0, Math.min(...each))
}

/** Whether a car that stands before something stands before that edge. Nobody sees it, so somebody has to say it. */
export function atEdge({ position, driving, realm }: Pick<Session, 'position' | 'driving'> & Pick<There, 'realm'>) {
  if (!driving) return false
  const { x, z } = position
  const way = nose(driving.heading)
  // At a slant one corner of its nose gets there first.
  const rooms = [-SIDE, SIDE].map(by => toEdge(realm.terrain, { x: x - way.z * by, z: z + way.x * by }, way))
  return Math.min(...rooms) < NOSE + GAP + ALMOST
}

const between = (a: High, b: High) => Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)

/**
 * The way of a car that goes on so far, as points: up and down with the ground. One that is not on it, `lift` metres above
 * it, goes straight on.
 */
function ahead({ client }: There, from: High, way: High, most: number, lift: number) {
  const points: High[] = [from]
  for (let far = 0; far < most; ) {
    far = lift > OFF ? most : Math.min(most, far + PIECE + far * LONGER)
    const next = { x: from.x + way.x * far, y: from.y + way.y * far, z: from.z + way.z * far }
    if (lift <= OFF) next.y = client.height_at(next.x, next.z) + clamp(lift, LOW, TOP)
    const [before, last] = points.slice(-2)
    if (last) {
      const part = between(before, last) / (between(before, last) + between(last, next))
      if (Math.abs(before.y + (next.y - before.y) * part - last.y) < EVEN) points.pop()
    }
    points.push(next)
  }
  return points
}

/**
 * Metres from a point to the next thing in this direction that would stop a car, or infinity. Up and down a hill it is as
 * far as on a map, because that is what speeds are, too. See `Ride` in input/ride.ts.
 */
export function room(there: There, from: High, to: High, most: number, stays: Stays = false) {
  const { client, objects, afoot, realm } = there
  const flat = Math.hypot(to.x, to.z)
  const way = { x: to.x / flat, y: to.y / flat, z: to.z / flat }
  const edge = toEdge(realm.terrain, from, way)
  let free = edge < most ? edge : Number.POSITIVE_INFINITY
  const lift = from.y - client.height_at(from.x, from.z)
  // The ground and what is on it know nothing of the other players. The people of a city step aside by themselves.
  if (!stays)
    for (const { x, y, z } of afoot) {
      const [dx, dz] = [x - from.x, z - from.z]
      const along = dx * way.x + dz * way.z
      if (along <= 0 || along >= most || Math.abs(dx * way.z - dz * way.x) >= WIDE) continue
      const level = lift > OFF ? from.y + way.y * along : client.height_at(x, z) + lift
      if (Math.abs(y - level) < HIGH) free = Math.min(free, along - WIDE)
    }
  const past: string[] = []
  const [first, ...more] = ahead(there, from, way, Math.min(most, free), lift)
  let [at, gone] = [first, 0]
  for (const next of more) {
    const [x, y, z] = [next.x - at.x, next.y - at.y, next.z - at.z]
    const [long, short] = [Math.hypot(x, y, z), Math.hypot(x, z)]
    while (past.length < MOST) {
      const found = client.strike(at.x, at.y, at.z, x, y, z, long, past)
      if (!found) break
      const [far, , up, , id]: [number, number, number, number, string] = JSON.parse(found)
      if (LOOSE.has(objects.things.get(id)?.kind ?? '') || (stays && goes(there, id, stays))) past.push(id)
      // The ground itself is in no car's way, unless it is as good as a wall.
      else if (Math.abs(up) > SLOPE && !id) break
      // What comes after a ramp nobody can say from here: a car goes up, and this would go on inside of it.
      else return up > SLOPE || (gone && !far) ? free : Math.min(free, gone + (far * short) / long)
    }
    gone += short
    at = next
  }
  return Math.max(0, free)
}

/** What somebody sees who looks this way: the place, or only a direction when there is nothing, or nothing near enough. */
export function spotAt({ client }: Pick<Session, 'client'>, from: THREE.Vector3, way: THREE.Vector3) {
  const [far, nx, ny, nz] = client.ray(from.x, from.y, from.z, way.x, way.y, way.z, SEES)
  if (far === undefined) {
    const k = 1000 / (Math.hypot(way.x, way.z) || 1)
    return { x: from.x + way.x * k, y: from.y, z: from.z + way.z * k, far: true }
  }
  const at = { x: from.x + way.x * far, y: from.y + way.y * far, z: from.z + way.z * far, far: false }
  if (ny > SLOPE) return at
  const [x, z] = [at.x + nx * BEFORE, at.z + nz * BEFORE]
  const [down = 0] = client.ray(x, at.y, z, 0, -1, 0, DOWN)
  return { ...at, x, y: at.y - down, z }
}
