/** Walking to a place that somebody has tapped. What a car does then is in alone.test.ts. */
import { describe, expect, it } from 'vitest'
import { Guide, late, type Spot } from '../../../web/src/input/guide.ts'
import { type Ride, streetFor } from '../../../web/src/input/ride.ts'

const { PI, hypot } = Math
const STEP = 1 / 60

const spot = (x: number, z: number, far = false): Spot => ({ x, y: 0, z, far })
/** A car that stands on level ground. */
const level: Ride = {
  x: 0,
  y: 0.85,
  z: 0,
  heading: 0,
  pitch: 0,
  roll: 0,
  speed: 0,
  far: () => Number.POSITIVE_INFINITY,
}

describe('on foot', () => {
  /** Somebody on a level field, who gets as far in a step as the simulation would let them. */
  function walker({ yaw = 0, wall = Number.NEGATIVE_INFINITY } = {}) {
    const guide = new Guide()
    const at = { x: 0, z: 0 }
    const told: { x: number; y: number; runs: boolean }[] = []
    return {
      guide,
      at,
      told,
      wait(seconds: number) {
        for (let t = 0; t < seconds; t += STEP) {
          const push = guide.walk(at, yaw)
          if (!push) continue
          told.push(push)
          const { x, y, runs } = push
          const v = (runs ? 9 : 5) * STEP
          at.x += (Math.cos(yaw) * x - Math.sin(yaw) * y) * v
          at.z = Math.max(wall, at.z - (Math.sin(yaw) * x + Math.cos(yaw) * y) * v)
        }
        return at
      },
    }
  }

  it('goes straight to the place, whichever way it looks, and stops there', () => {
    for (const yaw of [0, 1, PI, -2.5])
      for (const [x, z] of [
        [0, -8],
        [6, 3],
        [-4, 9],
      ]) {
        const w = walker({ yaw })
        w.guide.go(spot(x, z))
        const at = w.wait(6)
        expect(hypot(at.x - x, at.z - z)).toBeLessThan(0.6)
        expect(w.guide.goal).toBeUndefined()
      }
  })

  it('runs when it is far, and walks the last part of the way', () => {
    const w = walker()
    w.guide.go(spot(0, -30))
    w.wait(8)
    expect(w.told[0].runs).toBe(true)
    expect(w.told.at(-1)!.runs).toBe(false)
    const near = walker()
    near.guide.go(spot(0, -9))
    near.wait(4)
    expect(near.told.some(({ runs }) => runs)).toBe(false)
  })

  it('goes on in that direction when somebody taps the sky, until they stop it', () => {
    const w = walker()
    w.guide.go(spot(0, -1000, true))
    expect(w.wait(20).z).toBeLessThan(-100)
    expect(w.guide.goal).toBeDefined()
    w.guide.clear()
    const { z } = w.at
    expect(w.wait(1).z).toBe(z)
  })

  it('gives up at a wall', () => {
    const w = walker({ wall: -5 })
    w.guide.go(spot(0, -20))
    w.wait(4)
    expect(w.guide.goal).toBeUndefined()
  })

  it('says where it goes, for whoever looks that way', () => {
    const guide = new Guide()
    expect(guide.heading({ x: 0, z: 0 })).toBeUndefined()
    guide.go(spot(-5, 0))
    expect(guide.heading({ x: 0, z: 0 })).toBeCloseTo(PI / 2)
  })
})

describe('a car that turns off', () => {
  const plan = { blocks: 7, block: 62, road: 14 }
  /** It goes north on a street of a city, and the next crossing is at -38. */
  const ride = (more: Partial<Ride> = {}): Ride => ({ ...level, x: 40.38, speed: 9, city: plan, ...more })
  const turned = (side: -1 | 0 | 1, at = ride(), guide = new Guide()) => {
    guide.turn(side, at, streetFor(at)!)
    return guide
  }

  it('does so at the next crossing, or at the one after that when it is too late', () => {
    const at = (z: number, speed: number, side: -1 | 1) => turned(side, ride({ z, speed })).turning!.middle.z
    for (const side of [-1, 1] as const)
      for (const speed of [0, 9, 14, 24, 34]) {
        const least = late(speed, side, plan)
        expect(at(-38 + least + 0.1, speed, side)).toBeCloseTo(-38)
        expect(at(-38 + least - 0.1, speed, side)).toBeCloseTo(-114)
      }
    // The faster, the sooner, and the corner on the right comes sooner than that on the left.
    expect([9, 14, 24, 34].map(speed => late(speed, -1, plan))).toEqual(
      [4.12, 4.12, 18.62, 33.62].map(v => expect.closeTo(v)),
    )
    expect(late(9, 1, plan)).toBeCloseTo(8.88)
  })

  it('keeps this corner when somebody says the same side again, also while it is going round it', () => {
    const guide = turned(-1)
    const { turning } = guide
    turned(-1, ride({ z: -36, heading: 0.3 }), guide)
    expect(guide.turning).toBe(turning)
    turned(1, ride({ z: -36 }), guide)
    expect(guide.turning).toMatchObject({ side: 1, middle: { z: expect.closeTo(-114) } })
    turned(0, ride(), guide)
    expect(guide.turning).toBeUndefined()
  })

  it('stays on its street when the city ends on that side, and says so', () => {
    const outer = ride({ x: 268.38 })
    const guide = turned(1, outer)
    expect([guide.turning, guide.nowhere]).toEqual([undefined, true])
    turned(-1, outer, guide)
    expect([guide.turning?.side, guide.nowhere]).toEqual([-1, false])
    turned(1, outer, guide)
    turned(0, outer, guide)
    expect(guide.nowhere).toBe(false)
    turned(1, outer, guide).clear()
    expect(guide.nowhere).toBe(false)
  })

  it('forgets the corner when it has got into another street, pushed by a truck for example', () => {
    const guide = turned(1)
    guide.corner(ride({ x: 44 }))
    expect(guide.turning).toBeDefined()
    guide.corner(ride({ x: 116.38 }))
    expect(guide.turning).toBeUndefined()
  })
})

describe('a car on its way to a tapped place', () => {
  const at = (z: number): Ride => ({ ...level, z })

  it('is there when it can get no nearer: what they have tapped is a house, a tree or another car', () => {
    const guide = new Guide()
    guide.go(spot(0, -20))
    expect([guide.chase(at(-13), true), guide.chase(at(-15))]).toEqual([expect.any(Object), expect.any(Object)])
    expect([guide.chase(at(-14.5), true), guide.goal]).toEqual([undefined, undefined])
  })

  it('goes on forwards when something has pushed it so far back that the place lies before it', () => {
    const guide = new Guide()
    guide.go(spot(0, 7))
    expect(guide.chase(at(0))).toMatchObject({ backs: true })
    guide.chase(at(14))
    expect(guide.chase(at(14))).toMatchObject({ backs: false })
  })
})
