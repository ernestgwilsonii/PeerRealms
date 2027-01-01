/** Past something that stands in the street, with a single press, in the real simulation. */
import { afterEach, describe, expect, it } from 'vitest'
import { Guide } from '../../../web/src/input/guide.ts'
import { Lane } from '../../../web/src/input/lane.ts'
import { isBefore, isBeside, lineBeside, meets, stands } from '../../../web/src/input/past.ts'
import { type Ride, roomFor, streetFor } from '../../../web/src/input/ride.ts'
import type { Moves } from '../../../web/src/input/settings.ts'
import { hand as drives, type Hand, LANE, STEP } from '../../helpers/hand.ts'
import { city, type Driver, field } from '../../helpers/ride.ts'
import { dice, shaking, thumbs } from '../../helpers/thumbs.ts'

const { PI, abs, hypot, max, sin } = Math
/** The lane that leads north, the one beside it, and where cars are parked. */
const [LEFT, RIGHT, KERB] = [38 - LANE, 38 + LANE, 43.6]

const games: Driver[] = []
afterEach(() => {
  for (const game of games.splice(0)) game.free()
})
const kept = (game: Driver) => {
  games.push(game)
  return game
}
const hand = (game: Driver, moves: Moves, helps?: boolean, keeps?: boolean) => drives(kept(game), moves, helps, keeps)
/** The thumb rests on the stick for so long, and trembles. */
function rests(c: Hand, seconds: number, seed: number) {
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
const car = ({ x = RIGHT, z = 0, turned = 0 } = {}) => ({
  id: `car${z}`,
  kind: 'car',
  pos: [x, 0, z],
  rot: [0, turned, 0],
})
/** As thin as a lamp. */
const post = (x: number, z = 0) => ({
  id: `post${x}`,
  kind: 'cylinder',
  pos: [x, 2, z],
  size: [0.2, 4, 0.2],
})
const wall = (wide: number, { x = RIGHT, z = 0 } = {}) => ({
  id: `wall${x}${z}`,
  kind: 'box',
  pos: [x, 1, z],
  size: [wide, 2, 0.6],
})
const north = (more: object[], { z = 24, ...how } = {}) => city({ x: RIGHT, z, heading: 0 }, { more, ...how })

/** Somebody has said Go, and the car stands before that thing. */
function before(more: object[], moves: Moves = 'arrows', how = {}) {
  const c = hand(north(more, how), moves)
  c.alone.cruise.go()
  for (let i = 0; i < 900 && c.alone.cruise.waits < 60; i++) c.wait(STEP)
  expect(c.alone.offers).toBe(true)
  return c
}

/** A car between two others. The nose is 2.35 metres before the middle of each, and the back 1.95 metres behind it. */
const between = (front: number, behind: number, moves: Moves, { x = RIGHT, more = [] as object[] } = {}) => {
  const others = [car({ x, z: 12 - 2.35 - front - 1.95 }), car({ x, z: 12 + 1.95 + behind + 2.35 })]
  const c = hand(north([...others, ...more], { z: 12 }), moves)
  c.alone.cruise.go()
  c.wait(2.5)
  return c
}

/** Drives on, and says how much speed the car has lost at most in one step. The brakes take less than half a metre per second. */
function bump(c: Hand, seconds: number, each = () => {}) {
  let [last, most] = [c.game.ride.speed, 0]
  c.wait(seconds, () => {
    const { speed } = c.game.ride
    most = max(most, abs(last - speed))
    last = speed
    each()
  })
  return most
}
const right = ({ game }: Hand) => streetFor(game.ride)!.right
/** From now on the car sees what this makes of it. */
function sees({ game }: Hand, changed: (now: Ride) => Ride) {
  const ride = () => Reflect.get(Object.getPrototypeOf(game), 'ride', game) as Ride
  Object.defineProperty(game, 'ride', { get: () => changed(ride()) })
}
/** Somebody comes the other way, twenty metres ahead, or from behind in the same lane, for as long as this says so. */
const meeting = (c: Hand, comes: () => boolean, behind = false) =>
  sees(c, now => ({
    ...now,
    far(from, way, most, stays) {
      const free = now.far(from, way, most, stays)
      const there = behind ? abs(from.x - RIGHT) < 1 && way.z > 0 : from.x < 37 && way.z < 0
      return !stays && comes() && there ? Math.min(20, free) : free
    },
  }))

describe('something in the street', () => {
  const look = (more: object[], at = {}) => {
    const { ride } = kept(north(more, { z: 12, ...at }))
    return { ride, street: streetFor(ride)! }
  }

  it.each<[string, object[], object, boolean]>([
    ['a car', [car()], {}, true],
    ['nothing', [], {}, false],
    ['a car farther ahead', [car({ z: -12 })], {}, false],
    ['a car in the other lane', [car({ x: LEFT })], {}, false],
    ['a car behind the next crossing', [car({ z: -48 })], { z: -28 }, false],
  ])('is there to get past, or not: %s', (_, more, at, there) => {
    const { ride, street } = look(more, at)
    expect(stands(ride, street)).toBe(there)
  })

  it.each<[string, object, number | undefined, number | undefined]>([
    ['a car', car(), 0, 4.7],
    ['a car that stands askew', car({ turned: 25 }), -0.6, 5.3],
    ['a wall, 4 metres wide', wall(4), -1, 5.7],
    ['a wall, 7 metres wide', wall(7), -2.6, undefined],
    ['a wall across the whole street', wall(14, { x: 38 }), undefined, undefined],
  ])('leaves a line beside it, or none: %s', (_, thing, toLeft, toRight) => {
    const { ride, street } = look([thing])
    for (const [side, line] of [
      [-1, toLeft],
      [1, toRight],
    ] as const) {
      const free = lineBeside(side, street, ride)
      if (line === undefined) expect(free).toBeUndefined()
      else expect(abs(free! - line)).toBeLessThan(0.35)
    }
  })

  it('leaves that line beside two cars as well, one after the other and not quite in a row', () => {
    const { ride, street } = look([car(), car({ x: RIGHT - 1, z: -6 })])
    expect(lineBeside(-1, street, ride)).toBeCloseTo(-1, 0)
  })

  it('is before the half of the nose on its side, until the car has turned away from it', () => {
    const before = (side: -1 | 1, x: number, { heading = 0, line = 0 } = {}) => {
      const { ride } = kept(city({ x, z: 4, heading }, { more: [car()] }))
      return isBefore({ side, line }, streetFor({ ...ride, heading: 0 })!, ride)
    }
    // On the way past to the left it is on the right, so the right half counts.
    expect(before(-1, RIGHT)).toBe(true)
    expect(before(-1, RIGHT - 1.5)).toBe(true)
    expect(before(-1, RIGHT - 2.6)).toBe(false)
    expect(before(1, RIGHT - 1.5, { line: 4.7 })).toBe(false)
    expect(before(-1, RIGHT - 1, { heading: 1.2 })).toBe(false)
  })

  it('is not taken for what stands beyond the way past it', () => {
    // A car on its way past the thing to the right has turned to the kerb, and there is a lamp.
    const { ride } = kept(city({ x: 42.6, z: 8, heading: -PI / 2 + 0.6 }, { more: [car(), post(45.6, 6)] }))
    expect(roomFor(ride, false, true, 3)).toBeLessThan(3)
    expect(isBefore({ side: 1, line: 4.7 }, streetFor({ ...ride, heading: 0 })!, ride)).toBe(false)
  })

  it('is right beside the front half of the car, and the car must not turn back towards it', () => {
    const at = (x: number, z: number): Ride => kept(city({ x, z, heading: 0 }, { more: [car()] })).ride
    // Past it on the left, so it is on the right.
    expect(isBeside(at(RIGHT - 2.1, 3), -1)).toBe(true)
    expect(isBeside(at(RIGHT + 2.1, 3), 1)).toBe(true)
    expect(isBeside(at(RIGHT - 2.1, 3), 1)).toBe(false)
    // There is room between them, or it is behind the car.
    expect(isBeside(at(RIGHT - 2.6, 3), -1)).toBe(false)
    expect(isBeside(at(RIGHT - 2.1, -4), -1)).toBe(false)
  })

  it('leaves a line also to a car that stands half on the pavement', () => {
    const { ride } = kept(city({ x: 44.2, z: 12, heading: 0 }, { more: [car({ x: KERB })] }))
    expect(abs(lineBeside(-1, streetFor(ride)!, ride)! - LANE)).toBeLessThan(0.35)
  })

  it('leaves the lane to somebody who comes from the kerb, and not a line right beside what is parked there', () => {
    const { ride } = kept(city({ x: KERB, z: 12, heading: 0 }, { more: [car({ x: KERB })] }))
    expect(abs(lineBeside(-1, streetFor(ride)!, ride)! - LANE)).toBeLessThan(0.35)
    const taken = kept(city({ x: KERB, z: 12, heading: 0 }, { more: [car({ x: KERB }), car({ z: -4 })] })).ride
    expect(abs(lineBeside(-1, streetFor(taken)!, taken)!)).toBeLessThan(0.35)
  })
})

/** As if all that stands there were driving, like the cars of the traffic: see road.ts. */
const driven = (ride: Ride): Ride => ({
  ...ride,
  far: (from, way, most, stays) => (stays ? most : ride.far(from, way, most)),
})

describe('those who drive', () => {
  const seen = (more: object[], x = RIGHT) => {
    const { ride } = kept(city({ x, z: 12, heading: 0 }, { more }))
    return { ride, street: streetFor(ride)! }
  }

  it('come the other way beside that line, or it is only something that stays there', () => {
    const { ride, street } = seen([car({ x: LEFT, z: -20 })])
    // It stands there with somebody in it, and with nobody.
    const both = { ...ride, far: (...[from, way, most]: Parameters<Ride['far']>) => ride.far(from, way, most) }
    const comes = driven(ride)
    expect(meets(0, street, comes)).toBe(true)
    expect(meets(-LANE, street, comes)).toBe(true)
    // Right beside the kerb there is room for both.
    expect(meets(LANE, street, comes)).toBe(false)
    expect(meets(0, street, ride)).toBe(false)
    expect(meets(0, street, both)).toBe(false)
  })

  it.each([
    [20, true, true],
    [45, true, false],
    [70, false, false],
  ])('and are %d metres away count, or no longer when the car has waited for a while', (metres, at, late) => {
    const { ride, street } = seen([car({ x: LEFT, z: 12 - metres })])
    expect([meets(0, street, driven(ride)), meets(0, street, driven(ride), true)]).toEqual([at, late])
  })

  it('come from behind, for a car that leaves its place at the kerb', () => {
    const behind = (metres: number, x: number) => {
      const { ride, street } = seen([car({ z: 12 + metres })], x)
      return meets(LANE, street, driven(ride))
    }
    expect([behind(12, KERB), behind(22, KERB), behind(40, KERB)]).toEqual([true, true, false])
    // Whoever is in the lane already does not look back.
    expect(behind(12, RIGHT)).toBe(false)
  })

  it.each([
    [45, 22],
    [20, 44],
  ])('and are %d metres away hold it up for %d seconds at most', (metres, seconds) => {
    const { ride, street } = seen([car(), car({ x: LEFT, z: 12 - metres })])
    // One stands in the lane, and the other one drives.
    const comes: Ride = {
      ...ride,
      speed: 0,
      far: (from, way, most, stays) => (stays && from.x < 38 ? most : ride.far(from, way, most, stays)),
    }
    const lane = new Lane()
    const waits = () => {
      let steps = 0
      for (; !lane.passes && steps < 60 * 60; steps++) lane.step(comes, { own: 0, goes: false, backs: false })
      return steps * STEP
    }
    expect(lane.goesRound(-1, street, comes)).toBe(true)
    expect(waits()).toBeCloseTo(seconds, 0)
    // The other side is another question. Whoever says the same twice does not wait longer for that.
    lane.goesRound(1, street, comes)
    lane.goesRound(-1, street, comes)
    for (let i = 0; i < 600; i++) lane.step(comes, { own: 0, goes: false, backs: false })
    lane.goesRound(-1, street, comes)
    expect(waits()).toBeCloseTo(seconds - 10, 0)
  })

  it.each([
    [RIGHT, false, false],
    [38, true, true],
  ])('and stand right before a car do not drive away when that is in their lane: at %d', (x, over, stays) => {
    const { ride, street } = seen([car(), car({ z: 7.5, x })], x)
    const before: Ride = { ...driven(ride), speed: 0 }
    const lane = new Lane()
    lane.goesRound(-1, street, ride)
    lane.yields = 0
    // It has stood there for a while.
    const aid = lane.step(before, { own: 0, goes: false, backs: false })
    expect([lane.over, aid.stays]).toEqual([over, stays])
  })
})

describe('a car on its way past something', () => {
  /** It stands there, and has said on which side it goes. */
  const at = (at: { x?: number; z?: number; heading?: number }, more: object[] = [car()], side: -1 | 1 = -1) => {
    const { ride } = kept(city({ x: RIGHT, z: 10, heading: 0, ...at }, { more }))
    const lane = new Lane()
    lane.goesRound(side, lane.street(ride)!, ride)
    const step = (how: Partial<Ride> = {}, does = {}) =>
      lane.step({ ...ride, ...how }, { own: 0, goes: false, backs: false, ...does })
    return { ride, lane, step }
  }

  it('is still in its own street when it turns far for that in a crossing', () => {
    const { ride, lane } = at({ z: -36 }, [car({ z: -46 })])
    const { id } = streetFor(ride)!
    const turned = { ...ride, heading: 1 }
    expect(lane.street(turned)).toMatchObject({ id, turned: expect.closeTo(1) })
    lane.round = undefined
    expect(lane.street(turned)!.id).not.toBe(id)
  })

  it('is in the other street by the time the corner ends, whether it was on that way or not', () => {
    const { ride, lane } = at({ z: -36 }, [car({ z: -46 })])
    const { id, ...street } = streetFor(ride)!
    const guide = new Guide()
    guide.turn(1, ride, { ...street, id, next: 20 })
    let turned = 1
    while (guide.turning) {
      turned += 0.001
      guide.corner({ ...ride, heading: -turned })
    }
    expect(turned).toBeLessThan(1.35)
    expect(lane.round).toBeDefined()
    expect(lane.street({ ...ride, heading: -turned })!.id).not.toBe(id)
  })

  it('leaves less room to what it drives past than to what is in its way', () => {
    const { lane, step } = at({ z: 6 })
    step()
    expect([lane.passes, step().leaves]).toEqual([true, 0.3])
    lane.round = undefined
    expect(step({}, { bends: true }).leaves).toBe(1.2)
  })

  it('goes there although somebody has only just steered', () => {
    const { lane, step } = at({})
    lane.round = undefined
    step({ speed: 3 }, { own: 1 })
    const { ride } = at({})
    lane.goesRound(1, streetFor(ride)!, ride)
    step({ speed: 3 })
    expect(lane.round).toMatchObject({ side: 1 })
  })

  it('does not wait in the middle of the street, whoever comes', () => {
    const { lane, step, ride } = at({ x: 38 })
    expect(lane.passes).toBe(false)
    step({ speed: 0 })
    lane.goesRound(1, streetFor(ride)!, ride)
    expect([lane.over, lane.passes]).toEqual([true, true])
  })

  it('does not stand before something as long as it waits for others', () => {
    // It has crept up to that thing: 1 metre is left between them.
    const { ride, lane, step } = at({ z: 5.3 }, [car(), car({ x: LEFT, z: -20 })])
    const comes: Ride = {
      ...ride,
      far: (from, way, most, stays) => (stays && from.x < 37 ? most : ride.far(from, way, most, stays)),
    }
    expect(step(comes)).toMatchObject({ stays: false, yields: true })
    expect(lane.passes).toBe(false)
    // Whoever drives back does not wait for anybody.
    expect(step(comes, { backs: true, aside: -1 }).yields).toBe(false)
    lane.yields = 1
    expect(step(comes).yields).toBe(false)
    expect(lane.passes).toBe(true)
    lane.round = undefined
    expect(step(comes).stays).toBe(true)
  })

  it('has no way past anything any more in the middle of the last crossing, only the corner', () => {
    const { lane, step } = at({ z: -262 }, [car({ z: -270.5 })])
    step({ speed: 3 })
    expect(lane.round).toBeDefined()
    step({ speed: 3, z: -265.5 })
    expect(lane.round).toBeUndefined()
  })

  it('needs more room to turn when there is something beside its nose, and with every try', () => {
    const street = streetFor(at({}).ride)!
    // Four metres before the thing, and in the second case there is another one beside the way there.
    const [free, other] = [at({ z: 8.3 }), at({ z: 8.3 }, [car(), post(38.5, 4.5)])]
    const ample = ({ lane, ride }: typeof free, more: number) => lane.ample(ride, street, more)
    expect([ample(free, 0), ample(other, 0)]).toEqual([true, false])
    expect([ample(free, 0.5), ample(free, 1.5)]).toEqual([true, false])
  })

  it('looks once more before it pulls out after Stop, but on the right of something nobody has to', () => {
    const yields = (side: -1 | 1) => {
      const { ride, lane } = at({}, [car()], side)
      lane.yields = 0
      lane.looks(ride)
      return lane.yields > 0
    }
    expect([yields(-1), yields(1)]).toEqual([true, false])
  })

  it('is on that way until it is in its own lane, also where that is the way past it', () => {
    const { lane, step } = at({ x: 37 }, [car({ x: 38 })], 1)
    expect(lane.round).toMatchObject({ side: 1, line: expect.closeTo(LANE, 0) })
    for (let i = 0; i < 60; i++) step({ speed: 3 })
    expect(lane.passes).toBe(true)
    for (let i = 0; i < 60; i++) step({ speed: 3, x: RIGHT })
    expect(lane.round).toBeUndefined()
  })

  it('goes straight back once it is on its line, and turns its nose there before that', () => {
    const steer = (x: number, heading: number) => {
      const { step } = at({ x, heading, z: 4.5 }, [car()], 1)
      return step({ speed: -1 }, { backs: true, aside: 1 }).steer
    }
    // The way past it on the right leads along 42.7. Backwards the wheel on the left turns the nose to the right.
    expect(steer(RIGHT, 0)).toBe(-1)
    expect(steer(42.5, -0.5)).toBeGreaterThan(0.5)
  })

  it('keeps that line for as long as it backs up for it, and gives it up on its way back into its lane', () => {
    const backs = (aside: -1 | 0) => {
      // It is on that line already, and the thing is more than three metres ahead.
      const { lane, step } = at({ x: 38, z: 9 })
      step({ speed: -1 }, { backs: true, aside })
      return !!lane.round
    }
    expect([backs(-1), backs(0)]).toEqual([true, false])
  })

  it('rolls straight back while the thing is beside its nose, and only then straightens up', () => {
    const steer = (z: number, heading = -0.6) => {
      const { step } = at({ x: 42.4, heading, z })
      return step({ speed: -1 }, { backs: true, aside: -1 }).steer
    }
    expect(steer(3)).toBe(0)
    expect(steer(6)).toBeGreaterThan(0.5)
    // Turned the other way, its nose gets away from that as it straightens up.
    expect(steer(3, 0.6)).toBeLessThan(-0.5)
  })

  it('does not turn its nose back into the thing either as it goes back', () => {
    const steer = (z: number) =>
      at({ x: 42.4, heading: -0.1, z }, [car()], 1).step({ speed: -1 }, { backs: true }).steer
    expect(steer(4.5)).toBeGreaterThan(0.1)
    expect(steer(2.5)).toBe(0)
  })
})

describe('a traffic island', () => {
  it('has the car on its side until the end, also where the lane on the other side of it is free', () => {
    const island = { id: 'island', kind: 'box', pos: [38, 1, -3], size: [0.6, 2, 10] }
    for (const [z, turned] of [
      [5.2, 0.17],
      [8.2, 0.17],
      [8.2, 0.35],
    ]) {
      const c = hand(city({ x: 38.9, z, heading: turned }, { more: [island] }), 'arrows')
      c.wait(0.5)
      c.aside(-1)
      c.wait(8)
      expect([z, turned, c.game.ride.z < -12]).toEqual([z, turned, true])
    }
  })
})

describe('a way past something', () => {
  it('ends for somebody who does without help from now on', () => {
    const c = before([car()])
    c.aside(-1)
    c.wait(0.5)
    expect(c.alone.lane.passes).toBe(true)
    const now = { push: { x: 0, y: 0 }, brake: 0, handbrake: false, keeps: true }
    c.alone.drive(now, c.game.ride, { moves: 'arrows', helps: false })
    expect(c.alone.lane.passes).toBe(false)
  })

  it('ends for somebody who has driven away from the streets, but not at once', () => {
    const { ride } = kept(north([car()], { z: 10 }))
    const lane = new Lane()
    lane.goesRound(-1, streetFor(ride)!, ride)
    const away = (seconds: number) => {
      for (let t = 0; t < seconds; t += STEP) lane.step({ ...ride, x: 0, z: 0 }, { own: 0, goes: false, backs: false })
      return lane.round
    }
    expect(away(1)).toBeDefined()
    expect(away(3)).toBeUndefined()
  })
})

describe('one press to a side', () => {
  it.each<[string, Moves, -1 | 1, object[]]>([
    ['a car, on the left', 'arrows', -1, [car()]],
    ['a car, on the left', 'tap', -1, [car()]],
    ['a car, on the right', 'arrows', 1, [car()]],
    ['a car, on the right', 'tap', 1, [car()]],
    ['a car that stands askew', 'arrows', -1, [car({ turned: 25 })]],
    ['a car that stands across', 'tap', -1, [car({ turned: 90 })]],
    ['a wall', 'arrows', -1, [wall(4)]],
    ['a wide wall', 'tap', -1, [wall(6)]],
    ['two cars', 'arrows', -1, [car(), car({ z: -9 })]],
  ])('gets the car past that without a touch, and back into its lane: %s, with %s', (_, moves, side, more) => {
    const c = before(more, moves)
    c.aside(side)
    expect(c.alone.guide.turning).toBeUndefined()
    let gone = 0
    const most = bump(c, 14, () => {
      gone ||= +(c.game.ride.z < -9 - 5 && abs(right(c) - LANE) < 0.5)
    })
    expect(most).toBeLessThan(0.6)
    expect(gone).toBe(1)
    expect(c.alone.cruise.keep).toBe(9)
  })

  it.each([0.3, 0.6, 0.9])(
    'goes on when they also tap the thing itself while the car makes its room: after %d s',
    after => {
      for (const side of [-1, 1]) {
        const c = between(0.4, 30, 'tap')
        c.aside(side)
        c.wait(after)
        expect(c.alone.cruise.backs).toBe(true)
        c.tap(RIGHT, 8)
        expect(c.alone.guide.goal).toBeUndefined()
        expect(bump(c, 9)).toBeLessThan(0.6)
        expect(c.game.ride.z).toBeLessThan(0)
      }
    },
  )

  it.each([4, -1, -6, -12])('is enough in a crossing as well, for a car %d metres before the middle of that', near => {
    for (const moves of ['arrows', 'tap', 'stick'] as const) {
      const c = before([car({ z: near - 38 })], moves, { z: 0 })
      c.aside(-1)
      const most = bump(c, 14)
      expect(most).toBeLessThan(0.6)
      expect(c.game.ride.z).toBeLessThan(near - 38 - 9)
      expect(abs(right(c) - LANE)).toBeLessThan(0.6)
    }
  })

  it.each<[string, Moves, number, number]>([
    ['the next one', 'arrows', -38, 3],
    ['the next one', 'tap', -38, 3],
    ['the last one', 'arrows', -266, 3],
    ['the last one', 'tap', -266, 4],
  ])(
    'is not needed to turn off where something stands in the crossing, and does no harm: %s, with %s',
    (_, moves, middle, behind) => {
      for (const again of [false, true]) {
        const c = hand(north([car({ x: 38, z: middle - behind })], { z: middle + 40 }), moves)
        c.alone.cruise.go()
        c.until(22)
        c.aside(-1)
        for (let i = 0; i < 900 && !c.alone.cruise.halts; i++) c.wait(STEP)
        expect([c.alone.cruise.halts, c.alone.guide.turning?.side]).toEqual([true, -1])
        if (again) c.aside(-1)
        const most = bump(c, 9)
        const { x, z } = c.game.ride
        expect([again, most < 0.6, x < 38 - 20, abs(z - middle) < 5]).toEqual([again, true, true, true])
      }
    },
  )

  it.each([-0.9, -0.5, 0, 0.4, 0.8])(
    'gets it past something as thin as a lamp as well, %d metres beside the lane',
    by => {
      for (const side of [-1, 1] as const) {
        const c = before([post(RIGHT + by)])
        c.aside(side)
        const most = bump(c, 10)
        expect([side, most < 0.6, c.game.ride.z < -9]).toEqual([side, true, true])
      }
    },
  )

  it.each([
    [37, -14],
    [38, -15],
    // Here it has to go back into its lane to get past the second one, and here it has to see that from far away.
    [36, -13],
    [38, -18],
  ])('gets it round a second one as well, which stands in its way past the first one: at %d, %d', (x, z) => {
    const c = before([car(), car({ x, z })])
    c.aside(-1)
    const most = bump(c, 14)
    expect(most).toBeLessThan(0.6)
    expect(c.game.ride.z).toBeLessThan(-40)
    expect(abs(right(c) - LANE)).toBeLessThan(0.5)
  })

  it('leads past two of them in one go when they stand near each other', () => {
    const c = before([car(), car({ z: -26 })])
    c.aside(-1)
    let most = 0
    for (let i = 0; i < 900 && c.game.ride.z > -20; i++) {
      c.wait(STEP)
      if (c.game.ride.z < 0) most = max(most, right(c))
    }
    // It has not come back into its lane between them.
    expect(most).toBeLessThan(0.5)
  })

  it.each<[string, -1 | 1, object[], number]>([
    ['a post on the left', -1, [car({ x: RIGHT + 0.9 }), post(38.3, -11)], 1],
    ['a post nearer to the middle of the street', -1, [car({ x: RIGHT + 0.6 }), post(38.1, -9)], 1],
    ['a car at the kerb', 1, [car({ x: 39.7 }), car({ x: 43.1, z: -12, turned: -8 })], 2],
  ])('gets it past a second thing as well, a few metres behind the first: %s', (_, side, more, presses) => {
    for (const moves of ['arrows', 'tap', 'stick'] as const) {
      const c = before(more, moves)
      c.aside(side)
      let [most, all] = [0, 1]
      for (let i = 0; i < 60 && c.game.ride.z > -25; i++) {
        most = max(most, bump(c, 0.5))
        // Whoever is asked says the other side then.
        if (!c.alone.offers || c.alone.cruise.waits < 90) continue
        c.aside(-1)
        all++
      }
      expect([moves, most < 0.6, c.game.ride.z < -25, all]).toEqual([moves, true, true, presses])
    }
  })

  it('does not lead on and on in the other lane after something that stood beside its own', () => {
    for (const moves of ['arrows', 'tap', 'stick'] as const) {
      const c = before([wall(2.7, { x: RIGHT + 0.1 }), car({ x: 37, z: -10.8 })], moves)
      c.aside(-1)
      let [most, back] = [0, 0]
      const each = () => {
        if (!back && c.game.ride.z < -15 && right(c) > 1) back = c.game.ride.z
      }
      for (let i = 0; i < 30; i++) {
        most = max(most, bump(c, 0.5, each))
        if (c.alone.offers && c.alone.cruise.waits >= 90) c.aside(-1)
      }
      // It turns back gently, and needs 25 metres for that.
      expect([moves, most < 0.6, back < -15, back > -46]).toEqual([moves, true, true, true])
    }
  })

  it('does not get it onto the pavement when the way leads along the kerb', () => {
    const c = before([car({ x: 41.5 })])
    c.aside(1)
    let most = 0
    expect(bump(c, 10, () => (most = max(most, right(c))))).toBeLessThan(0.6)
    expect(most).toBeLessThan(6.7)
    expect(c.game.ride.z).toBeLessThan(-40)
  })

  it('leads past what the car only sees from farther back, too, without a second try', () => {
    const c = hand(north([wall(4), wall(2, { x: 36, z: 4 })], { z: 3.6 }), 'arrows')
    c.alone.cruise.go()
    c.wait(2)
    c.aside(-1)
    let [backs, was] = [0, false]
    const most = bump(c, 12, () => {
      const { keep } = c.alone.cruise
      backs += +(keep < 0 && !was)
      was = keep < 0
    })
    expect([most < 0.6, backs, c.game.ride.z < -20]).toEqual([true, 1, true])
  })

  it('does not get it back any farther than ten metres, even when something long stands beside it', () => {
    const c = before([car(), { ...wall(0.3, { x: 38.2 }), size: [0.3, 2, 60] }])
    const { z } = c.game.ride
    c.aside(-1)
    let most = 0
    c.wait(7, () => (most = max(most, c.game.ride.z - z)))
    expect(most).toBeGreaterThan(9)
    expect(most).toBeLessThan(11)
  })

  it('is over with Stop, and the car does not go on by itself', () => {
    const c = between(1, 6, 'arrows')
    c.aside(-1)
    c.wait(1)
    expect([c.alone.aside, c.alone.cruise.backs]).toEqual([-1, true])
    c.alone.cruise.stop()
    c.wait(STEP)
    expect(c.alone.aside).toBe(0)
    c.wait(3)
    expect([c.alone.cruise.keep, c.game.ride.speed]).toEqual([0, expect.closeTo(0, 1)])
  })

  it.each<Moves>(['arrows', 'tap', 'stick'])(
    'is enough again for somebody who has pressed Back on the way past it, and then Go: %s',
    moves => {
      const c = before([car()], moves)
      c.aside(-1)
      c.wait(moves === 'stick' ? 1 : 1.3)
      c.alone.back()
      c.wait(3)
      c.alone.cruise.go()
      c.wait(7)
      expect(c.alone.offers).toBe(true)
      c.aside(-1)
      expect(bump(c, 14)).toBeLessThan(0.6)
      expect(c.game.ride.z).toBeLessThan(-9)
    },
  )

  it.each([0.5, 0.9, 1.5])('goes on with Go after a list has stopped the car, as after Stop: %d s later', seconds => {
    for (const list of [true, false]) {
      // It stands a little to the right, so the car is beside it very soon.
      const c = before([car({ x: RIGHT + 0.6 })], 'tap')
      c.aside(-1)
      c.wait(seconds)
      if (list) {
        c.alone.halt()
        for (let i = 0; i < 60; i++) c.game.step(0, c.game.ride.speed > 0.3 ? 1 : 0)
        c.wait(STEP)
      } else {
        c.alone.cruise.stop()
        c.wait(1)
      }
      expect([c.alone.cruise.rolls, c.alone.lane.round?.side]).toEqual([false, -1])
      c.alone.cruise.go()
      expect(bump(c, 8)).toBeLessThan(0.6)
      expect(c.game.ride.z).toBeLessThan(-9)
    }
  })

  it.each(['Stop', 'a list'])('goes on with Go also after %s while the car still makes its room', how => {
    for (const seconds of [0.2, 0.5, 0.8, 1.1]) {
      const c = hand(north([car({ z: 7.1 })], { z: 12 }), 'arrows')
      c.alone.cruise.go()
      c.wait(2.5)
      c.aside(-1)
      c.wait(seconds)
      if (how === 'Stop') c.alone.roll()
      else c.alone.halt()
      c.wait(1)
      c.alone.roll()
      expect([seconds, bump(c, 9) < 0.6, c.game.ride.z < -5]).toEqual([seconds, true, true])
    }
  })

  it('goes to the other side when somebody changes their mind, without a touch', () => {
    // With the stick they steer by then.
    for (const moves of ['arrows', 'tap'] as const)
      for (const seconds of [0.9, 1.1, 1.3]) {
        const c = before([car()], moves)
        c.aside(1)
        c.wait(seconds)
        c.aside(-1)
        let beside = LANE
        const most = bump(c, 14, () => {
          if (abs(c.game.ride.z) < 1) beside = right(c)
        })
        expect([moves, seconds, most < 0.6, c.game.ride.z < -9, beside < 0.6]).toEqual([
          moves,
          seconds,
          true,
          true,
          true,
        ])
      }
  })

  it('is no other way for a car that is on that one already, right beside the thing', () => {
    for (const moves of ['arrows', 'tap'] as const) {
      // So near to the kerb nothing shows from there but the way on which the car is.
      const c = before([car({ x: RIGHT + 0.6 })], moves)
      c.aside(1)
      c.wait(1.5)
      c.alone.cruise.stop()
      c.wait(1)
      expect(c.game.ride.speed).toBeLessThan(0.3)
      c.aside(1)
      expect([moves, c.alone.shut]).toEqual([moves, undefined])
      expect(bump(c, 10)).toBeLessThan(0.6)
      expect(c.game.ride.z).toBeLessThan(-20)
    }
  })

  it('takes no car off its way when there is no room on the other side', () => {
    const scenes = [
      [1, { ...wall(10, { x: 36 }), size: [10, 2, 9] }],
      [-1, wall(9, { x: 40.2 })],
    ] as const
    for (const [side, thing] of scenes)
      for (const moves of ['arrows', 'tap'] as const)
        for (const seconds of [0.3, 0.6, 0.9]) {
          const c = before([thing], moves)
          c.aside(side)
          c.wait(seconds)
          c.aside(-side)
          // They hear that, and not that there is none at all.
          expect([side, moves, seconds, c.alone.shut, c.alone.closed]).toEqual([side, moves, seconds, 'side', false])
          expect(bump(c, 12)).toBeLessThan(0.6)
          expect(c.game.ride.z).toBeLessThan(-15)
        }
  })

  it('is not said to be of no use on either side as long as the car is on its way', () => {
    const c = before([car(), wall(14, { x: 38, z: -12 })])
    c.aside(-1)
    c.wait(1)
    c.aside(1)
    expect([c.alone.lane.round?.side, c.alone.shut, c.alone.closed]).toEqual([-1, 'side', false])
  })

  it('leads past something in the middle of the street as well, before the car gets back into its lane', () => {
    const wide = { ...wall(1.14, { x: 37.08, z: -16.34 }), size: [1.14, 2, 2.93] }
    const c = before([car({ x: 37.75, z: -1.81, turned: 46 }), wide], 'tap')
    c.aside(-1)
    expect(bump(c, 12)).toBeLessThan(0.6)
    expect(c.game.ride.z).toBeLessThan(-30)
    expect(right(c)).toBeCloseTo(LANE, 0)
  })

  it('is enough also while the thumb rests on the stick after that, and trembles', () => {
    for (const thing of [car(), wall(4)])
      for (const side of [-1, 1])
        for (const seed of [13, 990, 1967, 4898]) {
          const c = before([thing], 'stick', { z: 5.2 })
          c.aside(side)
          rests(c, 5, seed)
          c.wait(9)
          expect([thing.id, side, seed, c.game.ride.z < -8]).toEqual([thing.id, side, seed, true])
        }
    // Where it is narrow it needs longer, and the thumb leans to the other side in the meantime.
    for (const front of [0.5, 1.2, 2]) {
      const c = between(front, 1, 'stick')
      c.aside(1)
      rests(c, 5, 9783)
      c.wait(9)
      expect([front, c.game.ride.z < 0]).toEqual([front, true])
    }
  })

  it.each([-1, 1])(
    'is not forgotten when the stick is only touched after that, but when it goes far to the other side: %d',
    side => {
      for (const [by, goes] of [
        [0.3, true],
        [0.7, false],
      ] as const) {
        const c = before([car()], 'stick')
        c.aside(side)
        while (c.alone.cruise.keep < 0) c.wait(STEP)
        c.pushed(-side * by, 0, 0.1)
        c.wait(8)
        expect([by, c.game.ride.z < -8, c.alone.offers]).toEqual([by, goes, !goes])
      }
    },
  )

  it.each([-1, 1])('means the same side as before when the thumb only leans to the other one: %d', side => {
    for (const [by, seconds, now] of [
      [0.4, 0.2, side],
      [0.9, 0.1, side],
      [0.6, 0.2, -side],
    ] as const) {
      const c = before([car()], 'stick', { z: 5.2 })
      c.aside(side)
      expect(c.alone.cruise.keep).toBeLessThan(0)
      c.pushed(-side * by, 0, seconds)
      expect([by, c.alone.lane.round?.side]).toEqual([by, now])
    }
  })

  it.each([0.15, 0.25, 0.4, 0.5])('makes its room first when somebody pushes ahead only lightly: %d', by => {
    const c = before([car()], 'stick', { z: 5.2 })
    c.aside(-1)
    expect(c.alone.cruise.keep).toBeLessThan(0)
    c.pushed(0, by, 0.1)
    expect(c.alone.cruise.keep < 0).toBe(by < 0.45)
    expect(bump(c, 8)).toBeLessThan(0.6)
    expect(c.game.ride.z).toBeLessThan(-8)
  })

  it.each([0.5, 0.9])('is over when somebody pulls the stick back, but not for a light pull: %d', by => {
    for (const after of [0.2, 0.6, 1.2, 1.8]) {
      const c = before([car()], 'stick')
      c.aside(-1)
      c.wait(after)
      c.pushed(0, -by, 0.4)
      c.wait(8)
      expect([after, c.game.ride.z < -8]).toEqual([after, by < 0.6])
    }
  })

  it('lets a light pull drive the car back again after Stop', () => {
    const c = before([car()], 'stick')
    c.aside(-1)
    c.wait(1.2)
    c.alone.roll()
    c.wait(1.5)
    const { z } = c.game.ride
    expect(c.alone.lane.round).toBeDefined()
    c.pushed(0, -0.55, 2)
    expect(c.game.ride.z).toBeGreaterThan(z + 0.5)
  })

  it('begins anew before the next thing, however often the car has tried before', () => {
    const c = between(0.4, 0.5, 'stick', { more: [car({ z: -60 })] })
    c.aside(-1)
    c.wait(14)
    for (let i = 0; i < 900 && !c.alone.offers; i++) c.wait(STEP)
    // Somebody drives up to it very closely.
    c.push(0, 1)
    c.wait(3)
    c.push(0, 0)
    c.wait(1)
    const { z } = c.game.ride
    expect(z).toBeLessThan(-54)
    c.aside(-1)
    let most = 0
    c.wait(6, () => (most = max(most, c.game.ride.z - z)))
    expect(most).toBeGreaterThan(1)
    expect(most).toBeLessThan(4)
  })

  it('does not get it into the next thing when there is no room on that side for that one', () => {
    const c = before([car({ x: RIGHT + 0.4 }), car({ x: RIGHT + 1.03, z: -13.07, turned: 45.7 })])
    c.aside(1)
    expect(bump(c, 8)).toBeLessThan(0.6)
    expect([c.alone.tight, c.alone.offers]).toEqual([false, true])
  })

  it.each<[number, number, Moves, -1 | 1, number]>([
    [1, 0.3, 'arrows', -1, 2],
    [1, 0.3, 'tap', 1, 3],
    [0.6, 1, 'arrows', -1, 2],
    [3.5, 0.3, 'tap', -1, 0],
    // Here it hardly gets on, but it turns a little more each time.
    [0.4, 0.5, 'arrows', -1, 7],
  ])('is enough also between two others, %d metres before the car and %d behind it: with %s, to %d', (...how) => {
    const [front, behind, moves, side, tries] = how
    const c = between(front, behind, moves)
    c.aside(side)
    let backs = 0
    let was = false
    const most = bump(c, 14, () => {
      const { keep } = c.alone.cruise
      if (keep < 0 && !was) backs++
      was = keep < 0
    })
    expect(most).toBeLessThan(0.6)
    expect(backs).toBe(tries)
    expect(c.game.ride.z).toBeLessThan(-5)
    expect(abs(right(c) - LANE)).toBeLessThan(0.5)
  })

  it.each([
    [0.3, 0.2],
    [0.4, 0.1],
    [0.2, 0.3],
  ])('gets it out with hardly any room, %d and %d metres, because then it may touch what is around it', (...room) => {
    const c = between(...room, 'arrows')
    c.aside(-1)
    expect(c.alone.tight).toBe(false)
    let tight = false
    c.wait(9, () => (tight ||= c.alone.tight))
    expect([tight, c.alone.tight]).toEqual([true, false])
    expect(c.game.ride.z).toBeLessThan(0)
  })

  it('has as many goes left as before after Stop and Go, where it needs many', () => {
    const c = between(0.4, 0.5, 'arrows')
    c.aside(-1)
    for (let [goes, was] = [0, false]; goes < 5; ) {
      c.wait(STEP)
      const { backs } = c.alone.cruise
      if (backs && !was) goes++
      was = backs
    }
    c.alone.roll()
    c.wait(1)
    c.alone.roll()
    expect(bump(c, 16)).toBeLessThan(0.6)
    expect(c.game.ride.z).toBeLessThan(-5)
  })

  it.each([0, 4, 12])(
    'needs no more room when somebody has pressed Stop and Go again and again before that: %d',
    times => {
      const c = before([wall(4)], 'arrows', { z: 3.2 })
      c.aside(-1)
      let most = 0
      const see = () => (most = max(most, c.game.ride.z))
      for (let i = 0; i < times; i++) {
        c.wait(0.2, see)
        c.alone.cruise.stop()
        c.wait(0.3, see)
        c.alone.cruise.go()
      }
      c.wait(9, see)
      expect(c.game.ride.z).toBeLessThan(-8)
      expect(most).toBeLessThan(7)
    },
  )

  it('gets it out of there also when somebody taps twice', () => {
    const rooms: [number, number][] = [
      [0.3, 0.3],
      [0.3, 0.2],
      [0.2, 0.3],
    ]
    for (const room of rooms)
      for (const again of [0.8, 1.4, 2]) {
        const c = between(...room, 'tap')
        c.aside(-1)
        c.wait(again)
        c.aside(-1)
        c.wait(10)
        expect([...room, again, c.game.ride.z < 0]).toEqual([...room, again, true])
      }
  })

  it('gets it nowhere where it cannot even turn a little', () => {
    const c = between(0.1, 0.1, 'arrows')
    c.aside(-1)
    c.wait(9)
    expect(c.alone.tight).toBe(true)
    expect(abs(c.game.ride.z - 12)).toBeLessThan(1)
  })

  it.each<Moves>(['arrows', 'tap'])('leaves the car where it is when there is no room on that side, with %s', moves => {
    const c = before([wall(7)], moves)
    const { x, z } = c.game.ride
    c.aside(1)
    expect(c.alone.shut).toBe('side')
    c.wait(3)
    expect([c.game.ride.x, c.game.ride.z]).toEqual([expect.closeTo(x, 1), expect.closeTo(z, 1)])
    // The other side is still there for them.
    c.aside(-1)
    expect(c.alone.shut).toBeUndefined()
    c.wait(10)
    expect(c.game.ride.z).toBeLessThan(-6)
  })

  it('says that there is no room also when it sees that only from farther back', () => {
    // The second one is beside the back of a car that has come too near to the first one, and reaches up to the kerb.
    const c = hand(north([wall(4), wall(5.4, { x: 34.8, z: 4.6 })], { z: 3.6 }), 'arrows')
    c.alone.cruise.go()
    c.wait(2)
    expect(c.alone.offers).toBe(true)
    c.aside(-1)
    expect(c.alone.shut).toBeUndefined()
    c.wait(6)
    expect(c.alone.shut).toBe('side')
    expect(c.game.ride.z).toBeGreaterThan(3)
  })

  it.each<Moves>(['arrows', 'tap', 'stick'])('says so when the whole street is closed, with %s', moves => {
    const c = before([wall(14, { x: 38 })], moves)
    const { z } = c.game.ride
    for (const side of [-1, 1] as const) {
      c.aside(side)
      expect(c.alone.shut).toBe('street')
    }
    c.wait(3)
    expect(abs(c.game.ride.z - z)).toBeLessThan(1)
    // That is so until the car has left, and nobody is told to press once more.
    expect([c.alone.closed, c.alone.offers]).toEqual([true, true])
    c.alone.back()
    c.wait(10)
    expect(c.alone.closed).toBe(false)
  })

  it('is asked for once more when the street that was closed is open again', () => {
    const c = before([wall(14, { x: 38 })])
    c.aside(-1)
    c.wait(STEP)
    expect(c.alone.closed).toBe(true)
    c.game.remove('wall380')
    c.wait(STEP)
    expect(c.alone.closed).toBe(false)
  })

  it('is asked for also when only one of several things is gone', () => {
    const c = before([car(), wall(8, { x: 35 }), wall(3, { x: 43.4 })])
    c.aside(-1)
    c.wait(2)
    expect(c.alone.closed).toBe(true)
    c.game.remove('wall350')
    c.wait(1)
    expect([c.alone.closed, c.alone.offers]).toEqual([false, true])
  })

  it('knows that the street is closed also before the car stands there', () => {
    const c = hand(north([wall(14, { x: 38 })], { z: 30 }), 'tap')
    c.alone.cruise.go()
    while (c.game.ride.z > 15) c.wait(STEP)
    c.aside(-1)
    c.wait(4)
    expect([c.alone.cruise.halts, c.alone.closed]).toEqual([true, true])
  })

  it.each([-0.13, -0.05, 0.05, 0.13])('is also a tap right beside the thing, as on a phone held sideways: %d', x => {
    const c = before([car()], 'tap')
    c.turn(x)
    const most = bump(c, 10)
    expect(most).toBeLessThan(0.6)
    expect(c.game.ride.z).toBeLessThan(-9)
  })

  it('is no tap on the thing itself, but whoever does that hears once more what they can do', () => {
    const c = before([car()], 'tap')
    const { z } = c.game.ride
    c.turn(0.02)
    expect(c.alone.cruise.waits).toBe(0)
    c.wait(3)
    expect(c.game.ride.z).toBeCloseTo(z, 1)
    expect(c.alone.offers).toBe(true)
  })

  it.each<Moves>(['arrows', 'tap'])(
    'does not have to drive back first, because the car has left enough room: %s',
    moves => {
      const c = before([car()], moves)
      const room = roomFor(c.game.ride, false, true, 9)
      expect(room).toBeGreaterThan(3)
      expect(room).toBeLessThan(4)
      c.aside(-1)
      let slowest = 0
      c.wait(3, () => (slowest = Math.min(slowest, c.game.ride.speed)))
      expect(slowest).toBeGreaterThan(-0.1)
      expect(right(c)).toBeLessThan(0.5)
    },
  )

  it('goes past it without a stop when the car is not there yet', () => {
    const c = hand(north([car()], { z: 30 }), 'tap')
    c.alone.cruise.go()
    while (c.game.ride.z > 13) c.wait(STEP)
    c.aside(-1)
    let slowest = 9
    const most = bump(c, 6, () => (slowest = Math.min(slowest, c.game.ride.speed)))
    expect(most).toBeLessThan(0.6)
    expect(slowest).toBeGreaterThan(1.5)
    expect(c.game.ride.z).toBeLessThan(-8)
  })

  it('waits for those who come the other way, says so, and then goes by itself', () => {
    // In this city three of them come at that moment.
    const c = before([car()], 'arrows', { cars: 96, seed: 27 })
    c.aside(-1)
    let waits = 0
    let gone = 0
    const most = bump(c, 14, () => {
      if (gone) return
      waits += +(c.game.ride.speed < 0.5 && right(c) > 1)
      gone ||= +(c.game.ride.z < -7)
    })
    expect(waits * STEP).toBeGreaterThan(6)
    expect(most).toBeLessThan(0.6)
    expect(gone).toBe(1)
  })
})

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

describe('half a turn before something', () => {
  it.each<Moves>(['arrows', 'tap', 'stick'])('begins at once, and touches nothing: %s', moves => {
    const c = before([car()], moves)
    c.round()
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
    [0.3, 1],
  ])(
    'gets it round with hardly any room, %d and %d metres, because at last it may touch what is around it',
    (...room) => {
      const c = between(...room, 'arrows')
      c.round()
      expect(c.alone.tight).toBe(false)
      c.wait(12)
      expect(streetFor(c.game.ride)).toMatchObject({ way: { z: 1 } })
      expect(c.game.ride.z).toBeGreaterThan(20)
      expect(c.alone.tight).toBe(false)
    },
  )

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

  it('turns round only when they are gone, and never gets onto the pavement', () => {
    const c = parked('arrows')
    const road = { comes: true }
    meeting(c, () => road.comes, true)
    c.short('gas', 0.1)
    c.round()
    let most = 0
    const see = () => (most = max(most, c.game.ride.x - 38))
    c.wait(6, see)
    road.comes = false
    c.wait(9, see)
    expect(most).toBeLessThan(6.5)
    expect(streetFor(c.game.ride)).toMatchObject({ way: { z: 1 }, right: expect.closeTo(LANE, 0) })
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

describe('a car that stands before something', () => {
  const field900 = (more: object[], moves: Moves) => hand(field({ x: 0, z: 20, heading: 0 }, more), moves)

  it.each([0.4, 1.5, 3])('touches nobody in a queue, also after they have gone back there for %d seconds', seconds => {
    for (const moves of ['arrows', 'tap', 'stick'] as const) {
      const c = hand(north([car(), car({ z: 11.3 })], { z: 5.5 }), moves)
      sees(c, driven)
      c.alone.cruise.go()
      c.wait(4)
      c.alone.back()
      c.wait(seconds)
      c.alone.cruise.go()
      expect(bump(c, 6)).toBeLessThan(0.6)
      // Those drive on by themselves, so the car still waits for them.
      expect([moves, c.alone.tight, c.alone.cruise.waits > 0]).toEqual([moves, false, true])
    }
  })

  it.each<[string, () => Hand]>([
    ['in a field, where there is no street to look along', () => field900([{ ...car(), pos: [0, 0, 0] }], 'arrows')],
    ['without help, because it does not stop there by itself', () => hand(north([car()]), 'arrows', false)],
    ['with nothing in its way', () => hand(north([]), 'arrows')],
  ])('offers no way past it %s', (_, make) => {
    const c = make()
    c.alone.cruise.go()
    let offers = 0
    c.wait(5, () => (offers += +c.alone.offers))
    expect(offers).toBe(0)
  })

  it.each([
    [-LANE, 0],
    [-1, 0],
    [1, 0.5],
  ])('goes into its own lane by itself when nothing stands there: from %d, turned by %d', (x, heading) => {
    for (const moves of ['arrows', 'tap', 'stick'] as const) {
      const c = hand(city({ x: 38 + x, z: 12, heading }, { more: [car({ x: LEFT, z: 2 })] }), moves)
      c.alone.cruise.go()
      expect(bump(c, 10)).toBeLessThan(0.6)
      expect([moves, right(c)]).toEqual([moves, expect.closeTo(LANE, 0)])
      expect(c.game.ride.z).toBeLessThan(-5)
    }
  })

  it.each([
    [6, 0.5],
    [7, 0.6],
    [8, 0.55],
  ])('gets on with Go after Stop also where somebody has steered too far: %d metres, %d seconds', (near, seconds) => {
    const c = hand(north([car({ x: KERB, z: 14 })], { z: 34 }), 'stick')
    c.alone.cruise.go()
    while (c.game.ride.z > 14 + near) c.wait(STEP)
    c.pushed(0.7, 0.1, seconds)
    c.alone.cruise.stop()
    c.wait(2)
    expect(c.game.ride.z).toBeGreaterThan(15)
    c.alone.roll()
    expect(bump(c, 12)).toBeLessThan(0.6)
    expect(c.game.ride.z).toBeLessThan(6)
  })

  it.each([
    ['parked at the kerb', 0, -40, 2.5, KERB],
    ['parked at the kerb', 0.4, -40, 3.4, KERB],
    ['parked at the kerb', 0, -30, 3.4, KERB],
    ['in the other lane', 0, 30, 1.5, LEFT],
    ['in the other lane', 0.4, 30, 0.6, LEFT],
  ])('goes back once and no more where its own lane is the way past one %s: %d %d %d', (_, aside, turned, front, x) => {
    const at = { x: RIGHT + aside, z: 4.7 + front, heading: (turned * PI) / 180 }
    const c = hand(city(at, { more: [car({ x })] }), 'arrows')
    c.short('gas')
    let [goes, was] = [0, false]
    c.wait(7, () => {
      const { backs } = c.alone.cruise
      if (backs && !was) goes++
      was = backs
    })
    expect([goes, c.game.ride.z < -10]).toEqual([1, true])
  })

  it('gets on by itself before each of them, when somebody steers too far to the right again and again', () => {
    const parked = [14, -6, -62, -84, -106, -138, -160, -182, -214, -236]
    const more = parked.map(z => car({ x: KERB, z }))
    const c = hand(north(more, { z: 34 }), 'stick')
    c.alone.cruise.go()
    for (const z of parked) {
      while (c.game.ride.z > z + 7) c.wait(STEP)
      c.pushed(0.7, 0.1, 0.45)
      for (let t = 0; t < 6 && c.game.ride.z > z - 6; t += STEP) c.wait(STEP)
      expect(c.game.ride.z).toBeLessThanOrEqual(z - 6)
    }
  })

  it('goes on along the street with Go after somebody has pressed Back, and offers the way past it again', () => {
    const c = before([car()])
    c.alone.back()
    expect(c.wait(4).z).toBeGreaterThan(12)
    expect([c.alone.offers, c.alone.cruise.backs]).toEqual([false, true])
    // Stop, and Go.
    c.alone.roll()
    c.wait(1)
    c.alone.roll()
    c.wait(6)
    expect(right(c)).toBeCloseTo(LANE, 0)
    expect(c.alone.offers).toBe(true)
  })

  it('drives back straight from somebody who comes the other way, as long as the thing is still beside it', () => {
    const c = before([car()])
    c.aside(-1)
    for (let i = 0; i < 300 && c.game.ride.z > 1; i++) c.wait(STEP)
    expect(right(c)).toBeLessThan(0.5)
    c.alone.back()
    let most = -9
    // Its nose is still beside the back of the thing here.
    for (let i = 0; i < 600 && c.game.ride.z < 4.2; i++) {
      c.wait(STEP)
      most = max(most, right(c))
    }
    expect(c.game.ride.z).toBeGreaterThan(4)
    expect(most).toBeLessThan(0.6)
    c.wait(6)
    expect(abs(right(c) - LANE)).toBeLessThan(0.7)
  })
})

describe('somebody who steers past something themselves', () => {
  it.each([
    // The car points straight ahead again, or back to its lane, when they let go.
    [-0.14, -0.7, 0.4, 0.3],
    [0.88, -0.6, 0.35, 0.3],
    [0.07, -0.8, 0.45, 0.55],
    [-0.9, 0.7, 0.3, 0.3],
  ])('is led past it on the side where the car is by then: %d beside the lane, %d for %d and %d seconds', (...how) => {
    const [by, side, out, back] = how
    const c = hand(north([car({ x: RIGHT + by })], { z: 40 }), 'stick')
    c.alone.cruise.go()
    while (c.game.ride.z > 14) c.wait(STEP)
    c.push(side, 0.3)
    c.wait(out)
    c.push(-side, 0.3)
    c.wait(back)
    c.push(0, 0)
    let slowest = 9
    expect(bump(c, 6, () => (slowest = Math.min(slowest, c.game.ride.speed)))).toBeLessThan(0.6)
    expect(slowest).toBeGreaterThan(2)
    expect(c.game.ride.z).toBeLessThan(-9)
    expect(abs(right(c) - LANE)).toBeLessThan(0.6)
  })

  it('is led back into their lane as soon as somebody comes the other way, and not before', () => {
    for (const comes of [false, true]) {
      // It is still far away.
      const c = hand(north([car({ z: -42 })], { z: 30 }), 'stick')
      const road = { comes: false }
      meeting(c, () => road.comes)
      c.alone.cruise.go()
      c.wait(2)
      c.push(-0.6, 0.3)
      c.wait(0.7)
      c.push(0, 0)
      c.wait(1.5)
      expect(right(c)).toBeLessThan(-1)
      road.comes = comes
      c.wait(3)
      expect([comes, right(c)]).toEqual([comes, expect.closeTo(comes ? LANE : -LANE, 0)])
    }
  })

  it.each([-1, 0.8])('needs no more than a flick when the car has only just set off: %d to the side', side => {
    const c = hand(north([car()], { z: 12 }), 'stick')
    c.alone.cruise.go()
    c.wait(0.5)
    c.push(side, 0)
    c.wait(0.15)
    c.push(0, 0)
    // It has hardly left its lane by then, and points a little to that side.
    expect(abs(right(c) - LANE)).toBeLessThan(0.3)
    expect(bump(c, 9)).toBeLessThan(0.6)
    expect(c.game.ride.z).toBeLessThan(-9)
    expect(abs(right(c) - LANE)).toBeLessThan(0.6)
  })

  it.each([-0.3, 0.3])('stays beside it on the way back as well, also when they steer a little there: %d', aside => {
    const c = hand(north([car()]), 'stick')
    c.alone.cruise.go()
    c.wait(2)
    c.aside(-1)
    while (c.game.ride.z > -6) c.wait(STEP)
    c.alone.back()
    c.wait(1.5)
    expect(right(c)).toBeLessThan(0.5)
    c.push(aside, 0)
    c.wait(0.2)
    c.push(0, 0)
    // Nothing stops it, and once it is past that thing again it goes back to its lane.
    expect(bump(c, 5)).toBeLessThan(0.3)
    expect(c.game.ride.z).toBeGreaterThan(4)
    expect(c.game.ride.speed).toBeCloseTo(-2, 0)
  })

  const steered = (at: number, seconds: number, x: number) => {
    const c = hand(north([post(RIGHT - 0.6)], { z: 30 }), 'stick')
    c.alone.cruise.go()
    while (c.game.ride.z > at) c.wait(STEP)
    c.push(x, 0.2)
    c.wait(seconds)
    return c
  }

  it.each([
    [16, 0.4],
    [11, 0.25],
  ])('does not have to go on with that: %d metres before it, for %d seconds', (at, seconds) => {
    const c = steered(at, seconds, 0.8)
    c.push(0, 0)
    expect(bump(c, 6)).toBeLessThan(0.6)
    expect(c.game.ride.z).toBeLessThan(-20)
    expect(abs(right(c) - LANE)).toBeLessThan(0.5)
  })

  it('has said the side as well when the car comes to stand before it by then', () => {
    const c = steered(13, 1.2, 0.8)
    expect(c.game.ride.speed).toBeCloseTo(0, 1)
    c.wait(4)
    c.push(0, 0)
    c.wait(3)
    expect(c.game.ride.z).toBeLessThan(-5)
  })
})

describe('one push of the stick', () => {
  /** Whoever holds it only this long may not get the car anywhere by steering, and whoever holds it so long turns round. */
  const times = [0.15, 1, 3, 7]
  const pushed = (c: Hand, x: number, y: number, seconds: number) => {
    c.push(x, y)
    const most = bump(c, seconds)
    c.push(0, 0)
    return max(most, bump(c, max(0, 9 - seconds)))
  }

  it.each(times)('to a side gets the car past something there, however long the thumb stays: %d s', seconds => {
    for (const [x, y] of [
      [-0.7, 0.7],
      [0.9, 0.2],
    ] as const) {
      const c = before([car()], 'stick')
      expect(pushed(c, x, y, seconds)).toBeLessThan(0.6)
      expect(c.game.ride.z).toBeLessThan(-9)
      expect(abs(right(c) - LANE)).toBeLessThan(0.6)
      expect(c.alone.cruise.keep).toBe(9)
    }
  })

  it.each([0.1, 0.4, 2])('ahead, while the car still makes its room, lets it go on from there: for %d s', seconds => {
    for (const side of [-1, 1]) {
      const c = between(0.3, 30, 'stick')
      c.aside(side)
      c.wait(0.4)
      expect(c.alone.cruise.backs).toBe(true)
      const { z } = c.game.ride
      c.push(0, 0.8)
      c.wait(0.3)
      expect(c.game.ride.z - z).toBeLessThan(0.3)
      c.wait(seconds)
      c.push(0, 0)
      expect(bump(c, 9)).toBeLessThan(0.6)
      expect(c.game.ride.z).toBeLessThan(-3)
    }
  })

  it('does the same for somebody who has pulled it back first', () => {
    const c = before([car()], 'stick')
    c.push(0, -1)
    c.wait(1)
    expect(pushed(c, -0.6, 0.6, 1)).toBeLessThan(0.6)
    expect(c.game.ride.z).toBeLessThan(-9)
  })

  it.each([
    [0, 0.6],
    [-0.5, 0.5],
    [-1, 0],
    // That way there is nothing but the pavement, so it cannot mean that.
    [0.7, 0.5],
    [1, 0],
  ])('leads away from the kerb: %d to the side and %d up', (x, y) => {
    const more = [car({ x: KERB, z: 13.5 }), car({ x: KERB, z: 26.5 })]
    const c = hand(city({ x: KERB, z: 20, heading: 0 }, { more }), 'stick')
    c.wait(0.2)
    expect(pushed(c, x, y, 0.5)).toBeLessThan(0.6)
    expect(abs(right(c) - LANE)).toBeLessThan(0.6)
  })

  it('is no more than that until the stick is let go of, or moved once the car is past it', () => {
    const c = before([car()], 'stick')
    c.push(-0.7, 0.7)
    c.wait(7)
    expect(abs(right(c) - LANE)).toBeLessThan(0.6)
    // Now it steers.
    c.push(-0.1, 0.7)
    c.wait(0.3)
    c.push(-0.7, 0.7)
    c.wait(0.8)
    expect(c.game.ride.heading).toBeGreaterThan(0.4)
  })

  it('straight ahead only goes nearer', () => {
    const c = before([car()], 'stick')
    c.push(0, 1)
    c.wait(6)
    expect(c.game.ride.speed).toBeCloseTo(0, 1)
    expect(roomFor(c.game.ride, false, true, 9)).toBeLessThan(0.6)
    expect(right(c)).toBeCloseTo(LANE, 1)
  })

  it.each([
    [0.35, 0.9, false],
    [0.35, 0.6, true],
    [-0.5, 0.5, true],
  ])('means a side only when it is not mostly ahead: %d to the side and %d up', (x, y, means) => {
    const c = before([car()], 'stick')
    c.push(x, y)
    c.wait(0.2)
    expect(!!c.alone.lane.round).toBe(means)
  })

  it.each([
    [0.35, 0.1],
    [-0.9, -0.4],
  ])('steers again when the thumb moves once the car is past it: from %d to %d', (first, then) => {
    const c = before([car()], 'stick')
    c.push(first, 0.6)
    c.wait(7)
    const { heading } = c.game.ride
    expect(heading).toBeCloseTo(0, 0)
    c.push(then, 0.6)
    c.wait(0.1)
    c.push(abs(first) * Math.sign(then), 0.6)
    c.wait(0.6)
    expect(abs(c.game.ride.heading - heading)).toBeGreaterThan(0.1)
  })

  it('is said to be of no use where there is no room, and steers the car', () => {
    const c = before([wall(7)], 'stick')
    c.push(0.7, 0.7)
    c.wait(STEP)
    expect(c.alone.shut).toBe('side')
    // It says so only once for each push.
    c.alone.shut = undefined
    c.wait(1)
    expect(c.alone.shut).toBeUndefined()
    expect(c.game.ride.heading).toBeLessThan(-0.1)
  })

  it('is over as soon as they let go where the car only drives while somebody pushes, also if they have pushed on after it', () => {
    for (const first of [
      [-0.7, 0.5],
      [0, 0.6],
    ] as const)
      for (const then of [
        [0, 0.6],
        [0.1, 0.4],
      ] as const) {
        const c = hand(city({ x: KERB, z: 20, heading: 0 }, { more: [car({ x: KERB, z: 14 })] }), 'stick', true, false)
        c.wait(0.5)
        c.pushed(first[0], first[1], 4)
        c.pushed(then[0], then[1], 2)
        const { z, speed } = c.game.ride
        expect([speed > 5, z < 5]).toEqual([true, true])
        c.wait(4)
        expect([...first, ...then, abs(c.game.ride.speed) < 0.5]).toEqual([...first, ...then, true])
        expect(z - c.game.ride.z).toBeLessThan(12)
      }
  })

  it('has to last until the car is past it where the car only drives while somebody pushes', () => {
    const stops = drives(kept(north([car()])), 'stick', true, false)
    stops.push(0, 0.6)
    stops.wait(7)
    stops.push(0, 0)
    stops.wait(0.5)
    stops.push(-0.7, 0.7)
    // First it drives back a little.
    stops.wait(3)
    const { z } = stops.game.ride
    stops.push(0, 0)
    stops.wait(4)
    expect(stops.game.ride.speed).toBeCloseTo(0, 1)
    expect(z - stops.game.ride.z).toBeLessThan(9)
    stops.push(0, 0.7)
    const most = bump(stops, 5)
    expect(most).toBeLessThan(0.6)
    expect(stops.game.ride.z).toBeLessThan(-9)
  })
})
