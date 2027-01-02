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

  it('does so where it is when it still has to get out of a crossing, however late that would be', () => {
    for (const side of [-1, 1] as const)
      for (const z of [-30, -36, -39, -44]) {
        const guide = new Guide()
        const at = ride({ z, speed: -2 })
        guide.turn(side, at, streetFor(at)!, true)
        expect([z, guide.turning!.middle.z]).toEqual([z, expect.closeTo(-38)])
      }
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

  describe('and has to get past something before that', () => {
    /** It is so near the crossing by now that the corner has to wait. */
    const waits = (side: -1 | 1, z = -24) => {
      const at = ride({ z })
      const guide = turned(side, at)
      guide.corner(at)
      guide.waits()
      return guide
    }
    /** The car is past that, and looks where it can still turn off. */
    const goesOn = (guide: Guide, more: Partial<Ride>) => {
      const at = ride({ speed: 3, ...more })
      guide.goesOn(at, streetFor(at))
      return guide.turning
    }

    it('still means a corner that is far away, and keeps one that is near for afterwards', () => {
      for (const side of [-1, 1] as const) {
        const far = waits(side, 20)
        expect([far.turning?.side, far.after]).toEqual([side, undefined])
        const near = waits(side)
        expect([near.turning, near.after?.side, near.bends]).toEqual([undefined, side, false])
        // It may need more than one go.
        near.waits()
        expect(near.after?.side).toBe(side)
        expect(goesOn(near, { z: -30 })).toMatchObject({ side, middle: { z: expect.closeTo(-38) } })
        expect(near.after).toBeUndefined()
        // It has got past it, and does not look for that again.
        expect(goesOn(near, { z: -60 })).toMatchObject({ middle: { z: expect.closeTo(-38) } })
      }
    })

    it('turns off there as long as it can, and it can for longer than somebody at full speed', () => {
      for (const side of [-1, 1] as const) {
        const least = 2.5 + side * 2.38
        expect(least).toBeLessThan(late(9, side, plan))
        for (const [by, middle] of [
          [0.1, -38],
          [-0.1, -114],
        ] as const)
          expect(goesOn(waits(side), { z: -38 + least + by })).toMatchObject({ middle: { z: expect.closeTo(middle) } })
      }
    })

    it('takes the next one when something stays in the way round this one, but not when it will drive on', () => {
      for (const side of [-1, 1] as const)
        for (const [metres, stays, middle] of [
          [4, true, -114],
          [4, false, -38],
          // That is behind the crossing, where the car only comes to stand before it.
          [12, true, -38],
        ] as const) {
          // It stands in the lane of the other street.
          const far: Ride['far'] = (from, way, most, only) =>
            (stays || !only) && way.x * side > 0.5 && Math.sign(from.z + 38) === side ? Math.min(metres, most) : most
          const found = goesOn(waits(side), { z: -32, far })
          expect([side, metres, stays, found?.middle.z]).toEqual([side, metres, stays, expect.closeTo(middle)])
        }
    })

    it('forgets it in another street, and when somebody has said something else meanwhile', () => {
      const others: [string, (guide: Guide) => unknown][] = [
        ['it has turned off on its way', guide => goesOn(guide, { x: 52, z: -40.38, heading: -PI / 2 })],
        ['straight on', guide => guide.turn(0, ride(), streetFor(ride())!)],
        ['a place', guide => guide.go(spot(0, -80))],
        ['it stops', guide => guide.clear()],
      ]
      for (const [name, does] of others) {
        const guide = waits(-1)
        does(guide)
        expect([name, guide.after, goesOn(guide, { z: -30 })]).toEqual([name, undefined, undefined])
      }
      const other = waits(-1)
      turned(1, ride({ z: -20 }), other)
      expect([other.after, other.turning?.side]).toEqual([undefined, 1])
    })

    it('waits until it is on a street again', () => {
      const guide = waits(1)
      guide.goesOn(ride({ z: -30 }))
      expect([guide.turning, guide.after?.side]).toEqual([undefined, 1])
    })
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
