/** Half a turn where there is little room, in the real simulation. */
import { describe, expect, it } from 'vitest'
import { streetFor } from '../../../web/src/input/ride.ts'
import type { Moves } from '../../../web/src/input/settings.ts'
import { type Hand, LANE, STEP } from '../../helpers/hand.ts'
import { city } from '../../helpers/ride.ts'
import { before, between, bump, car, hand, north, post, rests, wall } from '../../helpers/street.ts'

const { PI, abs, hypot, max, sin } = Math

describe('half a turn before something', () => {
  it.each<Moves>(['arrows', 'tap', 'stick'])('begins at once, and touches nothing: %s', moves => {
    const c = before([car()], moves)
    c.round()
    expect(bump(c, 0.5)).toBeLessThan(0.6)
    expect(abs(c.game.ride.heading)).toBeGreaterThan(0.4)
    expect(bump(c, 8)).toBeLessThan(0.6)
    expect(abs(abs(c.game.ride.heading) - PI)).toBeLessThan(0.2)
    expect(c.game.ride.z).toBeGreaterThan(24)
  })

  it('no longer looks for a way past that when the car was about to make its room for one', () => {
    for (const moves of ['arrows', 'tap', 'stick'] as const)
      for (const side of [-1, 1] as const) {
        const c = between(1, 9, moves)
        c.aside(side)
        c.wait(0.3)
        expect([moves, c.alone.aside]).toEqual([moves, side])
        c.round()
        let ways = 0
        c.wait(6, () => (ways += +!!c.alone.lane.round))
        expect([moves, side, ways]).toEqual([moves, side, 0])
        expect(streetFor(c.game.ride)).toMatchObject({ way: { z: 1 }, right: expect.closeTo(LANE, 0) })
      }
  })

  it.each<[string, object[]]>([
    ['the whole street is closed', [wall(14, { x: 38 })]],
    ['a car is parked on the other side', [car(), car({ x: 32.4, z: 2 })]],
    ['there is another one on that side as well', [car(), car({ x: 32.4, z: 2 }), car({ x: 32.4, z: 8 })]],
  ])('goes back and on again where there is too little room, and ends in its lane: %s', (_, more) => {
    for (const moves of ['arrows', 'tap', 'stick'] as const)
      for (const near of [false, true]) {
        const c = before(more, moves)
        // Somebody has pushed the car on, as far as it goes.
        if (near) {
          c.push(0, 1)
          c.wait(4)
          c.push(0, 0)
          c.wait(0.5)
        }
        c.round()
        let backs = false
        const most = bump(c, 14, () => (backs ||= c.alone.cruise.backs))
        expect([moves, near, most < 0.6, backs || !near, c.alone.cruise.keep]).toEqual([moves, near, true, true, 9])
        expect(streetFor(c.game.ride)).toMatchObject({ way: { z: 1 }, right: expect.closeTo(LANE, 0) })
        expect(c.game.ride.z).toBeGreaterThan(24)
      }
  })

  it.each([
    [0.4, 1],
    [1, 0.5],
    [2, 0.5],
  ])('takes as many goes as it needs, %d metres before a wall and %d before another car', (front, behind) => {
    for (const moves of ['arrows', 'tap', 'stick'] as const) {
      const more = [wall(14, { x: 38, z: 9.35 - front }), car({ z: 16.3 + behind })]
      const c = hand(north(more, { z: 12 }), moves)
      c.alone.cruise.go()
      c.wait(2.5)
      c.round()
      let [backs, goes, most, from] = [false, 0, 0, c.game.ride]
      const jolt = bump(c, 12, () => {
        const { ride } = c.game
        const before = backs
        backs = c.alone.cruise.backs
        if (backs && !before) [goes, from] = [goes + 1, ride]
        if (backs) most = max(most, hypot(from.x - ride.x, from.z - ride.z))
      })
      expect([moves, jolt < 0.6, goes > 1, most < 2.8]).toEqual([moves, true, true, true])
      expect(streetFor(c.game.ride)).toMatchObject({ way: { z: 1 }, right: expect.closeTo(LANE, 0) })
    }
  })

  it.each<[string, Moves, (c: Hand) => void]>([
    ['the up arrow', 'arrows', c => c.short('gas')],
    ['Boost', 'arrows', c => c.short('boost')],
    ['the left arrow', 'arrows', c => c.short('steerLeft')],
    ['a push ahead', 'stick', c => c.pushed(0, 0.8)],
    ['a push to the left', 'stick', c => c.pushed(-0.7, 0.5)],
    ['a pull that is none', 'stick', c => c.pushed(0, -0.3)],
    ['Turn round', 'tap', c => c.round()],
  ])('goes on when somebody is impatient, and it turns to the left: %s', (_, moves, more) => {
    for (const after of [0.3, 0.8, 1.2, 1.6, 2, 2.5, 3]) {
      const c = hand(north([wall(14, { x: 38, z: 9.35 - 0.4 })], { z: 12 }), moves)
      c.alone.cruise.go()
      c.wait(2.5)
      c.round()
      c.wait(after)
      // From then on it means something new.
      if (!c.alone.cruise.turns) break
      more(c)
      expect([after, bump(c, 8) < 0.6, c.alone.cruise.turns]).toEqual([after, true, false])
      expect(streetFor(c.game.ride)).toMatchObject({ way: { z: 1 }, right: expect.closeTo(LANE, 0) })
      expect(c.game.ride.speed).toBeGreaterThan(5)
    }
  })

  it.each<[string, Moves, (c: Hand) => void]>([
    ['the left arrow', 'arrows', c => c.short('steerLeft')],
    ['a push to the left', 'stick', c => c.pushed(-0.7, 0.5)],
    ['a tap on the left', 'tap', c => c.turn(-0.3)],
    ['a tap ahead', 'tap', c => c.turn(0)],
  ])('goes on also where there would be a way past that on the left: %s', (_, moves, more) => {
    for (const things of [[], [car({ z: 6.7 })], [car({ z: 4.5 }), car({ x: 32.4, z: 2 })]])
      for (let after = 0.3; after < 4; after += 0.3) {
        const c = hand(north(things, { z: 12 }), moves)
        c.alone.cruise.go()
        c.wait(things.length ? 2.5 : 0.1)
        c.round()
        c.wait(after)
        // From then on it means the next crossing.
        if (!c.alone.cruise.turns) break
        more(c)
        expect([things.length, after, bump(c, 9) < 0.6]).toEqual([things.length, after, true])
        expect(streetFor(c.game.ride)).toMatchObject({ way: { z: 1 }, right: expect.closeTo(LANE, 0) })
        expect(c.game.ride.speed).toBeGreaterThan(5)
      }
  })

  it.each<[string, string, Moves, (c: Hand) => void, (c: Hand) => void]>([
    ['Stop', 'Go', 'tap', c => c.alone.roll(), c => c.alone.roll()],
    ['Stop', 'a tap ahead', 'tap', c => c.alone.roll(), c => c.turn(0)],
    ['Stop', 'Turn round', 'stick', c => c.alone.roll(), c => c.round()],
    ['a list', 'a push ahead', 'stick', c => c.alone.halt(), c => c.pushed(0, 1, 1)],
    ['a list', 'the upper arrow', 'arrows', c => c.alone.halt(), c => c.short('gas')],
    ['a list', 'Turn round', 'arrows', c => c.alone.halt(), c => c.round()],
    ['the handbrake', 'Go', 'tap', c => c.holds(1), c => c.alone.roll()],
  ])('is only interrupted by %s, and goes on with %s', (_, __, moves, stops, goes) => {
    for (const things of [[car({ z: 6.7 })], [wall(14, { x: 38, z: 7.8 })]])
      for (const after of [0.6, 1.2, 1.8, 2.4]) {
        const c = hand(north(things, { z: 12 }), moves)
        c.alone.cruise.go()
        c.wait(2.5)
        c.round()
        c.wait(after)
        expect(c.alone.cruise.turns).toBe(true)
        stops(c)
        c.wait(1.5)
        const { heading } = c.game.ride
        c.wait(1)
        expect([after, abs(c.game.ride.heading - heading) < 0.01]).toEqual([after, true])
        goes(c)
        expect([after, bump(c, 12) < 0.6]).toEqual([after, true])
        expect(streetFor(c.game.ride)).toMatchObject({ way: { z: 1 }, right: expect.closeTo(LANE, 0) })
        expect(c.game.ride.speed).toBeGreaterThan(4)
      }
  })

  it('goes on also while the thumb rests on the stick, and trembles', () => {
    for (const thing of [wall(14, { x: 38 }), car()])
      for (const seed of [13, 990, 10760, 20530, 22484]) {
        const c = before([thing], 'stick', { z: 6 })
        c.round()
        rests(c, 5, seed)
        c.wait(5)
        expect([thing.id, seed, streetFor(c.game.ride)?.way.z]).toEqual([thing.id, seed, 1])
      }
  })

  it.each<[string, number, number, number, boolean]>([
    ['a light push to the other side', 0.4, 0, 0.2, true],
    ['a push there for no more than a moment', 0.9, 0, 0.1, true],
    ['a push to the other side', 0.5, 0, 0.2, false],
    ['a light pull', 0, -0.5, 0.2, true],
    ['a pull for no more than a moment', 0, -0.9, 0.1, true],
    ['a pull', 0, -0.9, 0.2, false],
  ])('after %s', (_, x, y, seconds, goes) => {
    for (const more of [[], [wall(14, { x: 38, z: 7 })], [car({ z: 6 })]])
      for (const after of [STEP, 0.5]) {
        const c = hand(north(more, { z: 12 }), 'stick')
        c.alone.cruise.go()
        c.wait(more.length ? 2.5 : 0.1)
        c.round()
        c.wait(after)
        c.pushed(x, y, seconds)
        expect([more[0]?.id, after, c.alone.cruise.turns]).toEqual([more[0]?.id, after, goes])
      }
  })

  it('touches nobody with the corners of the car either', () => {
    for (const [front, behind] of [
      [1.5, 2.4],
      [1.3, 1.6],
      [1.7, 2.8],
      [2.1, 1.2],
    ]) {
      const c = between(front, behind, 'arrows')
      c.round()
      expect([front, behind, bump(c, 10) < 0.6]).toEqual([front, behind, true])
      expect(streetFor(c.game.ride)).toMatchObject({ way: { z: 1 }, right: expect.closeTo(LANE, 0) })
    }
  })

  it('is over for somebody who gets out, and into a car again', () => {
    const c = before([wall(14, { x: 38 })])
    c.round()
    c.wait(1.2)
    c.alone.clear()
    expect(c.alone.cruise.turns).toBe(false)
  })

  it('is taken back with the arrow or a push to the other side', () => {
    for (const moves of ['arrows', 'stick'] as const) {
      const c = before([wall(14, { x: 38 })], moves)
      c.round()
      c.wait(1)
      if (moves === 'arrows') c.short('steerRight')
      else c.pushed(0.9, 0)
      expect([moves, c.alone.cruise.turns]).toEqual([moves, false])
    }
  })

  it.each<Moves>(['arrows', 'tap'])(
    'is taken back with one press to the other side, however soon after that: %s',
    moves => {
      for (const after of [0.05, 0.3, 0.6, 0.8]) {
        const c = hand(north([], { z: 12 }), moves)
        c.alone.cruise.go()
        c.round()
        c.wait(after)
        c.aside(1)
        // It does not mean the next crossing as well.
        expect([after, c.alone.cruise.turns, c.alone.guide.turning]).toEqual([after, false, undefined])
        c.wait(4)
        expect(streetFor(c.game.ride)).toMatchObject({ way: { z: -1 }, right: expect.closeTo(LANE, 0) })
        expect(c.game.ride.z).toBeLessThan(0)
      }
    },
  )

  it.each<Moves>(['arrows', 'tap'])(
    'is as good as done when the car looks the other way, and the other side means a crossing: %s',
    moves => {
      const c = hand(north([], { z: 12 }), moves)
      c.round()
      while (streetFor(c.game.ride)?.way.z !== 1) c.wait(STEP)
      expect(c.alone.cruise.turns).toBe(true)
      c.aside(1)
      expect(c.alone.guide.turning).toMatchObject({ side: 1 })
      c.wait(2)
      expect(streetFor(c.game.ride)).toMatchObject({ way: { z: 1 } })
    },
  )

  it('is taken back in that way after Stop as well, and then the car stays where it is', () => {
    const c = hand(north([], { z: 12 }), 'arrows')
    c.round()
    c.wait(0.6)
    c.alone.roll()
    c.wait(1)
    c.aside(1)
    const { z } = c.game.ride
    c.wait(2)
    expect([c.alone.cruise.turns, c.alone.cruise.keep]).toEqual([false, 0])
    expect(abs(c.game.ride.z - z)).toBeLessThan(0.2)
  })

  it('is taken back while the car goes back for it, and then it goes ahead', () => {
    const c = hand(north([], { z: 12 }), 'arrows')
    c.round()
    c.wait(0.5)
    c.alone.cruise.shunt()
    expect(c.alone.cruise.keep).toBeLessThan(0)
    c.aside(1)
    expect([c.alone.cruise.turns, c.alone.cruise.keep > 0]).toEqual([false, true])
  })

  it('goes on also when somebody taps the house that is before it on the way round', () => {
    for (const aside of [0, -0.3]) {
      const seen = new Set<boolean>()
      for (const after of [1.4, 1.7, 2, 2.3, 2.6]) {
        const c = before([wall(14, { x: 38 })], 'tap')
        c.round()
        c.wait(after)
        const { x, z, heading } = c.game.ride
        const street = !!streetFor(c.game.ride)
        seen.add(street)
        c.tap(x - 8 * sin(heading), z - 8 * Math.cos(heading), { aside })
        // Beside the middle it means the next crossing as soon as the car looks along the street again.
        if (street && aside) continue
        expect([after, aside, c.alone.guide.turning]).toEqual([after, aside, undefined])
        c.wait(5)
        expect([after, aside, streetFor(c.game.ride)?.way.z, c.game.ride.speed > 5]).toEqual([after, aside, 1, true])
      }
      expect([...seen].sort()).toEqual([false, true])
    }
  })

  it('goes on when somebody taps the street while the car goes back for it', () => {
    const c = hand(north([wall(14, { x: 38, z: 9.35 - 0.4 })], { z: 12 }), 'tap')
    c.alone.cruise.go()
    c.wait(2.5)
    c.round()
    while (!c.alone.cruise.backs) c.wait(STEP)
    c.wait(0.3)
    c.tap(c.game.ride.x, c.game.ride.z - 8)
    expect(c.alone.guide.goal).toBeUndefined()
    expect(bump(c, 14)).toBeLessThan(0.6)
    expect(streetFor(c.game.ride)).toMatchObject({ way: { z: 1 }, right: expect.closeTo(LANE, 0) })
  })

  it.each([-0.7, -0.4, 0.4, 0.7])('ends along the street also for a car that stands askew: %d', turned => {
    const c = hand(city({ x: 38, z: 12, heading: turned }), 'arrows')
    c.wait(STEP)
    c.round()
    let most = 0
    c.wait(8, () => (most = max(most, abs(c.game.ride.x - 38))))
    expect(most).toBeLessThan(7)
    expect(streetFor(c.game.ride)).toMatchObject({ way: { z: 1 }, right: expect.closeTo(LANE, 0) })
  })

  it('is given up where the car cannot even turn a little', () => {
    const c = between(0.1, 0.1, 'arrows')
    c.round()
    c.wait(9)
    expect([c.alone.cruise.turns, c.alone.cruise.blocked, c.alone.tight]).toEqual([false, 'ahead', true])
    expect(abs(c.game.ride.z - 12)).toBeLessThan(1)
  })

  it.each([
    [0.3, 0.3],
    [0.5, 0.3],
    [0.3, 0.5],
  ])(
    'gets it round with hardly any room, %d and %d metres, because at last it may touch what is around it',
    (...room) => {
      const c = between(...room, 'arrows')
      c.round()
      expect(c.alone.tight).toBe(false)
      let touches = false
      c.wait(12, () => (touches ||= c.alone.tight))
      expect(touches).toBe(true)
      expect(streetFor(c.game.ride)).toMatchObject({ way: { z: 1 } })
      expect(c.game.ride.z).toBeGreaterThan(20)
      expect(c.alone.tight).toBe(false)
    },
  )

  it('gets it round also where only a post beside its nose is in the way of that', () => {
    const c = between(0.93, 1.15, 'arrows', { more: [post(38.7, 12), post(37.1, 7.7)] })
    c.round()
    c.wait(14)
    expect(streetFor(c.game.ride)).toMatchObject({ way: { z: 1 } })
    expect(c.game.ride.z).toBeGreaterThan(20)
  })

  it('goes as well after somebody has gone back and on again there themselves', () => {
    for (const [front, behind] of [
      [0.5, 1],
      [1.5, 1.5],
    ]) {
      const more = [wall(14, { x: 38, z: 9.35 - front }), car({ z: 16.3 + behind })]
      const c = hand(north(more, { z: 12 }), 'arrows')
      c.short('brake')
      c.wait(2.5)
      c.short('gas')
      c.wait(4)
      expect([front, c.alone.tight]).toEqual([front, true])
      c.round()
      c.wait(12)
      expect(streetFor(c.game.ride)).toMatchObject({ way: { z: 1 } })
      expect(c.game.ride.z).toBeGreaterThan(20)
    }
  })

  it('is tried once more when somebody asks for it again, and there is more room by then', () => {
    const c = hand(north([car({ z: 7.6 }), { ...car({ z: 16.4 }), id: 'behind' }], { z: 12 }), 'arrows')
    c.alone.cruise.go()
    c.wait(2.5)
    c.round()
    c.wait(5)
    expect(c.alone.cruise.turns).toBe(false)
    c.game.remove('behind')
    c.round()
    c.wait(12)
    expect(streetFor(c.game.ride)).toMatchObject({ way: { z: 1 }, right: expect.closeTo(LANE, 0) })
  })

  it.each([-1, 1])('is off as soon as somebody wants to get past that instead: to %d', side => {
    for (const moves of ['arrows', 'tap', 'stick'] as const) {
      const c = before([car()], moves)
      c.round()
      c.wait(STEP)
      c.aside(side)
      expect(c.alone.cruise.turns).toBe(false)
      expect(bump(c, 14)).toBeLessThan(0.6)
      expect(c.game.ride.z).toBeLessThan(-9)
    }
  })
})
