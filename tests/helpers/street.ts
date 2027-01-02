/** A street of a city with something in it, and a car there with one hand at its wheel, in the real simulation. */
import { afterEach, expect } from 'vitest'
import { type Ride, streetFor } from '../../web/src/input/ride.ts'
import type { Moves } from '../../web/src/input/settings.ts'
import { hand as drives, type Hand, LANE, STEP } from './hand.ts'
import { city, type Driver } from './ride.ts'
import { dice, shaking, thumbs } from './thumbs.ts'

const { abs, hypot, max } = Math
/** The lane that leads north, the one beside it, and where cars are parked. */
export const [LEFT, RIGHT, KERB] = [38 - LANE, 38 + LANE, 43.6]

const games: Driver[] = []
afterEach(() => {
  for (const game of games.splice(0)) game.free()
})
export const kept = (game: Driver) => {
  games.push(game)
  return game
}
export const hand = (game: Driver, moves: Moves, helps?: boolean, keeps?: boolean) =>
  drives(kept(game), moves, helps, keeps)
/** The thumb rests on the stick for so long, and trembles. */
export function rests(c: Hand, seconds: number, seed: number) {
  const at = shaking(thumbs.trembling, dice(seed))
  c.wait(seconds, () => {
    const { x, y } = at()
    // Like any stick it has no effect in the first part of its way.
    const far = hypot(x, y)
    const by = far > 0.1 ? (far - 0.1) / 0.9 / far : 0
    c.push(x * by, y * by)
  })
  c.push(0, 0)
}

/** They stand in that lane, or beside it. */
export const car = ({ x = RIGHT, z = 0, turned = 0 } = {}) => ({
  id: `car${z}`.replace('-', 'before').replace('.', 'and'),
  kind: 'car',
  pos: [x, 0, z],
  rot: [0, turned, 0],
})
/** As thin as a lamp. */
export const post = (x: number, z = 0) => ({
  id: `post${x}`,
  kind: 'cylinder',
  pos: [x, 2, z],
  size: [0.2, 4, 0.2],
})
export const wall = (wide: number, { x = RIGHT, z = 0 } = {}) => ({
  id: `wall${x}${z}`,
  kind: 'box',
  pos: [x, 1, z],
  size: [wide, 2, 0.6],
})
export const north = (more: object[], { z = 24, heading = 0, ...how } = {}) =>
  city({ x: RIGHT, z, heading }, { more, ...how })

/** Somebody has said Go, and the car stands before that thing. */
export function before(more: object[], moves: Moves = 'arrows', how = {}) {
  const c = hand(north(more, how), moves)
  c.alone.cruise.go()
  for (let i = 0; i < 900 && c.alone.cruise.waits < 60; i++) c.wait(STEP)
  expect(c.alone.offers).toBe(true)
  return c
}

/** A car between two others. The nose is 2.35 metres before the middle of each, and the back 1.95 metres behind it. */
export const between = (front: number, behind: number, moves: Moves, { x = RIGHT, more = [] as object[] } = {}) => {
  const others = [car({ x, z: 12 - 2.35 - front - 1.95 }), car({ x, z: 12 + 1.95 + behind + 2.35 })]
  const c = hand(north([...others, ...more], { z: 12 }), moves)
  c.alone.cruise.go()
  c.wait(2.5)
  return c
}

/** Drives on, and says how much speed the car has lost at most in one step. The brakes take less than half a metre per second. */
export function bump(c: Hand, seconds: number, each = () => {}) {
  let [last, most] = [c.game.ride.speed, 0]
  c.wait(seconds, () => {
    const { speed } = c.game.ride
    most = max(most, abs(last - speed))
    last = speed
    each()
  })
  return most
}
/** Drives on, and says how often it has gone back in that time, and how far at most, in metres. */
export function goes(c: Hand, seconds: number, each = () => {}) {
  const { z } = c.game.ride
  let [often, far, was] = [0, 0, false]
  c.wait(seconds, () => {
    each()
    const back = c.alone.cruise.keep < 0
    if (back && !was) often++
    was = back
    far = max(far, c.game.ride.z - z)
  })
  return { often, far }
}
export const right = ({ game }: Hand) => streetFor(game.ride)!.right
/** From now on the car sees what this makes of it, also of what another one has made. */
export function sees({ game }: Hand, changed: (now: Ride) => Ride) {
  const before = Object.getOwnPropertyDescriptor(game, 'ride')?.get
  const ride = before ?? (() => Reflect.get(Object.getPrototypeOf(game), 'ride', game) as Ride)
  Object.defineProperty(game, 'ride', { get: () => changed(ride()), configurable: true })
}
/** From now on it sees only what stands there. */
export const leave = ({ game }: Hand) => Reflect.deleteProperty(game, 'ride')
/** Somebody is in that lane, with their nose to the car: so far north as this says. They wait for it, unless they drive just now. */
export const faces = (c: Hand, lane: number, front: () => number, moves = () => false) =>
  sees(c, now => ({
    ...now,
    far(from, way, most, stays) {
      const free = now.far(from, way, most, stays)
      // While they drive they wait for nobody. And those who wait for the car would be gone once it goes away.
      if (stays === 'empty' || stays === 'then' || (stays && moves())) return free
      // The way to the near and the far side of their car, across the street and along it.
      const [x, z] = [
        [lane - 1.03, lane + 1.03, from.x, way.x],
        [front() - 4.3, front(), from.z, way.z],
      ].map(([a, b, at, by]) => [(a - at) / (by || 1e-9), (b - at) / (by || 1e-9)].sort((p, q) => p - q))
      const [enters, leaves] = [max(x[0], z[0]), Math.min(x[1], z[1])]
      return enters < leaves && leaves > 0 && enters < most ? Math.min(free, max(enters, 0)) : free
    },
  }))
/**
 * Somebody in the other lane, or in this one, stands nose to nose with the car, so many metres away. As long as it is in their
 * way they come after it when it drives back, a little later, until there is only a good metre left. Gives the function that
 * lets them do so for one step.
 */
export function follows(c: Hand, gap = 1.3, lane = LEFT) {
  let [front, comes] = [c.game.ride.z - 2.35 - gap, false]
  faces(
    c,
    lane,
    () => front,
    () => comes,
  )
  return () => {
    const { x, z } = c.game.ride
    comes = abs(x - lane) < 2.1 && z - 2.35 - front > (comes ? 1.4 : 2.3)
    if (comes) front += 2 * STEP
  }
}
/** Somebody comes the other way, twenty metres ahead, or from behind in the same lane, for as long as this says so. */
export const meeting = (c: Hand, comes: () => boolean, behind = false) =>
  sees(c, now => ({
    ...now,
    far(from, way, most, stays) {
      const free = now.far(from, way, most, stays)
      const there = behind ? abs(from.x - RIGHT) < 1 && way.z > 0 : from.x < 37 && way.z < 0
      return !stays && comes() && there ? Math.min(20, free) : free
    },
  }))
