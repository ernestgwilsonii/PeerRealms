/** One hand at the wheel, in the real simulation: with a stick, with arrows and with nothing but taps. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { roomFor, streetFor } from '../../../web/src/input/ride.ts'
import type { Moves } from '../../../web/src/input/settings.ts'
import { root } from '../../helpers/core.ts'
import { hand as drives, type Hand, LANE, STEP } from '../../helpers/hand.ts'
import { type At, city, type Driver, field } from '../../helpers/ride.ts'

const { PI, abs, hypot } = Math
const games: Driver[] = []
afterEach(() => {
  for (const game of games.splice(0)) game.free()
})

const hand = (game: Driver, ...how: [Moves, boolean?]) => {
  games.push(game)
  return drives(game, ...how)
}

describe('a car in the open, for whoever only taps', () => {
  const drive = (at: At = { x: 0, z: 0, heading: 0 }) => hand(field(at), 'tap')

  it.each([
    [0, -20],
    [6, -12],
    [-15, -4],
    [18, 6],
    [3, 25],
    [0, 6],
    [-4, 5],
    [4, 0],
    [-3, -1],
  ])('drives to a place at %d, %d and stops there', (x, z) => {
    const c = drive()
    c.tap(x, z)
    const at = c.wait(16)
    expect(hypot(at.x - x, at.z - z)).toBeLessThan(3.2)
    expect(at.speed).toBeCloseTo(0)
    expect(c.alone.cruise.rolls).toBe(false)
  })

  it('goes backwards to what is right behind it', () => {
    const c = drive()
    c.tap(0, 7)
    const { heading, z } = c.wait(6)
    expect(z).toBeGreaterThan(4)
    expect(abs(heading)).toBeLessThan(0.4)
  })

  it('goes forwards again when something pushes the car back beyond that place', () => {
    const c = drive()
    const after = (z: number) => {
      const usual = { push: { x: 0, y: 0 }, brake: 0, handbrake: false, keeps: true }
      c.alone.drive(usual, { ...c.game.ride, z }, { moves: 'tap', helps: true })
      return c.alone.cruise.keep
    }
    c.tap(0, 7)
    expect(after(0)).toBeLessThan(0)
    after(14)
    expect(after(14)).toBeGreaterThan(0)
  })

  it('drives on in a direction until somebody stops it', () => {
    const c = drive()
    c.tap(1000, 0, { far: true })
    const { heading, speed, x } = c.wait(8)
    expect(heading).toBeCloseTo(-PI / 2, 1)
    expect(speed).toBeGreaterThan(8)
    expect(x).toBeGreaterThan(30)
    c.alone.cruise.flip()
    expect(c.wait(2).speed).toBeCloseTo(0)
    expect(c.alone.guide.goal).toBeUndefined()
    // Go goes straight on, and no longer to that place.
    c.alone.cruise.flip()
    expect(c.wait(4).heading).toBeCloseTo(heading, 1)
  })

  it('stops for whoever wants to get out on the way there, and does not forget it', () => {
    const c = drive()
    c.tap(0, -40)
    expect(c.wait(3).speed).toBeGreaterThan(5)
    c.alone.cruise.leave()
    const { speed, z } = c.wait(3)
    expect(speed).toBeCloseTo(0)
    expect(z).toBeGreaterThan(-35)
    expect(c.alone.cruise.leaves).toBe(true)
  })

  it.each([
    ['a house', { kind: 'box', pos: [0, 1.5, -20.5], size: [6, 3, 1] }, -19.65],
    ['a tree', { kind: 'cylinder', pos: [0, 3, -20], size: [0.5, 6, 0.5] }, -19.4],
    ['a parked car', { kind: 'car', pos: [0, 0, -22], rot: [0, 0, 0] }, -22],
  ])('is there when it cannot get any nearer to %s', (_, thing, z) => {
    const c = hand(field({ x: 0, z: 0, heading: 0 }, [{ id: 'thing', ...thing }]), 'tap')
    c.tap(0, z)
    c.wait(10)
    // No ring stays there, and the button says Go again.
    expect([c.alone.guide.goal, c.alone.cruise.rolls]).toEqual([undefined, false])
    expect(abs(c.game.ride.z - z)).toBeLessThan(5.6)
  })

  it('gives up the place for whoever presses Back, and does not go there again', () => {
    const house = { id: 'house', kind: 'box', pos: [0, 1.5, -12], size: [6, 3, 1] }
    const c = hand(field({ x: 0, z: 0, heading: 0 }, [house]), 'tap')
    c.tap(0, -1000, { far: true })
    const { z } = c.wait(5)
    c.alone.back()
    expect(c.wait(3).z).toBeGreaterThan(z + 4)
    expect([c.alone.guide.goal, c.alone.cruise.backs]).toEqual([undefined, true])
  })

  it('stays where it is when somebody taps their own car, and stops there', () => {
    const c = drive()
    c.tap(0.5, -1)
    expect(hypot(c.wait(4).x, c.game.ride.z)).toBeLessThan(0.2)
    c.tap(0, -200)
    c.wait(4)
    const { x, z } = c.game.ride
    c.tap(x, z - 1)
    const at = c.wait(4)
    expect([at.speed, c.alone.cruise.rolls]).toEqual([expect.closeTo(0), false])
    expect(z - at.z).toBeLessThan(8)
  })

  it.each([0.2, 0.6, 1, 1.5])(
    'finishes half a turn first, and then drives to a place tapped after %d seconds',
    after => {
      const wall = { id: 'wall', kind: 'box', pos: [0, 1, -8], size: [14, 2, 0.6] }
      for (const [x, z, far] of [
        [0, 30, false],
        [-16, 0, false],
        [0, -60, true],
      ] as const) {
        const c = hand(field({ x: 0, z: 0, heading: 0 }, [wall]), 'tap')
        c.alone.cruise.go()
        c.wait(4)
        c.round()
        c.wait(after)
        c.tap(x, z, { far })
        let [changes, was] = [0, c.alone.cruise.keep < 0]
        c.wait(12, () => {
          const backs = c.alone.cruise.keep < 0
          changes += +(backs !== was)
          was = backs
        })
        // Back for its room and ahead again, but it does not shake on the spot.
        expect(changes).toBeLessThan(5)
        expect(hypot(c.game.ride.x - x, c.game.ride.z - z)).toBeLessThan(4)
      }
    },
  )

  it('takes another place on the way there', () => {
    const c = drive()
    c.tap(0, -60)
    c.wait(3)
    c.tap(20, -30)
    const at = c.wait(12)
    expect(hypot(at.x - 20, at.z + 30)).toBeLessThan(3.2)
  })
})

describe('a car in a city, for whoever only taps', () => {
  it.each([
    ['left', -0.3, -1],
    ['right', 0.3, 1],
  ])('turns off to the %s at the next crossing, into the right lane, and never leaves the street', (_, aside, way) => {
    const c = hand(city({ x: 40.38, z: 20, heading: 0 }), 'tap')
    c.turn(aside)
    let off = 0
    let wide = 0
    const watch = () => {
      const street = streetFor(c.game.ride)
      off += +!street
      // Round the corner, and not far beyond the lane.
      if (street?.way.x && abs(street.turned) < 0.2) wide = Math.max(wide, abs(street.right - LANE))
    }
    c.wait(14, watch)
    expect(wide).toBeLessThan(1.7)
    const street = streetFor(c.game.ride)!
    expect(street.way.x).toBe(way)
    expect(street.right).toBeCloseTo(LANE, 0)
    expect(c.alone.guide.turning).toBeUndefined()
    // Straight on from there, until the next tap.
    expect(abs(c.wait(6, watch).heading + (way * PI) / 2)).toBeLessThan(0.1)
    expect(off).toBe(0)
  })

  it('knows where the crossing is, wherever the car is in the street', () => {
    for (const x of [35, 38, 41]) {
      const c = hand(city({ x, z: 20, heading: 0 }), 'tap')
      c.turn(0.4)
      const { middle, way } = c.alone.guide.turning!
      expect([middle.x, middle.z, way.z]).toEqual([expect.closeTo(38), expect.closeTo(-38), -1])
    }
  })

  it.each([
    ['at once', () => {}],
    ['after Stop', (c: Hand) => c.alone.roll()],
  ])('gets past something in its lane: Back, and then a tap beside it is a place, %s', (_, before) => {
    const wall = { id: 'wall', kind: 'box', pos: [40.4, 1, -4], size: [2.4, 2, 3] }
    const c = hand(city({ x: 40.38, z: 20, heading: 0 }, { more: [wall] }), 'tap')
    c.turn(0)
    expect(c.wait(8).z).toBeGreaterThan(-1)
    expect(c.alone.cruise.waits).toBeGreaterThan(120)
    c.alone.back()
    c.wait(4)
    before(c)
    c.wait(1)
    c.tap(35.6, -8)
    expect(c.alone.guide.goal).toBeDefined()
    let nearest = Number.POSITIVE_INFINITY
    c.wait(8, () => {
      const { x, z } = c.game.ride
      nearest = Math.min(nearest, hypot(x - 35.6, z + 8))
    })
    expect(nearest).toBeLessThan(3.2)
    // It was only to get past that. So the car goes on, soon in its own lane, and a tap is a side of the picture again.
    c.wait(6)
    expect(c.game.ride.speed).toBeGreaterThan(8)
    expect(streetFor(c.game.ride)!.right).toBeCloseTo(LANE, 0)
    c.turn(0.4)
    expect(c.alone.guide.turning).toBeDefined()
  })

  it('waits for the crossing after the next when that is too near', () => {
    const c = hand(city({ x: 40.38, z: -31, heading: 0 }), 'tap')
    c.turn(0.4)
    expect(c.wait(6).z).toBeLessThan(-45)
    c.wait(12)
    expect(streetFor(c.game.ride)!.way.x).toBe(1)
    expect(c.game.ride.z).toBeLessThan(-100)
  })

  it.each([
    [-0.4, [9, 6, 3, 1]],
    [0.4, [9, 7, 5]],
  ])('keeps the corner when somebody taps twice on the same side: %d', (aside, all) => {
    for (const near of all) {
      const c = hand(city({ x: 40.38, z: 20, heading: 0 }), 'tap')
      c.turn(aside)
      c.until(near)
      c.turn(aside)
      c.wait(4)
      const { way, right } = streetFor(c.game.ride)!
      expect([way.x, right]).toEqual([Math.sign(aside), expect.closeTo(LANE, 0)])
      // This crossing, and not the next one.
      expect(c.game.ride.z).toBeGreaterThan(-45)
    }
  })

  it.each([-0.4, 0, 0.4])('drives on when somebody taps a side while it is on its way to a place: %d', aside => {
    // It stands across the street, so the first tap is a place.
    const c = hand(city({ x: 40, z: 12, heading: PI / 2 }), 'tap')
    c.tap(38, -22)
    expect(c.alone.guide.goal).toBeDefined()
    while (!streetFor(c.game.ride)) c.wait(STEP)
    c.wait(0.3)
    c.turn(aside)
    expect(c.alone.guide.goal).toBeUndefined()
    let slowest = Number.POSITIVE_INFINITY
    c.wait(1)
    c.wait(4, () => (slowest = Math.min(slowest, c.game.ride.speed)))
    expect(slowest).toBeGreaterThan(3)
  })

  it('does not leave the city on its outermost street', () => {
    const c = hand(city({ x: 268.38, z: 100, heading: 0 }), 'tap')
    c.turn(0.4)
    expect(c.alone.guide.nowhere).toBe(true)
    const { x, z } = c.wait(9)
    expect([abs(x - 268.38) < 0.5, z < 40]).toEqual([true, true])
    c.turn(-0.4)
    c.wait(10)
    expect(streetFor(c.game.ride)!.way.x).toBe(-1)
  })

  it.each([10, 14, 18, 22])('stays on the street with Boost and a tap only %d metres before a crossing', near => {
    for (const aside of [-0.4, 0.4]) {
      const c = hand(city({ x: 40.38, z: 250, heading: 0 }), 'tap')
      c.turn(0)
      c.edge('boost', true)
      c.edge('boost', false)
      c.wait(7)
      expect(c.game.ride.speed).toBeGreaterThan(28)
      c.until(near)
      c.turn(aside)
      let off = 0
      c.wait(8, () => (off += +!streetFor(c.game.ride)))
      expect([aside, off]).toEqual([aside, 0])
    }
  })

  it('goes straight on after all when somebody taps the middle', () => {
    const c = hand(city({ x: 40.38, z: 20, heading: 0 }), 'tap')
    c.turn(-0.4)
    c.wait(2)
    c.turn(0.05)
    expect(c.wait(9).z).toBeLessThan(-45)
  })

  it('turns at the end of the last street as well', () => {
    const c = hand(city({ x: 40.38, z: -230, heading: 0 }), 'tap')
    c.turn(0)
    expect(c.wait(8).speed).toBeCloseTo(0)
    c.turn(-0.4)
    c.wait(10)
    expect(streetFor(c.game.ride)!.way.x).toBe(-1)
  })

  it.each([-262, -266, -269])('turns there also from inside of the last crossing, at %d', z => {
    for (const side of [-1, 1]) {
      const c = hand(city({ x: 40.38, z, heading: 0 }), 'tap')
      c.turn(0)
      c.wait(1.5)
      c.turn(side * 0.4)
      let far = 0
      c.wait(10, () => (far = Math.min(far, c.game.ride.z)))
      expect(streetFor(c.game.ride)?.way.x).toBe(side)
      // The pavement begins at -273.
      expect(far).toBeGreaterThan(-273)
    }
  })

  it('gets past what stands in the last crossing, but does not leave the city', () => {
    const more = [{ id: 'car', kind: 'car', pos: [40.38, 0, -262], rot: [0, 0, 0] }]
    const c = hand(city({ x: 40.38, z: -240, heading: 0 }, { more }), 'tap')
    c.turn(0)
    c.wait(4)
    expect(c.alone.offers).toBe(true)
    c.turn(-0.3)
    c.wait(10)
    expect([c.alone.lane.ends, c.alone.offers, c.game.ride.speed]).toEqual([true, false, expect.closeTo(0, 1)])
    expect(abs(c.game.ride.z + 265)).toBeLessThan(1)
    c.turn(-0.4)
    c.wait(8)
    expect(streetFor(c.game.ride)!.way.x).toBe(-1)
  })

  it.each([-271.9, -272.5, -274])('is told there to turn, and not to get past what stands beyond that at %d', wall => {
    const more = [{ id: 'wall', kind: 'box', pos: [40.38, 1, wall], size: [4, 2, 0.6] }]
    const c = hand(city({ x: 40.38, z: -266, heading: 0 }, { more }), 'tap')
    c.turn(0)
    c.wait(3)
    expect([c.alone.lane.ends, c.alone.offers]).toEqual([true, false])
    c.turn(-0.4)
    c.wait(10)
    expect(streetFor(c.game.ride)!.way.x).toBe(-1)
  })

  it('has to drive back first where it has no room to turn there', () => {
    const more = [{ id: 'wall', kind: 'box', pos: [40.38, 1, -270.5], size: [4, 2, 0.6] }]
    const c = hand(city({ x: 40.38, z: -266, heading: 0 }, { more }), 'tap')
    c.turn(0)
    c.wait(3)
    expect([c.alone.lane.ends, c.alone.offers, c.alone.cruise.halts]).toEqual([false, false, true])
    c.alone.back()
    c.wait(2.5)
    c.turn(0.4)
    c.wait(10)
    expect(streetFor(c.game.ride)!.way.x).toBe(1)
  })

  it('stays in its lane also when nobody wants help with braking', () => {
    const c = hand(city({ x: 40.38, z: 20, heading: 0 }), 'tap', false)
    c.turn(0.4)
    c.wait(14)
    expect(streetFor(c.game.ride)!.right).toBeCloseTo(LANE, 0)
  })
})

/** Both cars at the place where people arrive stand on the pavement and look at the street. */
describe('the first metres in the city that comes with the project', () => {
  const realm = JSON.parse(readFileSync(join(root, 'realms/city.json'), 'utf8'))
  const cars = realm.objects.filter((o: { kind: string }) => o.kind === 'car')

  it.each([0, 1])('car %d gets into the lane by itself after Go', i => {
    const { pos, rot } = cars[i]
    for (const moves of ['stick', 'arrows', 'tap'] as const) {
      const c = hand(city({ x: pos[0], z: pos[2], heading: (rot[1] * PI) / 180 }), moves)
      c.alone.cruise.flip()
      c.wait(14)
      const { ride } = c.game
      const street = streetFor(ride)!
      expect(street.right).toBeCloseTo(LANE, 0)
      expect(ride.speed).toBeGreaterThan(8)
    }
  })
})

describe('an arrow in a city', () => {
  /** On its way north, until so far before the next crossing, which is at -38 or at the end of the last street. */
  const before = (metres: number, { z = 20, helps = true, x = 40.38, more = [] as object[] } = {}) => {
    const c = hand(city({ x, z, heading: 0 }, { more }), 'arrows', helps)
    c.short('gas')
    c.until(metres)
    return c
  }
  const sides = [
    ['steerLeft', -1],
    ['steerRight', 1],
  ] as const

  it.each(sides)('turns off at the next crossing, wherever the car is on the street: %s', (id, way) => {
    for (const metres of [66, 45, 25, 11]) {
      const c = before(metres, { z: 36 })
      c.short(id)
      expect(c.alone.guide.turning?.side).toBe(way)
      c.wait(metres / 9 + 6)
      const street = streetFor(c.game.ride)!
      expect([street.way.x, street.right]).toEqual([way, expect.closeTo(LANE, 0)])
      expect(c.game.ride.z).toBeGreaterThan(-45)
    }
  })

  it.each(sides)('means the same however long the thumb stays on it, and however it trembles: %s', (id, way) => {
    const [once, twice] = [
      [0.05, 0.3, 0.7, 1.2, 1.9],
      [0.08, 0.14, 0.22],
    ]
    const turns = (press: (c: Hand) => void) => {
      const c = before(45, { z: 36 })
      press(c)
      expect(c.alone.guide.turning?.side).toBe(way)
      c.wait(9)
      const { way: goes, right } = streetFor(c.game.ride)!
      expect([goes.x, right]).toEqual([way, expect.closeTo(LANE, 0)])
      expect(c.game.ride.z).toBeGreaterThan(-45)
    }
    for (const seconds of once) turns(c => c.short(id, seconds))
    for (const seconds of twice)
      turns(c => {
        c.short(id, seconds)
        c.wait(seconds)
        c.short(id, seconds)
      })
  })

  it.each(sides)(
    'means no second corner right after the car has come round one, but soon after that: %s',
    (id, way) => {
      const c = before(45, { z: 36 })
      c.short(id)
      for (let i = 0; i < 900 && c.alone.guide.turning; i++) c.wait(STEP)
      expect(streetFor(c.game.ride)!.way.x).toBe(way)
      c.short(id)
      expect(c.alone.guide.turning).toBeUndefined()
      c.wait(1.2)
      c.short(id)
      expect(c.alone.guide.turning?.side).toBe(way)
    },
  )

  /** Far ahead in its own lane. The car stays in the other one for that, or else it comes back by itself. */
  const ahead = { id: 'car', kind: 'car', pos: [40.38, 0, -52] }

  it('leads over to the next lane when somebody holds the left one, and the right one leads back at once', () => {
    const c = before(66, { z: 36, more: [ahead] })
    c.edge('steerLeft', true)
    c.wait(2.6)
    c.edge('steerLeft', false)
    c.wait(1.5)
    expect([streetFor(c.game.ride)!.right, c.alone.guide.turning]).toEqual([expect.closeTo(-LANE, 0), undefined])
    c.short('steerRight')
    expect(c.alone.guide.turning).toBeUndefined()
    c.wait(3)
    expect(streetFor(c.game.ride)!).toMatchObject({ right: expect.closeTo(LANE, 0), way: { x: 0 } })
  })

  it('leads over there no more when a list has opened before the car has got there', () => {
    // So near that the car would stay in the other lane.
    const c = before(66, { z: 36, more: [{ ...ahead, pos: [40.38, 0, -30] }] })
    c.edge('steerLeft', true)
    c.wait(1.3)
    expect(streetFor(c.game.ride)!.right).toBeGreaterThan(1)
    c.alone.halt()
    c.wait(1)
    c.alone.cruise.go()
    let least = LANE
    c.wait(4, () => (least = Math.min(least, streetFor(c.game.ride)!.right)))
    expect(least).toBeGreaterThan(1)
  })

  it.each([
    ['steerLeft', 1],
    ['steerRight', -1],
  ] as const)('steers like in a field once somebody has held it for four seconds: %s', (id, turned) => {
    const c = before(68, { z: 36 })
    c.edge(id, true)
    c.wait(4)
    expect(abs(c.game.ride.heading)).toBeLessThan(0.2)
    c.wait(0.7)
    expect(c.game.ride.heading * turned).toBeGreaterThan(0.4)
  })

  it('is taken back by the other arrow, and not by the same one', () => {
    const c = before(28)
    c.short('steerRight')
    c.short('steerRight')
    expect(c.alone.guide.turning?.side).toBe(1)
    c.short('steerLeft')
    expect(c.alone.guide.turning).toBeUndefined()
    c.wait(5)
    // Straight on over the crossing, and in its own lane.
    expect(streetFor(c.game.ride)).toMatchObject({ way: { z: -1 }, right: expect.closeTo(LANE, 0) })
    expect(c.game.ride.z).toBeLessThan(-45)
  })

  it.each([3, 73])('is nothing but a little to the side in a crossing, %d metres before the next middle', metres => {
    const c = before(metres, { z: 36 })
    c.short('steerLeft')
    expect(c.alone.guide.turning).toBeUndefined()
    c.wait(3)
    expect(streetFor(c.game.ride)).toMatchObject({ way: { z: -1 }, right: expect.closeTo(LANE, 0) })
  })

  it('still steers for somebody who has only just done that in a crossing, and turns off a little later', () => {
    const c = before(4, { z: 36 })
    c.short('steerLeft', 0.4)
    c.wait(1)
    c.short('steerLeft')
    expect(c.alone.guide.turning).toBeUndefined()
    c.wait(1.6)
    c.short('steerLeft')
    expect(c.alone.guide.turning?.side).toBe(-1)
  })

  it.each(sides)('says which way to go at the end of the last street, however long it is: %s', (id, way) => {
    for (const seconds of [0.05, 0.12, 0.25, 0.4, 0.5]) {
      const c = hand(city({ x: 40.38, z: -225, heading: 0 }), 'arrows')
      c.short('gas')
      c.wait(8)
      expect(c.alone.lane.ends).toBe(true)
      c.short(id, seconds)
      const { x, z } = c.wait(9)
      // The last street is at -266. Nobody gets out of the city like that, whichever way the car goes on.
      expect([z > -275, abs(x) < 275]).toEqual([true, true])
      if (seconds < 0.3) expect(streetFor(c.game.ride)!.way.x).toBe(way)
    }
  })

  it('says that no street leads there', () => {
    const c = before(25, { x: 268.38 })
    c.short('steerRight')
    expect([c.alone.guide.turning, c.alone.guide.nowhere]).toEqual([undefined, true])
  })

  it('only turns the wheel a little for somebody who wants no help', () => {
    const c = before(25, { helps: false })
    c.short('steerRight')
    c.wait(1)
    expect([c.alone.guide.turning, c.alone.guide.nowhere]).toEqual([undefined, false])
    expect(c.game.ride.heading).toBeLessThan(-0.05)
  })
})

describe('a car that turns to the left', () => {
  /** On its way north in the other lane, so that it is nearer to the corner. */
  const other = (moves: Moves) => {
    const c = hand(city({ x: 38 - LANE, z: 30, heading: 0 }), moves)
    c.alone.cruise.go()
    return c
  }
  const across = ({ ride }: Driver) => abs(streetFor(ride)?.right ?? 0)

  it('stays on the streets when it turns off, also from the lane on the left', () => {
    for (const moves of ['arrows', 'tap'] as const) {
      const c = other(moves)
      c.wait(1)
      c.aside(-1)
      expect(c.alone.guide.turning?.side).toBe(-1)
      let most = 0
      // From one street into the other: only one of the two has to be under it.
      c.wait(12, () => {
        const { x, z } = c.game.ride
        most = Math.max(most, Math.min(abs(x - 38), abs(z + 38)))
      })
      expect(most).toBeLessThan(6)
      expect(streetFor(c.game.ride)).toMatchObject({ way: { x: -1 }, right: expect.closeTo(LANE, 0) })
    }
  })

  it('stays on the street when it turns round, whichever lane it comes from', () => {
    for (const x of [38 - LANE, 38 + LANE]) {
      const c = hand(city({ x, z: 20, heading: 0 }), 'arrows')
      c.round()
      let most = 0
      c.wait(9, () => (most = Math.max(most, across(c.game))))
      expect(most).toBeLessThan(6)
      expect(streetFor(c.game.ride)).toMatchObject({ way: { z: 1 }, right: expect.closeTo(LANE, 0) })
    }
  })
})

describe('a car that is wedged in', () => {
  /** Between two others, with hardly any room, as after somebody has parked right behind it. */
  const wedged = (moves: Moves) => {
    const others = [4.6, -5].map((z, i) => ({ id: `car${i}`, kind: 'car', pos: [40.38, 0, 20 + z] }))
    return hand(city({ x: 40.38, z: 20, heading: 0 }, { more: others }), moves)
  }

  it('gets out with one press, also after somebody has gone on and back there themselves', () => {
    for (const moves of ['arrows', 'tap', 'stick'] as const) {
      const c = wedged(moves)
      c.alone.cruise.go()
      c.wait(2)
      expect([c.alone.tight, c.alone.cruise.waits > 0]).toEqual([false, true])
      c.alone.back()
      c.wait(2)
      // Now it may touch what is around it.
      expect(c.alone.tight).toBe(true)
      c.alone.cruise.go()
      c.wait(4)
      c.aside(-1)
      c.wait(10)
      expect([moves, c.alone.tight, c.game.ride.z < 5]).toEqual([moves, false, true])
    }
  })

  it('touches that no faster than somebody walks', () => {
    const others = [4.8, -6.3].map((z, i) => ({ id: `car${i}`, kind: 'car', pos: [40.38, 0, 20 + z] }))
    const c = hand(city({ x: 40.38, z: 20, heading: 0 }, { more: others }), 'arrows')
    c.short('brake')
    c.wait(2.5)
    c.short('gas')
    let most = 0
    c.wait(6, () => (most = Math.max(most, c.game.ride.speed)))
    expect(c.alone.tight).toBe(true)
    expect(most).toBeGreaterThan(1)
    expect(most).toBeLessThan(2.3)
  })

  it('touches somebody who sits in there much more slowly, if it has to', () => {
    // As cars stand in a queue, with hardly any room between them. After half a turn the second one is right before its nose.
    const others = [-5, 4.6].map((z, i) => ({ id: `car${i}`, kind: 'car', pos: [40.38, 0, 20 + z] }))
    const c = hand(city({ x: 40.38, z: 20, heading: 0 }, { more: others }), 'arrows')
    c.game.drives('car0', 'car1')
    c.alone.cruise.go()
    c.wait(4)
    c.round()
    let [touches, most, last] = [0, 0, c.game.ride.speed]
    c.wait(20, () => {
      const { speed } = c.game.ride
      most = Math.max(most, Math.abs(speed - last))
      last = speed
      touches += +(c.alone.tight && roomFor(c.game.ride) < 0.05)
    })
    expect(touches).toBeGreaterThan(0)
    // Its own pedals change that by as much as 0.4 in one step.
    expect(most).toBeLessThan(0.5)
    expect([c.alone.tight, Math.cos(c.game.ride.heading)]).toEqual([false, expect.closeTo(-1, 1)])
  })

  it('leaves the wheel to an arrow or to the stick once it can do nothing more by itself', () => {
    for (const moves of ['arrows', 'stick'] as const) {
      const others = [4.4, -4.4].map((z, i) => ({ id: `car${i}`, kind: 'car', pos: [40.38, 0, 20 + z] }))
      const c = hand(city({ x: 40.38, z: 20, heading: 0 }, { more: others }), moves)
      c.alone.cruise.go()
      c.wait(2)
      const steers = () => {
        if (moves === 'arrows') c.edge('steerLeft', true)
        else c.push(-0.9, 0)
        c.wait(0.2)
        const { own } = c.alone.cruise
        c.edge('steerLeft', false)
        c.push(0, 0)
        return own
      }
      expect([moves, steers()]).toEqual([moves, 0])
      c.wait(9)
      expect([moves, c.alone.tight, steers()]).toEqual([moves, true, -1])
    }
  })

  it('is not wedged in when it only stands before something and drives back', () => {
    const wall = { id: 'wall', kind: 'box', pos: [40.38, 1, 0], size: [4, 2, 0.6] }
    const c = hand(city({ x: 40.38, z: 20, heading: 0 }, { more: [wall] }), 'arrows')
    c.alone.cruise.go()
    c.wait(5)
    expect(c.alone.cruise.halts).toBe(true)
    c.alone.back()
    c.wait(3)
    expect(c.alone.tight).toBe(false)
  })
})

describe('a car with one stick or with arrows', () => {
  it('has a gentler pace with arrows where nobody holds the lane', () => {
    const pace = (moves: Moves, helps: boolean) => {
      const c = hand(city({ x: 40.38, z: 200, heading: 0 }), moves, helps)
      c.wait(STEP)
      c.alone.cruise.flip()
      return Math.round(c.wait(8).speed)
    }
    expect([pace('stick', false), pace('arrows', true), pace('arrows', false)]).toEqual([9, 9, 7])
  })

  it('goes round a block with nothing but one press for each corner', () => {
    const c = hand(city({ x: 40.38, z: 20, heading: 0 }), 'arrows')
    c.edge('gas', true)
    c.edge('gas', false)
    const ways: number[] = []
    for (let i = 0; i < 4; i++) {
      // Until the lanes meet, less the way that the car needs to turn.
      while (streetFor(c.game.ride)!.next > 6.2) c.wait(STEP)
      c.edge('steerRight', true)
      const { heading } = c.game.ride
      while (Math.cos(c.game.ride.heading - heading) > 0.15) c.wait(STEP)
      c.edge('steerRight', false)
      c.wait(3)
      const street = streetFor(c.game.ride)!
      expect(street.right).toBeCloseTo(LANE, 0)
      ways.push(street.way.x || street.way.z * 2)
    }
    // East, south, west and north again.
    expect(ways).toEqual([1, 2, -1, -2])
  })
})

it('lets go of everything', () => {
  const c = hand(city({ x: 40.38, z: 20, heading: 0 }), 'tap')
  c.turn(0.4)
  c.wait(1)
  c.alone.aside = 1
  c.alone.clear()
  expect(c.alone.aside).toBe(0)
  expect(c.wait(4).speed).toBeCloseTo(0)
  expect(c.alone.guide.turning).toBeUndefined()
  expect(c.alone.walks).toBe(false)
})
