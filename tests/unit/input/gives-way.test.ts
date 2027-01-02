/** A car with one hand at its wheel lets others go first: those who come, those beside its place at the kerb, and those who wait for it in a crossing. */
import { describe, expect, it } from 'vitest'
import { streetFor } from '../../../web/src/input/ride.ts'
import type { Moves } from '../../../web/src/input/settings.ts'
import { type Hand, LANE, STEP } from '../../helpers/hand.ts'
import { city } from '../../helpers/ride.ts'
import {
  before,
  between,
  bump,
  car,
  faces,
  follows,
  goes,
  hand,
  KERB,
  LEFT,
  meeting,
  north,
  RIGHT,
  rests,
  right,
  sees,
  wall,
} from '../../helpers/street.ts'

const { PI, abs, max, sin } = Math

describe('a car that waits for those who come the other way', () => {
  /** They come until `comes` is no longer true. */
  const waits = (moves: Moves, more: object[], how = {}) => {
    const c = before(more, moves, how)
    const road = { comes: true }
    meeting(c, () => road.comes)
    c.aside(-1)
    c.wait(2)
    expect([c.alone.lane.yields > 0, c.alone.cruise.waits > 0]).toEqual([true, true])
    return { c, road }
  }

  it.each<Moves>(['arrows', 'tap', 'stick'])(
    'takes one more press for the same question, also right before a crossing and in it: %s',
    moves => {
      for (const near of [4, -1, -6])
        for (const side of [-1, 1] as const) {
          const { c, road } = waits(moves, [car({ z: near - 38 })], { z: 0 })
          c.aside(side)
          c.wait(0.5)
          expect([near, c.alone.lane.round?.side, c.alone.guide.turning]).toEqual([near, side, undefined])
          road.comes = false
          expect(bump(c, 14)).toBeLessThan(0.6)
          expect(c.game.ride.z).toBeLessThan(near - 38 - 9)
          expect(abs(right(c) - LANE)).toBeLessThan(0.6)
        }
    },
  )

  it('is not stuck, and the lower arrow stops it, however long that takes', () => {
    const { c } = waits('arrows', [car()])
    c.wait(21)
    expect([c.alone.lane.yields > 0, c.alone.cruise.waits > 20 * 60, c.alone.cruise.stuck]).toEqual([true, true, false])
    c.short('brake')
    expect([c.alone.cruise.keep, c.alone.lane.round?.side]).toEqual([0, -1])
  })

  /**
   * Nobody comes, and it is on its way when it is stopped, with its nose so far from the middle of the street. Then somebody
   * comes, and only after that they say Go.
   */
  const stopped = (moves: Moves, how: string, nose: number) => {
    const c = before([car()], moves)
    const road = { comes: false }
    meeting(c, () => road.comes)
    c.aside(-1)
    const street = () => c.alone.lane.street(c.game.ride)!
    for (let i = 0; i < 300 && street().right - sin(street().turned) * 2.35 > nose; i++) c.wait(STEP)
    expect(c.alone.lane.passes).toBe(true)
    if (how === 'Stop') c.alone.cruise.stop()
    else {
      c.alone.halt()
      for (let i = 0; i < 90; i++) c.game.step(0, +(c.game.ride.speed > 0.3))
    }
    c.wait(1)
    road.comes = true
    c.wait(STEP)
    c.alone.cruise.go()
    return { c, road, from: c.game.ride }
  }

  it.each(['Stop', 'a list'])('looks once more after %s, and only then pulls out', how => {
    for (const moves of ['arrows', 'tap', 'stick'] as const) {
      const { c, road, from } = stopped(moves, how, 0.6)
      c.wait(3)
      expect([moves, c.alone.lane.yields > 0, abs(c.game.ride.z - from.z) < 0.2]).toEqual([moves, true, true])
      road.comes = false
      expect(bump(c, 9)).toBeLessThan(0.6)
      expect(c.game.ride.z).toBeLessThan(-9)
    }
  })

  it.each(['Stop', 'a list'])('goes on after %s once its nose is over there: then the others wait for it', how => {
    for (const moves of ['arrows', 'tap', 'stick'] as const) {
      const { c, from } = stopped(moves, how, 0)
      // That is only its nose.
      expect([moves, right(c) > 0.5]).toEqual([moves, true])
      expect(bump(c, 3)).toBeLessThan(0.6)
      expect([moves, c.alone.lane.yields, c.game.ride.z < from.z - 5]).toEqual([moves, 0, true])
    }
  })

  it.each<Moves>(['arrows', 'tap', 'stick'])(
    'looks behind as well when its way leads back over its own lane, by itself or after a press: %s',
    moves => {
      for (const presses of [false, true]) {
        const c = hand(city({ x: LEFT, z: 7, heading: 0 }, { more: [car({ x: 37.2 })] }), moves)
        let comes = true
        meeting(c, () => comes, true)
        c.alone.cruise.go()
        c.wait(3)
        if (presses) c.aside(1)
        c.wait(5)
        const waits = () => expect([c.alone.lane.yields > 0, right(c)]).toEqual([true, expect.closeTo(-LANE, 0)])
        waits()
        // Stop. The next one comes a moment later, and then Go.
        c.alone.roll()
        comes = false
        c.wait(1)
        comes = true
        c.wait(0.2)
        c.alone.roll()
        c.wait(2)
        waits()
        comes = false
        expect(bump(c, 8)).toBeLessThan(0.6)
        expect([right(c), c.game.ride.z < -10]).toEqual([expect.closeTo(LANE, 0), true])
      }
    },
  )

  it('lets those wait who are behind it in its own lane', () => {
    const c = before([car({ x: 39.4 })], 'arrows')
    meeting(c, () => true, true)
    c.aside(1)
    expect(bump(c, 9)).toBeLessThan(0.6)
    expect([right(c), c.game.ride.z < -10]).toEqual([expect.closeTo(LANE, 0), true])
  })

  it('goes on in its own lane when somebody has taken the thing away', () => {
    const { c } = waits('arrows', [car()])
    c.game.remove('car0')
    c.wait(1)
    expect(c.alone.lane.round).toBeUndefined()
    c.wait(4)
    expect(c.game.ride.z).toBeLessThan(-5)
    expect(right(c)).toBeCloseTo(LANE, 0)
  })
})

describe('a car that is parked at the kerb', () => {
  /** With one right before it, and one right behind it. */
  const parked = (moves: Moves, how = {}) => {
    const more = [car({ x: KERB, z: 13.5 }), car({ x: KERB, z: 26.5 })]
    return hand(city({ x: KERB, z: 20, heading: 0 }, { more, ...how }), moves)
  }

  it.each<[string, Moves, (c: Hand) => void]>([
    ['Go', 'tap', c => c.alone.roll()],
    ['the upper arrow', 'arrows', c => c.short('gas')],
    [
      'a push of the stick',
      'stick',
      c => {
        c.push(0, 0.6)
        c.wait(1)
        c.push(0, 0)
      },
    ],
  ])('gets into its lane by itself after nothing but %s, and touches nobody', (_, moves, goes) => {
    const c = parked(moves)
    goes(c)
    expect(bump(c, 5)).toBeLessThan(0.6)
    expect(c.game.ride.z).toBeLessThan(4)
    expect(abs(right(c) - LANE)).toBeLessThan(0.5)
    expect(c.alone.cruise.keep).toBe(9)
    // Nothing is left to get past, so it does not go on slowly.
    expect(c.wait(1).speed).toBeGreaterThan(8)
  })

  it.each<[string, Moves, (c: Hand) => void]>([
    ['Go', 'tap', c => c.alone.roll()],
    ['the upper arrow', 'arrows', c => c.short('gas')],
    [
      'a short push of the stick',
      'stick',
      c => {
        c.push(0, 0.6)
        c.wait(0.3)
        c.push(0, 0)
      },
    ],
  ])('waits for those who come from behind, and then goes, with one before it or none: %s', (_, moves, goes) => {
    for (const more of [[car({ x: KERB, z: 13.5 }), car({ x: KERB, z: 26.5 })], []]) {
      const c = hand(city({ x: KERB, z: 20, heading: 0 }, { more }), moves)
      const road = { comes: true }
      meeting(c, () => road.comes, true)
      c.wait(0.5)
      goes(c)
      c.wait(4)
      expect([more.length, right(c) > 5.4, c.alone.lane.yields > 0]).toEqual([more.length, true, true])
      road.comes = false
      expect(bump(c, 6)).toBeLessThan(0.6)
      expect([more.length, right(c)]).toEqual([more.length, expect.closeTo(LANE, 0)])
      expect(c.game.ride.z).toBeLessThan(4)
    }
  })

  it.each<[string, Moves, (c: Hand) => void]>([
    ['one more push to the left', 'stick', c => c.pushed(-0.7, 0.3)],
    ['a light push', 'stick', c => c.pushed(-0.3, 0.1)],
    ['a thumb that rests on the stick, and trembles', 'stick', c => rests(c, 3, 5)],
    ['an arrow that is held for long', 'arrows', c => c.short('steerLeft', 5)],
  ])('still gets round the one before it after %s while it waits there', (_, moves, does) => {
    const c = parked(moves)
    const road = { comes: true }
    meeting(c, () => road.comes, true)
    c.alone.cruise.go()
    c.wait(1.5)
    does(c)
    c.wait(0.5)
    expect([c.alone.cruise.keep, c.alone.lane.yields > 0, right(c) > 5.4]).toEqual([9, true, true])
    road.comes = false
    expect(bump(c, 6)).toBeLessThan(0.6)
    expect([right(c), c.game.ride.z < 4]).toEqual([expect.closeTo(LANE, 0), true])
  })

  it.each<[string, Moves, (c: Hand) => void]>([
    ['Go', 'arrows', c => c.alone.cruise.go()],
    ['the left arrow', 'arrows', c => c.aside(-1)],
    ['a tap', 'tap', c => c.aside(-1)],
    ['a push', 'stick', c => c.aside(-1)],
  ])('waits a moment for somebody who has just begun to leave the place before it: %s', (_, moves, goes) => {
    const c = parked(moves)
    c.wait(0.5)
    // They have just moved, so they count as somebody who drives.
    sees(c, now => ({
      ...now,
      far(from, way, most, stays) {
        const free = now.far(from, way, most, stays)
        return stays && way.z < 0 && from.x > 42.3 ? Number.POSITIVE_INFINITY : free
      },
    }))
    c.wait(0.1)
    goes(c)
    c.wait(2)
    expect([c.alone.lane.yields > 0, right(c) > 5.4]).toEqual([true, true])
    // By then they are gone, or have parked once more.
    c.wait(1.5)
    expect(c.alone.lane.yields).toBe(0)
  })

  it.each(['arrows', 'tap', 'stick'] as const)(
    'waits for those who sit in the cars beside it, however long they have stood there: %s',
    moves => {
      const queue = [-6, 0, 6].map(z => car({ x: RIGHT, z: 20 + z }))
      const more = [car({ x: KERB, z: 13.5 }), car({ x: KERB, z: 26.6 }), ...queue]
      for (const go of [(c: Hand) => c.alone.cruise.go(), (c: Hand) => c.aside(-1)]) {
        const c = hand(city({ x: KERB, z: 20, heading: 0 }, { more }), moves)
        c.game.drives(...queue.map(({ id }) => id))
        c.wait(21)
        go(c)
        expect(bump(c, 24)).toBeLessThan(0.6)
        // So it has not even come near them. And nobody is told that they have to do anything about that.
        expect([right(c) > 5, c.alone.tight, c.alone.clears]).toEqual([true, false, true])
        for (const { id } of queue) c.game.remove(id)
        expect(bump(c, 8)).toBeLessThan(0.6)
        expect(right(c)).toBeCloseTo(LANE, 0)
        expect(c.game.ride.z).toBeLessThan(4)
      }
    },
  )

  it.each(['arrows', 'tap', 'stick'] as const)(
    'does not wait for somebody who sits in the car right before it there, whichever way that looks: %s',
    moves => {
      for (const [turned, gap, stood] of [
        [0, 0.8, 0.5],
        [0, 4, 0.5],
        [180, 2, 0.5],
        [180, 4, 21],
      ])
        for (const go of [(c: Hand) => c.alone.cruise.go(), (c: Hand) => c.aside(-1)]) {
          const before = { ...car({ x: KERB, z: 20 - 4.3 - gap, turned }), id: 'theirs' }
          const c = hand(city({ x: KERB, z: 20, heading: 0 }, { more: [before, car({ x: KERB, z: 26.5 })] }), moves)
          c.game.drives('theirs')
          c.wait(stood)
          go(c)
          expect(bump(c, 6)).toBeLessThan(0.6)
          expect([turned, gap, right(c), c.game.ride.z < 4]).toEqual([turned, gap, expect.closeTo(LANE, 0), true])
        }
    },
  )

  it.each(['arrows', 'tap'] as const)('touches them only softly where it has hardly any room to get out: %s', moves => {
    const more = [{ ...car({ x: KERB, z: 15.2 }), id: 'theirs' }, car({ x: KERB, z: 24.6 })]
    for (const go of [(c: Hand) => c.alone.cruise.go(), (c: Hand) => c.aside(-1)]) {
      const c = hand(city({ x: KERB, z: 20, heading: 0 }, { more }), moves)
      c.game.drives('theirs')
      go(c)
      expect(bump(c, 9)).toBeLessThan(0.6)
      expect([right(c), c.game.ride.z < 8]).toEqual([expect.closeTo(LANE, 0), true])
    }
  })

  it.each(['arrows', 'tap'] as const)(
    'notes the next crossing when somebody says a side while it waits there: %s',
    moves => {
      const queue = [-6, 0, 6].map(z => car({ x: RIGHT, z: 20 + z }))
      const more = [car({ x: KERB, z: 13.5 }), car({ x: KERB, z: 26.6 }), ...queue]
      for (const side of [-1, 1] as const) {
        const c = hand(city({ x: KERB, z: 20, heading: 0 }, { more }), moves)
        c.game.drives(...queue.map(({ id }) => id))
        c.alone.cruise.go()
        // By then they have stood there for longer than at any red light.
        c.wait(24)
        c.aside(side)
        c.wait(1)
        expect([side, c.alone.guide.turning?.side, right(c) > 5]).toEqual([side, side, true])
      }
    },
  )

  it('gets past a queue also when it has stopped behind that before it was quite in its lane', () => {
    for (const moves of ['arrows', 'tap', 'stick'] as const) {
      const c = hand(city({ x: RIGHT + 1.6, z: 12, heading: 0.24 }, { more: [car({ z: 5 }), car({ z: -2 })] }), moves)
      c.game.drives('car5')
      c.alone.cruise.go()
      c.wait(17)
      expect([c.alone.cruise.waits > 0, c.alone.offers]).toEqual([true, false])
      c.wait(4)
      expect(c.alone.offers).toBe(true)
      c.aside(-1)
      expect(bump(c, 15)).toBeLessThan(0.6)
      expect([moves, c.game.ride.z < -14, right(c)]).toEqual([moves, true, expect.closeTo(LANE, 0)])
    }
  })

  it('is not wedged in because it has let others drive past before somebody presses Back there', () => {
    const c = parked('arrows')
    const road = { comes: true }
    meeting(c, () => road.comes, true)
    c.alone.cruise.go()
    c.wait(2)
    expect([c.alone.lane.yields > 0, c.alone.cruise.waits > 2]).toEqual([true, true])
    c.alone.back()
    c.wait(2)
    expect([c.alone.cruise.backs, c.alone.cruise.waits > 2, c.alone.tight]).toEqual([true, true, false])
    road.comes = false
    c.alone.cruise.go()
    expect(bump(c, 6)).toBeLessThan(0.6)
    expect(right(c)).toBeCloseTo(LANE, 0)
  })

  it('gets out with Go also after somebody has pressed Back there, and touches nothing', () => {
    for (const [front, behind] of [
      [0.5, 0.5],
      [1, 1],
      [1, 3],
      [3, 1],
    ]) {
      const more = [car({ x: KERB, z: 20 - 4.3 - front }), car({ x: KERB, z: 20 + 4.3 + behind })]
      const c = hand(city({ x: KERB, z: 20, heading: 0 }, { more }), 'arrows')
      c.wait(0.3)
      c.short('brake')
      let most = bump(c, 2.5)
      c.short('gas')
      most = max(most, bump(c, 10))
      expect([front, behind, c.alone.tight, c.game.ride.z < 5]).toEqual([front, behind, false, true])
      expect(most).toBeLessThan(0.6)
    }
  })

  it('gets out only as long as they push when that is how they drive, also when they push to a side', () => {
    for (const [x, y] of [
      [-0.7, 0.3],
      [-0.3, 0.1],
      [0, 0.6],
    ] as const)
      for (const more of [[], [car({ x: KERB, z: 13.5 })]]) {
        const c = hand(city({ x: KERB, z: 20, heading: 0 }, { more }), 'stick', true, false)
        c.wait(0.5)
        c.pushed(x, y, 4.5)
        expect([x, more.length, right(c)]).toEqual([x, more.length, expect.closeTo(LANE, 0)])
        c.wait(4)
        expect([x, more.length, c.alone.cruise.keep, abs(c.game.ride.speed) < 0.5]).toEqual([x, more.length, 0, true])
      }
  })

  it.each<[string, Moves, (c: Hand) => void]>([
    ['nobody presses anything', 'arrows', () => {}],
    ['somebody presses the left arrow', 'arrows', c => c.aside(-1)],
    ['somebody taps on the left', 'tap', c => c.aside(-1)],
    ['somebody pushes the stick to the left', 'stick', c => c.aside(-1)],
    ['somebody chooses it once more', 'tap', c => c.round()],
  ])('turns round only when nobody comes along either lane, and never gets onto the pavement: %s', (_, moves, more) => {
    for (const behind of [true, false]) {
      const c = parked(moves)
      const road = { comes: true }
      meeting(c, () => road.comes, behind)
      c.wait(0.5)
      c.round()
      let most = 0
      const see = () => (most = max(most, c.game.ride.x - 38))
      c.wait(3, see)
      more(c)
      c.wait(3, see)
      const waits = [right(c) > 5.4, c.alone.lane.yields > 0, c.alone.cruise.turns]
      expect([behind, ...waits]).toEqual([behind, true, true, true])
      road.comes = false
      c.wait(9, see)
      expect(most).toBeLessThan(6.5)
      expect(streetFor(c.game.ride)).toMatchObject({ way: { z: 1 }, right: expect.closeTo(LANE, 0) })
    }
  })

  it.each(['arrows', 'tap', 'stick'] as const)(
    'no longer turns round there when somebody says the other side while it waits: %s',
    moves => {
      // With a car right before it and behind it, and with none.
      for (const c of [parked(moves), hand(city({ x: KERB, z: 20, heading: 0 }), moves)]) {
        const road = { comes: true }
        meeting(c, () => road.comes, true)
        c.round()
        c.wait(2)
        c.aside(1)
        expect(c.alone.cruise.turns).toBe(false)
        road.comes = false
        expect(bump(c, 6)).toBeLessThan(0.6)
        expect([right(c), c.game.ride.z < 4]).toEqual([expect.closeTo(LANE, 0), true])
      }
    },
  )

  it('goes on with the left arrow or any push also after Back, close to the one behind it', () => {
    const ways: [Moves, (c: Hand) => void][] = [
      ['arrows', c => c.aside(-1)],
      ...[-0.5, 0, 0.5].map((x): [Moves, (c: Hand) => void] => ['stick', c => c.pushed(x, 0.3)]),
      ['stick', c => c.pushed(0.5, 0)],
    ]
    for (const [moves, press] of ways)
      for (const more of [[car({ x: KERB, z: 13.5 })], []])
        for (const seconds of [0.1, 3]) {
          const c = hand(city({ x: KERB, z: 20, heading: 0 }, { more: [...more, car({ x: KERB, z: 25.3 })] }), moves)
          c.alone.back()
          c.wait(seconds)
          expect(c.alone.cruise.keep).toBe(-2)
          press(c)
          expect(bump(c, 9)).toBeLessThan(0.6)
          const at = [moves, more.length, seconds]
          expect([...at, right(c), c.game.ride.z < 4]).toEqual([...at, expect.closeTo(LANE, 0), true])
        }
  })

  it('is not there in a crossing, however far to the right, so a push to the side turns it round the corner', () => {
    for (const x of [RIGHT + 0.4, 44.4])
      for (const side of [-1, 1])
        for (const goes of [true, false]) {
          // The last crossing in the north, where the car stands because no street leads on.
          const c = hand(city({ x, z: -261, heading: 0 }), 'stick')
          if (goes) c.alone.cruise.go()
          c.wait(1.5)
          expect([x, side, goes, abs(c.game.ride.speed) < 0.1]).toEqual([x, side, goes, true])
          // As long as it takes until the car has come round.
          c.push(side * 0.8, 0.6)
          for (let i = 0; i < 240 && streetFor(c.game.ride)?.way.x !== side; i++) c.wait(STEP)
          c.push(0, 0)
          c.wait(10)
          const street = streetFor(c.game.ride)!
          expect([x, side, goes, street.way.x, street.right]).toEqual([x, side, goes, side, expect.closeTo(LANE, 0)])
        }
  })

  it('is not there in a crossing, so the left arrow means that corner, and only Go makes the car drive', () => {
    for (const [z, turning] of [
      [-33, -1],
      // Before the crossing it is there, and the arrow is like Go.
      [-20, undefined],
    ] as const) {
      const c = hand(city({ x: KERB, z, heading: 0 }), 'arrows')
      c.aside(-1)
      const { guide, cruise } = c.alone
      expect([z, guide.turning?.side, cruise.keep > 0]).toEqual([z, turning, !turning])
      c.alone.cruise.go()
      c.wait(6)
      expect([z, streetFor(c.game.ride)?.way.x]).toEqual([z, turning ?? 0])
    }
  })

  it('is not there in a crossing, so it makes room for somebody who waits for it also as far to the right', () => {
    for (const moves of ['arrows', 'tap', 'stick'] as const) {
      const theirs = car({ x: KERB, z: -41, turned: 180 })
      const c = hand(city({ x: KERB, z: -34, heading: 0 }, { more: [theirs] }), moves)
      c.game.drives(theirs.id)
      c.alone.cruise.go()
      expect([moves, goes(c, 5).often]).toEqual([moves, 1])
    }
  })

  it('has nothing to wait for any more when somebody switches the help off', () => {
    const c = parked('arrows')
    meeting(c, () => true, true)
    c.alone.cruise.go()
    c.wait(2)
    expect(c.alone.clears).toBe(true)
    c.alone.drive({ push: { x: 0, y: 0 }, brake: 0, handbrake: false, keeps: true }, c.game.ride, {
      moves: 'arrows',
      helps: false,
    })
    expect(c.alone.clears).toBe(false)
  })

  it('waits there for anybody on foot, but in its lane somebody has to say what they can do about them', () => {
    for (const [x, z, clears] of [
      [KERB, 0, true],
      [RIGHT, 0, false],
      // As far to the right in a crossing, where nobody is parked.
      [KERB, 38, false],
    ] as const) {
      const c = hand(city({ x, z, heading: 0 }), 'arrows')
      // Nobody on foot counts as something that stays there.
      sees(c, now => ({
        ...now,
        far: (from, way, most, stays) => {
          const free = now.far(from, way, most, stays)
          return stays || way.z > -0.9 ? free : Math.min(free, max(0, from.z - z + 6))
        },
      }))
      c.alone.cruise.go()
      c.wait(23)
      const { cruise } = c.alone
      expect([x, z, cruise.halts, cruise.stuck, c.alone.clears]).toEqual([x, z, false, true, clears])
    }
  })

  it('says what one can do when the whole street is closed beside it', () => {
    const more = [car({ x: KERB, z: 13.5 }), wall(14, { x: 38, z: 8.5 })]
    const c = hand(city({ x: KERB, z: 20, heading: 0 }, { more }), 'arrows')
    c.alone.cruise.go()
    c.wait(25)
    expect([c.alone.cruise.halts, c.alone.clears]).toEqual([true, false])
  })

  it.each<[string, Moves, (c: Hand) => void]>([
    ['the left arrow', 'arrows', c => c.aside(-1)],
    ['a push to the left', 'stick', c => c.pushed(-0.7, 0.3)],
    ['a light push', 'stick', c => c.pushed(-0.2, 0.15)],
  ])('gets out also with nothing but %s, whether something stands before it or not', (_, moves, goes) => {
    for (const more of [[car({ x: KERB, z: 13.5 })], [car({ x: KERB, z: 2 })], []]) {
      const c = hand(city({ x: KERB, z: 20, heading: 0 }, { more }), moves)
      c.wait(0.5)
      goes(c)
      expect(bump(c, 6)).toBeLessThan(0.6)
      expect([more.length, right(c)]).toEqual([more.length, expect.closeTo(LANE, 0)])
      expect(c.game.ride.z).toBeLessThan(0)
    }
  })

  it('stays there when somebody says to the right, which means the next crossing', () => {
    const c = hand(city({ x: KERB, z: 20, heading: 0 }), 'arrows')
    c.aside(1)
    c.wait(2)
    expect([c.alone.cruise.keep, c.alone.guide.turning?.side]).toEqual([0, 1])
  })

  it('does not go on by itself for somebody who wants to drive only as long as they push', () => {
    const c = hand(city({ x: KERB, z: 20, heading: 0 }), 'stick', true, false)
    c.pushed(-0.5, 0.5)
    c.wait(3)
    expect(c.alone.cruise.keep).toBe(0)
    expect(c.game.ride.speed).toBeLessThan(0.3)
  })

  it.each<Moves>(['arrows', 'tap'])('touches nobody either when somebody goes back a little first: %s', moves => {
    const c = parked(moves)
    if (moves === 'arrows') c.short('brake')
    else c.alone.back()
    c.wait(1)
    if (moves === 'arrows') c.short('gas')
    else {
      c.alone.roll()
      c.wait(0.5)
      c.alone.roll()
    }
    expect(bump(c, 8)).toBeLessThan(0.6)
    expect(c.game.ride.z).toBeLessThan(4)
  })

  it('lets those drive past who come from behind, and then goes', () => {
    // After so many seconds somebody comes along in this city.
    const c = parked('arrows', { cars: 96, seed: 3 })
    c.game.pass(8)
    c.alone.cruise.go()
    let waits = 0
    const most = bump(c, 7, () => (waits += +(c.game.ride.speed < 0.3 && right(c) > LANE + 2)))
    expect(waits * STEP).toBeGreaterThan(2)
    expect(most).toBeLessThan(0.6)
    expect(abs(right(c) - LANE)).toBeLessThan(0.5)
  })
})

describe('somebody in a crossing who waits for this car', () => {
  const turnsOff = { x: 37, z: -40, turned: 215 }
  const places = [turnsOff, { x: 38.6, z: -40.5, turned: 225 }, { x: 39.6, z: -40.6, turned: 245 }]
  const noseToNose = { x: 40.2, z: -42, turned: 180 }
  const theirs = (at: typeof turnsOff) => ({ ...car(at), id: 'theirs' })

  /** The car comes to that crossing, and is to go this way there. */
  function comes(moves: Moves, at: typeof turnsOff, side: number, more: object[] = [], z = -12) {
    const c = hand(north([theirs(at), ...more], { z }), moves)
    c.game.drives('theirs')
    c.alone.cruise.go()
    c.wait(0.3)
    if (side) c.aside(side)
    return c
  }
  /** As soon as the car is on its way ahead again they drive on. Says how the car stood by then, and how often it went back. */
  function makesWay(c: Hand, seconds: number) {
    let [stood, was] = [undefined as unknown, false]
    const most = bump(c, seconds, () => {
      const back = c.alone.cruise.keep < 0
      if (was && !back && !stood) {
        const { next, right, turned } = streetFor(c.game.ride)!
        stood = [next, right, turned]
        c.game.remove('theirs')
      }
      was = back
    })
    return { stood, most }
  }
  /** All of it is before the crossing, straight, and in its lane. */
  const before = [expect.closeTo(9.4, 0), expect.closeTo(LANE, 0), expect.closeTo(0, 1)]
  /** The car has begun to make room for them, so many seconds ago. */
  function begins(c: Hand, ago: number) {
    for (let i = 0; i < 600 && !c.alone.makes; i++) c.wait(STEP)
    c.wait(ago)
    expect(c.alone.makes).toBe(true)
  }
  /**
   * They drive on as soon as the car is out of their way. Gives where it is at last, from the middle of the crossing, and how
   * often it has begun to go back after this.
   */
  function leaves(c: Hand, seconds: number) {
    let [there, often, was] = [true, 0, true]
    c.wait(seconds, () => {
      const back = c.alone.cruise.keep < 0
      if (back && !was) often++
      was = back
      if (!there || abs(streetFor(c.game.ride)!.next - 12) > 3) return
      there = false
      c.game.remove('theirs')
    })
    const { x, z } = c.game.ride
    return { there, often, east: x - 38, south: z + 38 }
  }

  it.each(['arrows', 'tap'] as const)('gets room, and then the car takes its corner all the same: %s', moves => {
    for (const at of [...places, noseToNose]) {
      const c = comes(moves, at, -1)
      const { stood, most } = makesWay(c, 18)
      expect([at, stood, most < 0.6]).toEqual([at, before, true])
      const { x, z } = c.game.ride
      expect([at, x < 10, z]).toEqual([at, true, expect.closeTo(-38 - LANE, 0)])
    }
  })

  it.each(['arrows', 'tap', 'stick'] as const)('gets room also when the car goes straight on: %s', moves => {
    for (const at of [places[1], places[2], noseToNose]) {
      const c = comes(moves, at, 0)
      const { stood, most } = makesWay(c, 16)
      expect([at, stood, most < 0.6]).toEqual([at, before, true])
      expect([at, right(c), c.game.ride.z < -60]).toEqual([at, expect.closeTo(LANE, 0), true])
    }
  })

  it('gets room also when only the nose of the car is in there', () => {
    for (const z of [-29, -30, -31]) {
      const c = comes('arrows', { x: RIGHT, z: z - 5.5, turned: 180 }, 0, [], z)
      expect([z, makesWay(c, 8).stood]).toEqual([z, before])
    }
  })

  it('gets room also when the car is nearly round its corner, and then it drives straight back', () => {
    for (const at of [
      { x: 32, z: -40, turned: 260 },
      { x: 33, z: -40, turned: 220 },
    ]) {
      const c = comes('arrows', at, -1)
      // To the left, which is where it has turned. Backwards, the wheel of somebody who drives round the corner would turn it
      // far to the other side.
      let least = PI
      const { often } = goes(c, 14, () => {
        if (c.alone.cruise.keep < 0) least = Math.min(least, c.game.ride.heading)
      })
      expect([at, often > 0, least > 0.5]).toEqual([at, true, true])
    }
  })

  it.each(['arrows', 'tap'] as const)(
    'gets room also when somebody makes the car go on before it is out of there: %s',
    moves => {
      const says: [string, (c: Hand) => void][] = [
        ['the same side', c => c.aside(-1)],
        ['Go', c => c.alone.cruise.go()],
        ['Boost', c => c.short('boost')],
        ['the upper arrow', c => c.short('gas')],
      ]
      for (const [what, does] of says) {
        const c = comes(moves, turnsOff, -1)
        begins(c, 0.5)
        does(c)
        const { there, east } = leaves(c, 13)
        expect([what, there, east < -14]).toEqual([what, false, true])
      }
    },
  )

  it.each(['arrows', 'tap'] as const)(
    'gets room, and a side that somebody says meanwhile is where the car goes: %s',
    moves => {
      for (const [first, then, way] of [
        [0, -1, -1],
        [0, 1, 1],
        // The other arrow only takes the corner back. A tap on the other side means that one.
        [-1, 1, moves === 'tap' ? 1 : 0],
      ]) {
        const c = comes(moves, first ? turnsOff : places[1], first)
        begins(c, 1)
        c.aside(then)
        const { there, often, east, south } = leaves(c, 11)
        // To say that does not make it go on before it is out of there.
        expect([first, then, there, often]).toEqual([first, then, false, 0])
        expect([first, then, Math.sign(Math.round(east / 9)), south < 9]).toEqual([first, then, way, true])
      }
    },
  )

  it.each(['arrows', 'tap'] as const)(
    'may drive on only after the car has tried to get past them, and it turns off there all the same: %s',
    moves => {
      for (const [at, later] of [
        [turnsOff, 3.5],
        [turnsOff, 6],
        [turnsOff, 10],
        [{ x: 37, z: -41.5, turned: 215 }, 3],
      ] as const) {
        const c = comes(moves, at, -1)
        begins(c, 0)
        while (c.alone.makes) c.wait(STEP)
        c.wait(later)
        // It no longer holds the corner by then, but still means to take it.
        expect([at, later, c.alone.guide.turning ?? c.alone.guide.after]).toMatchObject([at, later, { side: -1 }])
        c.game.remove('theirs')
        expect(bump(c, 12)).toBeLessThan(0.6)
        const { x, z } = c.game.ride
        expect([at, later, x < 20, z]).toEqual([at, later, true, expect.closeTo(-38 - LANE, 0)])
      }
    },
  )

  it.each(['arrows', 'tap'] as const)(
    'may never drive on, and stand in the way round the corner. Then the car takes the next one: %s',
    moves => {
      const c = comes(moves, { x: 35, z: -41.5, turned: 215 }, -1)
      for (let i = 0; i < 40 * 60 && c.game.ride.x > 20; i++) c.wait(STEP)
      expect([c.game.ride.x < 20, c.game.ride.z]).toEqual([true, expect.closeTo(-114 - LANE, 0)])
    },
  )

  it('never drives on, and one press to the right gets the car past them although it wants to the left', () => {
    for (const moves of ['arrows', 'tap'] as const) {
      const c = comes(moves, { x: 40.58, z: -39.4, turned: 204 }, -1, [], -2)
      for (let i = 0; i < 900 && !c.alone.offers; i++) c.wait(STEP)
      c.aside(1)
      // Beside them it cannot get round this corner.
      expect(bump(c, 17)).toBeLessThan(0.6)
      const { x, z } = c.game.ride
      expect([moves, x < 20, z]).toEqual([moves, true, expect.closeTo(-114 - LANE, 0)])
    }
  })

  it('gets room, and a side means the corner also as long as they are right before the car', () => {
    for (const [moves, at, z, first, then, ago] of [
      ['tap', { x: 40.6, z: -35.3, turned: 180 }, -1, -1, 1, 0.24],
      ['arrows', { x: 39.28, z: -33.93, turned: 125 }, -11.6, -1, -1, 0.09],
    ] as const) {
      const c = comes(moves, at, first, [], z)
      begins(c, ago)
      c.aside(then)
      expect([moves, c.alone.aside, c.alone.guide.turning?.side]).toEqual([moves, 0, then])
    }
  })

  it.each(['arrows', 'tap'] as const)(
    'gets room, and a side means this crossing also for a car that has got past something before that: %s',
    moves => {
      for (const side of [-1, 1]) {
        const c = hand(north([theirs(places[1]), car({ z: -27 })], { z: -12 }), moves)
        c.game.drives('theirs')
        c.alone.cruise.go()
        for (let i = 0; i < 600 && c.alone.cruise.waits < 40; i++) c.wait(STEP)
        c.aside(-1)
        c.until(8)
        begins(c, 0.3)
        c.aside(side)
        c.wait(1.5)
        c.game.remove('theirs')
        c.wait(9)
        const { x, z } = c.game.ride
        expect([side, (x - 38) * side > 16, z]).toEqual([side, true, expect.closeTo(-38 + side * LANE, 0)])
      }
    },
  )

  it.each([
    // In a crossing an arrow only steers a little.
    ['arrows', undefined],
    ['tap', { middle: { z: expect.closeTo(-114) } }],
  ] as const)(
    'gets room, and whoever has said a side too late for this crossing can say it once more: %s',
    (...[moves, late]) => {
      const c = comes(moves, noseToNose, 0)
      c.until(8.2)
      c.aside(1)
      expect({ corner: c.alone.guide.turning }).toMatchObject({ corner: late })
      begins(c, 0.4)
      c.aside(1)
      expect(c.alone.guide.turning).toMatchObject({ side: 1, middle: { z: expect.closeTo(-38) } })
      const { there, east } = leaves(c, 12)
      expect([there, east > 14]).toEqual([false, true])
    },
  )

  it('gets room also when a thumb on the stick pulls a little just then, but not when it pulls firmly', () => {
    for (const [y, makes] of [
      [-0.42, true],
      [-0.5, true],
      [-0.58, true],
      [-0.7, false],
    ] as const) {
      const c = comes('stick', noseToNose, 0)
      begins(c, 0.3)
      c.pushed(0, y, 0.2)
      expect([y, c.alone.makes, c.alone.cruise.keep < 0]).toEqual([y, makes, makes])
      if (makes) expect(leaves(c, 12)).toMatchObject({ there: false, south: expect.closeTo(-50, -2) })
    }
  })

  it.each([
    [{ x: 35.7, z: -38.3, turned: 264 }, 1],
    [{ x: 35.7, z: -38.3, turned: 274 }, 1],
    // It comes so near to this one that it has to go on all the same, and to this one that it must not be any faster.
    [{ x: 36.5, z: -38.3, turned: 220 }, 1],
    [{ x: 35.7, z: -39.5, turned: 294 }, 2],
    // On its way past this one it is beside them after the second go, which is no reason to begin anew.
    [{ x: 35.1, z: -38.9, turned: 274 }, 2],
  ])('may be away, and never drive on: then the car creeps past them round its corner: %o after %d', (at, times) => {
    const c = comes('arrows', at, -1, [], -10)
    let [often, was] = [0, false]
    const most = bump(c, 20, () => {
      const back = c.alone.cruise.keep < 0
      if (back && !was) often++
      was = back
    })
    expect([often, most < 0.6, c.game.ride.x < 20]).toEqual([times, true, true])
  })

  it('may never drive on, which says nothing about whoever waits in the next crossing', () => {
    // They stand in that one, in the west, as some of the others here do in this one.
    for (const at of [
      { x: -40, z: -37, turned: 305 },
      { x: -42, z: -40.2, turned: 270 },
    ]) {
      const [met, free] = [true, false].map(first => {
        const more = [theirs({ x: 35.7, z: -38.3, turned: 264 }), { ...car(at), id: 'next' }]
        const c = hand(north(more, { z: -10 }), 'arrows')
        if (first) c.game.drives('theirs')
        else c.game.remove('theirs')
        c.alone.cruise.go()
        c.wait(0.3)
        c.aside(-1)
        while (c.game.ride.x > 10) c.wait(STEP)
        c.game.drives('next')
        c.aside(-1)
        begins(c, 0)
        return c.game.ride
      })
      expect([at, met.x, met.z]).toEqual([at, expect.closeTo(free.x, 1), expect.closeTo(free.z, 1)])
    }
  })

  it('may not drive on at once: after Stop and Go the car makes room once more', () => {
    const c = comes('arrows', { x: 37.5, z: -41.5, turned: 245 }, -1)
    expect(goes(c, 20).often).toBe(1)
    c.alone.roll()
    c.wait(1)
    c.alone.roll()
    begins(c, 0)
    const { there, east } = leaves(c, 10)
    expect([there, east < -14]).toEqual([false, true])
  })

  it('may be away as well when the car has had hardly any room in a queue before that, and it still gets round', () => {
    for (const at of [
      { x: 35, z: -42, turned: 240 },
      { x: 36, z: -42, turned: 235 },
    ]) {
      const c = between(1.3, 0.5, 'arrows', { more: [theirs(at)] })
      c.game.drives('theirs')
      c.aside(-1)
      while (c.game.ride.z > -12) c.wait(STEP)
      c.aside(-1)
      expect([at.x, bump(c, 17) < 0.6, c.game.ride.x < 24]).toEqual([at.x, true, true])
    }
  })

  it('may sit in a car that is parked round the corner. Then the car does not drive back over the whole crossing', () => {
    for (const [off, far] of [
      [5.5, 8.5],
      [5.75, 8],
    ]) {
      const c = hand(north([theirs({ x: 38 - far, z: -38 - off, turned: 90 })], { z: -6 }), 'arrows')
      c.game.drives('theirs')
      // Nobody stands for so long because of a light.
      c.wait(21)
      c.alone.cruise.go()
      c.wait(0.3)
      c.aside(-1)
      let east = 0
      c.wait(3)
      c.wait(8, () => (east = max(east, c.game.ride.x)))
      expect([off, far, east < 42, c.game.ride.x < 20]).toEqual([off, far, true, true])
    }
  })

  it.each(['arrows', 'tap'] as const)(
    'may have left their car there, and it stands in the way round the corner: %s',
    moves => {
      for (const at of [
        { x: 35.2, z: -40, turned: 329 },
        { x: 36.2, z: -39.5, turned: 329 },
      ]) {
        const c = hand(north([car(at)], { z: -10 }), moves)
        c.alone.cruise.go()
        c.wait(0.3)
        c.aside(-1)
        expect([at.x, bump(c, 11) < 0.6, c.game.ride.x < 20]).toEqual([at.x, true, true])
      }
    },
  )

  it('may come back each time, but the car does not go back more than eight times. In the next crossing it does', () => {
    const next = { ...theirs(turnsOff), pos: [37, 0, -116] }
    const c = hand(north([next], { z: -20 }), 'arrows')
    c.game.drives('theirs')
    // Never at the same place again, or the car would know by the second time that it is of no use.
    let front = -42
    faces(c, RIGHT, () => front)
    c.alone.cruise.go()
    let was = false
    const { often } = goes(c, 80, () => {
      const back = c.alone.cruise.keep < 0
      if (was && !back) front += 0.3
      was = back
    })
    expect([often, c.alone.offers]).toEqual([8, true])
    // There it is somebody else.
    front = -999
    while (c.game.ride.z > -90) c.wait(STEP)
    c.aside(-1)
    begins(c, 0)
    const { there, east } = leaves(c, 10)
    expect([there, east < -14]).toEqual([false, true])
  })

  it('gets room also from somebody who steers round the corner with the stick, and lets go of it then', () => {
    for (const at of [places[0], places[2]]) {
      const c = comes('stick', at, 0)
      c.until(4)
      c.pushed(-0.7, 0.35, 1.2)
      expect([at, makesWay(c, 12).stood]).toEqual([at, before])
    }
  })

  it('gets room also from a car that somebody has turned into the other street by hand. It still goes there', () => {
    // In the middle of the city, and where it ends.
    for (const middle of [-38, -266])
      for (const turned of [70, 76]) {
        const at = { x: 39.7, z: middle + 4.5, heading: (turned / 180) * PI }
        const c = hand(city(at, { more: [theirs({ x: 31.8, z: middle + 2.5, turned: 260 })] }), 'stick')
        c.game.drives('theirs')
        c.alone.cruise.go()
        begins(c, 0)
        c.wait(1.2)
        c.game.remove('theirs')
        c.wait(5)
        expect([middle, turned, c.game.ride.x < 24]).toEqual([middle, turned, true])
      }
  })

  it('gets room also from a car in the other lane, for which they wait in its own one', () => {
    const at = { x: 37.72, z: -37.4, heading: (-23 / 180) * PI }
    const c = hand(city(at, { more: [theirs({ x: 42.57, z: -40.12, turned: 105 })] }), 'stick')
    c.game.drives('theirs')
    c.alone.cruise.go()
    begins(c, 0)
    const { there, south } = leaves(c, 12)
    expect([there, right(c), south < -20]).toEqual([false, expect.closeTo(LANE, 0), true])
  })

  it.each(['arrows', 'tap', 'stick'] as const)(
    'is nose to nose with a car in the other lane, beside a row of empty ones. That waits for a press: %s',
    moves => {
      const row = [-31, -38.4, -45.8, -53.2].map(z => car({ z }))
      const c = hand(city({ x: LEFT, z: -33, heading: 0 }, { more: row }), moves)
      const comes = follows(c, 1.6)
      c.alone.cruise.go()
      expect([goes(c, 3, comes).often, c.alone.offers]).toEqual([0, true])
      c.aside(-1)
      expect(goes(c, 14, comes).often).toBe(1)
      expect([right(c), c.game.ride.z < -60]).toEqual([expect.closeTo(LANE, 0), true])
    },
  )

  it('may be in the way to a place behind them that somebody has tapped after Back. One press gets the car past them', () => {
    for (const at of [places[1], places[2], noseToNose]) {
      const c = comes('tap', at, 0, [], -24)
      c.alone.back()
      c.wait(1)
      c.tap(38, -70)
      expect([at, goes(c, 12).often, c.alone.offers]).toEqual([at, 0, true])
      c.aside(-1)
      expect(bump(c, 16)).toBeLessThan(0.6)
      expect([at, c.game.ride.z < -48]).toEqual([at, true])
    }
  })

  it('has somebody behind them to wait for, or sits there for ever: then the car goes back no more than twice', () => {
    for (const at of [places[1], places[2], noseToNose])
      for (const side of [-1, 0]) {
        const c = comes('arrows', at, side)
        const { often } = goes(c, 40)
        expect([at, side, often > 0, often < 3, c.alone.offers]).toEqual([at, side, true, true, true])
        // One press gets it past them even so.
        c.aside(-1)
        expect(bump(c, 16)).toBeLessThan(0.6)
        expect([at, side, c.game.ride.z < -48]).toEqual([at, side, true])
      }
  })

  it('is the one who has to make room when somebody else stands right behind the car', () => {
    const behind = (far: number) => ({ ...car({ z: -34 + 1.95 + far + 2.35 }), id: 'behind' })
    for (const [far, room] of [
      [1.5, false],
      [4, true],
    ] as const) {
      const c = comes('arrows', noseToNose, 0, [behind(far)], -34)
      c.game.drives('theirs', 'behind')
      expect([far, goes(c, 8).often > 0, c.alone.offers]).toEqual([far, room, true])
    }
  })

  it.each([-1, 0, 1])('is nobody in a queue that stands beyond it, however long that takes: %d', side => {
    const places = {
      [-1]: (far: number) => ({ x: 38 - far, z: -38 - LANE, turned: 90 }),
      0: (far: number) => ({ z: -38 - far }),
      1: (far: number) => ({ x: 38 + far, z: -38 + LANE, turned: -90 }),
    }
    for (const first of [9, 12]) {
      const queue = [0, 6, 12].map(more => ({ ...car(places[side as 0](first + more)), id: `queue${more}` }))
      const c = hand(north(queue, { z: -12 }), 'arrows')
      c.game.drives(...queue.map(({ id }) => id))
      c.wait(12)
      c.alone.cruise.go()
      c.wait(0.3)
      if (side) c.aside(side)
      expect([side, first, goes(c, 26).often]).toEqual([side, first, 0])
      expect([side, first, c.alone.cruise.waits > 600]).toEqual([side, first, true])
    }
  })

  it.each(['arrows', 'tap', 'stick'] as const)(
    'never gets the car out of the city, where that ends there: %s',
    moves => {
      // The last crossing in the south is at 266.
      for (const z of [266, 264, 260]) {
        const c = hand(city({ x: LEFT, z, heading: 0 }), moves)
        const comes = follows(c)
        c.alone.cruise.go()
        let south = 0
        c.wait(14, () => {
          comes()
          south = max(south, c.game.ride.z)
        })
        expect([z, south < 275, right(c), c.game.ride.z < z - 8]).toEqual([z, true, expect.closeTo(LANE, 0), true])
      }
      // In its own lane it is the same, also for somebody who never drives on.
      const c = comes(moves, { x: 39.04, z: 261.62, turned: 146 }, 0, [], 268)
      let south = 0
      expect(goes(c, 14, () => (south = max(south, c.game.ride.z))).often).toBeGreaterThan(0)
      expect(south).toBeLessThan(275)
    },
  )
})
