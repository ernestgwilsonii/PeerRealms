/** The help with driving, in the real simulation: only there it shows whether a car stays where it should. */
import { afterEach, describe, expect, it } from 'vitest'
import type { ActionId } from '../../../web/src/input/actions.ts'
import { Cruise } from '../../../web/src/input/cruise.ts'
import { Drive } from '../../../web/src/input/drive.ts'
import { Lane } from '../../../web/src/input/lane.ts'
import { lock, roomFor, streetFor } from '../../../web/src/input/ride.ts'
import { hand, LANE } from '../../helpers/hand.ts'
import { type At, city, type Driver, field } from '../../helpers/ride.ts'

const { PI, abs } = Math
const [NORTH, WEST, SOUTH, EAST] = [0, PI / 2, PI, -PI / 2]
/** The city that comes with the project: streets every 76 metres, 38 to each side of the middle and so on. */
const plan = { blocks: 7, block: 62, road: 14 }

const games: Driver[] = []
afterEach(() => {
  for (const game of games.splice(0)) game.free()
})

/** A person in a car, who has one stick or four arrows, and help. */
function drive(
  at: At,
  { helps = true, place = (at: At, more: object[]) => city(at, { more }), more = [] as object[] } = {},
) {
  const game = place(at, more)
  games.push(game)
  const [cruise, pedals, lane] = [new Cruise(), new Drive(), new Lane()]
  let push = { x: 0, y: 0 }
  const edge = (id: ActionId, down: boolean) => {
    const e = { id, down, device: 'touch', source: 'finger 1' } as const
    cruise.edge(e)
    lane.edge(e)
  }
  return {
    game,
    cruise,
    lane,
    push: (x: number, y: number) => (push = { x, y }),
    edge,
    /** Drives on for so many seconds, and tells of each step. */
    wait(seconds: number, each: (street: ReturnType<typeof streetFor>) => void = () => {}) {
      for (let t = 0; t < seconds; t += 1 / 60) {
        const ride = game.here
        const { own, pushes, turns, backs } = cruise
        const aid = helps ? lane.step(ride, { own, goes: pushes || turns, backs }) : undefined
        const p = cruise.step({ push, ...ride, brake: 0, handbrake: false, keeps: true, aid })
        const { x, z, handbrake, boost } = pedals.step(p)
        game.step(x, z, +handbrake | (+boost << 1))
        each(streetFor(ride))
      }
      return game.ride
    },
    /** Drives on until the next crossing is so far away, in a street where nobody can turn off. */
    until(next: number) {
      for (let i = 0; i < 900; i++) {
        const now = streetFor(game.ride)!.next
        if (now < next && now > next - 5) return
        this.wait(1 / 60)
      }
      throw new Error(`the car never gets to ${next} metres before a crossing`)
    },
  }
}

describe('the street under a car', () => {
  it('is known with its way, and with the side of it where the car is', () => {
    const at = (x: number, z: number, heading: number) => streetFor({ x, z, heading, city: plan })
    expect(at(40.38, 30, NORTH)).toMatchObject({ way: { x: 0, z: -1 }, right: expect.closeTo(LANE), turned: 0 })
    expect(at(40.38, 30, SOUTH)).toMatchObject({ way: { x: 0, z: 1 }, right: expect.closeTo(-LANE) })
    expect(at(0, 40.38, WEST)).toMatchObject({ way: { x: -1, z: 0 }, right: expect.closeTo(-LANE) })
    expect(at(0, 40.38, EAST)).toMatchObject({ way: { x: 1, z: 0 }, right: expect.closeTo(LANE) })
    // From 30 to the crossing at -38, and to the last one at -266.
    expect(at(38, 30, NORTH)).toMatchObject({ next: expect.closeTo(68), last: expect.closeTo(296) })
    expect(at(38, 30, NORTH + 0.4)!.turned).toBeCloseTo(0.4)
    expect(at(38, 30, NORTH)!.id).toBe(at(38, -200, NORTH - 0.3)!.id)
    expect(at(38, 30, NORTH)!.id).not.toBe(at(38, 30, SOUTH)!.id)
  })

  it('is known with the side on which the city ends, because no street leads there', () => {
    const at = (x: number, z: number, heading: number) => streetFor({ x, z, heading, city: plan })!.outside
    expect([at(266, 30, NORTH), at(266, 30, SOUTH), at(-266, 30, NORTH), at(-266, 30, SOUTH)]).toEqual([1, -1, -1, 1])
    expect([at(30, 266, EAST), at(30, 266, WEST), at(30, -266, EAST), at(30, -266, WEST)]).toEqual([1, -1, -1, 1])
    expect([at(38, 30, NORTH), at(-190, 30, SOUTH), at(30, 38, WEST)]).toEqual([0, 0, 0])
  })

  it('is none in a block, outside of the city, and where there is no city', () => {
    expect(streetFor({ x: 0, z: 0, heading: NORTH, city: plan })).toBeUndefined()
    expect(streetFor({ x: 38, z: -280, heading: NORTH, city: plan })).toBeUndefined()
    expect(streetFor({ x: 38, z: 30, heading: NORTH })).toBeUndefined()
    expect(streetFor({ x: 38, z: 30, heading: NORTH, city: { ...plan, blocks: 0 } })).toBeUndefined()
  })
})

it('knows how fast the wheel turns a car', () => {
  const { game } = drive({ x: 0, z: 0, heading: 0 }, { place: field })
  for (const fast of [3, 7, 12]) {
    while (game.ride.speed < fast) game.step(0, -1)
    const before = game.ride
    for (let i = 0; i < 6; i++) game.step(-1, -0.4)
    const { heading, speed } = game.ride
    const [least, most] = [lock(before.speed), lock(speed)].sort((a, b) => a - b)
    expect((heading - before.heading) * 10).toBeGreaterThan(least * 0.9)
    expect((heading - before.heading) * 10).toBeLessThan(most * 1.1)
  }
})

describe('a car with help', () => {
  it('stays in its lane without anybody at the wheel, over crossings and all', () => {
    const c = drive({ x: 39.4, z: 250, heading: NORTH + 0.1 })
    c.cruise.flip()
    c.wait(3)
    let worst = 0
    const { z } = c.wait(30, street => (worst = Math.max(worst, abs(street!.right - LANE))))
    expect(z).toBeLessThan(0)
    expect(worst).toBeLessThan(0.3)
  })

  it('takes the lane on the right after a turn, however badly that was driven', () => {
    for (const [seconds, x] of [
      [0.7, -1],
      [1.05, -0.9],
      [1.3, -0.6],
      [0.65, 1],
      [1.2, 0.8],
    ]) {
      const game = city({ x: 40.38, z: -20, heading: NORTH })
      games.push(game)
      const c = hand(game, 'stick')
      c.alone.cruise.flip()
      while (c.game.ride.z > (x < 0 ? -31 : -28)) c.wait(1 / 60)
      c.push(x, 0)
      c.wait(seconds)
      c.push(0, 0)
      c.wait(5)
      const street = streetFor(c.game.ride)!
      expect(street.way.x).toBe(Math.sign(x))
      expect(abs(street.right - LANE)).toBeLessThan(0.5)
    }
  })

  /** On its way north in its own lane, and then over to the other one. */
  const over = (more: object[] = []) => {
    const c = drive({ x: 40.38, z: 250, heading: NORTH }, { more })
    c.cruise.flip()
    c.wait(4)
    c.push(-0.5, 0)
    c.wait(0.6)
    c.push(0, 0)
    return c
  }
  const other = (more: object[]) => {
    const c = over(more)
    c.wait(3)
    expect(streetFor(c.game.ride)!.right).toBeCloseTo(-LANE, 0)
    return c
  }

  it('comes back at once from the other lane when the driver has steered over there and nothing is to pass', () => {
    const c = over()
    expect(streetFor(c.game.ride)!.turned).toBeGreaterThan(0.3)
    c.wait(4)
    expect(streetFor(c.game.ride)!.right).toBeCloseTo(LANE, 0)
  })

  it('is not past something that is still right before its nose, although its own lane is free', () => {
    const lane = new Lane()
    let [along, before] = [5, 3]
    const far = (_: object, way: { x: number }) => (abs(way.x) > 0.1 ? before : along)
    const ride = { x: 41, y: 1, z: 0, heading: 0.5, pitch: 0, roll: 0, speed: 3, city: plan, far }
    const passes = () => {
      for (let i = 0; i < 60; i++) lane.step(ride, { own: 0, goes: false, backs: false })
      return lane.passes
    }
    passes()
    lane.round = { side: -1, line: LANE }
    // It has been beside that, and stands askew now: the lane is free, but the car points at something else.
    expect(passes()).toBe(true)
    along = Number.POSITIVE_INFINITY
    expect(passes()).toBe(true)
    before = Number.POSITIVE_INFINITY
    expect(passes()).toBe(false)
  })

  it('comes back into its own lane as soon as it is past what stands there, and not before', () => {
    // 20 metres and 35 metres farther on.
    const cars = [166, 151].map((z, i) => ({ id: `car${i}`, kind: 'car', pos: [40.38, 0, z] }))
    const c = other(cars)
    const at: number[] = []
    c.wait(9, street => {
      if (street!.right > 0) at.push(c.game.ride.z)
    })
    expect(at[0]).toBeLessThan(151 - 7)
    expect(at[0]).toBeGreaterThan(151 - 25)
    expect(streetFor(c.game.ride)!.right).toBeCloseTo(LANE, 0)
  })

  it('goes back into its own lane on its way back, unless something stands there', () => {
    for (const [more, right] of [
      [[], LANE],
      [[{ id: 'long', kind: 'box', pos: [40.6, 1, 210], size: [2, 2, 60] }], -LANE],
    ] as const) {
      const c = drive({ x: 38 - LANE, z: 200, heading: NORTH }, { more: [...more] })
      c.cruise.back()
      c.wait(8)
      expect(streetFor(c.game.ride)).toMatchObject({ right: expect.closeTo(right, 0), turned: expect.closeTo(0, 0) })
    }
  })

  it.each([
    ['steerLeft', 0.8],
    ['steerRight', 0.6],
  ] as const)('comes back from the pavement after an arrow that was held for too long: %s', (id, most) => {
    for (let seconds = 0.4; seconds < most + 0.01; seconds += 0.1) {
      const c = drive({ x: 40.38, z: 250, heading: NORTH })
      c.cruise.flip()
      c.until(62)
      c.edge(id, true)
      c.wait(seconds)
      c.edge(id, false)
      c.wait(4)
      const street = streetFor(c.game.ride)!
      expect([street.way.z, abs(street.right)]).toEqual([-1, expect.closeTo(LANE, 0)])
      expect(c.game.ride.speed).toBeGreaterThan(8)
    }
  })

  it('lets whoever turns round far enough leave the street', () => {
    const c = drive({ x: 40.38, z: 250, heading: NORTH })
    c.cruise.flip()
    c.until(45)
    c.edge('steerRight', true)
    c.wait(1)
    c.edge('steerRight', false)
    c.wait(0.6)
    // East, and not back to the north.
    expect(abs(c.game.ride.heading - EAST)).toBeLessThan(0.3)
  })

  it.each(['steerLeft', 'steerRight'] as const)('stays in its lane after a short press: %s', id => {
    for (const seconds of [0.05, 0.15, 0.28]) {
      const c = drive({ x: 40.38, z: 250, heading: NORTH })
      c.cruise.flip()
      c.wait(4)
      c.edge(id, true)
      c.wait(seconds)
      c.edge(id, false)
      c.wait(3)
      expect(streetFor(c.game.ride)!.right).toBeCloseTo(LANE, 0)
    }
  })

  it('never fights a driver who leads', () => {
    const turned = (helps: boolean) => {
      const c = drive({ x: 40.38, z: 250, heading: NORTH }, { helps })
      c.cruise.flip()
      c.wait(4)
      c.push(0.45, 0)
      return c.wait(1).heading
    }
    expect(turned(true)).toBeCloseTo(turned(false), 1)
  })

  it('waits where the last street ends, and goes on when somebody says which way', () => {
    const c = drive({ x: 40.38, z: -220, heading: NORTH })
    c.cruise.flip()
    const { z, speed } = c.wait(10)
    expect(speed).toBeCloseTo(0)
    expect(z).toBeGreaterThan(-259.5)
    expect(z).toBeLessThan(-256)
    expect(c.cruise.waits).toBeGreaterThan(60)
    c.push(-1, 0)
    c.wait(1.3)
    c.push(0, 0)
    c.wait(4)
    expect(streetFor(c.game.ride)!.way.x).toBe(-1)
  })

  it('still waits there after a push to the side that was too short for a turn', () => {
    for (const seconds of [0.15, 0.3, 0.45, 0.6]) {
      const c = drive({ x: 40.38, z: -225, heading: NORTH })
      c.cruise.flip()
      c.wait(7)
      expect(c.lane.ends).toBe(true)
      c.push(-0.8, 0)
      c.wait(seconds)
      c.push(0, 0)
      const { x, z } = c.wait(12)
      // The last street is at -266, and 14 metres wide.
      expect([abs(x) < 275, z > -275]).toEqual([true, true])
    }
  })

  it('lets whoever pushes the car on leave the city', () => {
    const c = drive({ x: 40.38, z: -245, heading: NORTH })
    c.push(0, 0.6)
    c.wait(6)
    expect(c.game.ride.z).toBeLessThan(-275)
  })
})

it('takes an arrow that the browser takes away, or from which the thumb slides, for no short press', () => {
  const edge = { id: 'steerLeft', device: 'touch', source: 'finger 1' } as const
  for (const cancelled of [true, false]) {
    // Within one step of the simulation nobody has heard of it yet.
    const [quick, slow] = [new Lane(), new Lane()]
    for (const lane of [quick, slow]) lane.edge({ ...edge, down: true })
    slow.asks()
    slow.wish = undefined
    for (const lane of [quick, slow]) lane.edge({ ...edge, down: false, cancelled })
    // 0 takes back what somebody has heard.
    expect([quick.wish, slow.wish]).toEqual(cancelled ? [undefined, 0] : [-1, undefined])
  }
})

describe('something in the way', () => {
  const wall = (z: number, more = {}) => ({ id: 'wall', kind: 'box', pos: [0, 2, z], size: [8, 4, 1], ...more })
  const before = (more: object[]) => drive({ x: 0, z: 0, heading: 0 }, { place: field, more })

  it('stops the car in time, from a calm pace and from a fast one', () => {
    for (const seconds of [0.8, 6]) {
      const c = before([wall(-120)])
      c.push(0, 1)
      c.wait(seconds)
      c.push(0, 0)
      let last = 0
      let bump = 0
      c.wait(18, () => {
        const { speed } = c.game.ride
        bump = Math.max(bump, last - speed)
        last = speed
      })
      const { z, speed } = c.game.ride
      expect(speed).toBeCloseTo(0)
      // From the middle of the car to the wall.
      expect(z + 119.5).toBeGreaterThan(2.3)
      expect(z + 119.5).toBeLessThan(5)
      // It has not hit the wall, which would take all speed away in one step.
      expect(bump).toBeLessThan(0.6)
    }
  })

  /** How the car stands there after Go and nothing else, and how much speed the worst step took from it. */
  function goes(more: object[], at: At = { x: 0, z: 0, heading: 0 }) {
    const c = drive(at, { place: field, more })
    c.cruise.flip()
    let last = 0
    let bump = 0
    c.wait(9, () => {
      const { speed } = c.game.ride
      bump = Math.max(bump, last - speed)
      last = speed
    })
    return { z: c.game.ride.z, waits: c.cruise.waits > 60, halts: c.cruise.halts, bump }
  }

  it.each([0.4, 0.5, 0.65, 0.9])('is seen also when it is only %d metres high, such as the foot of a pillar', high => {
    const foot = { id: 'foot', kind: 'box', pos: [0, high / 2, -30], size: [8, high, 6] }
    const { waits, halts, bump, z } = goes([foot])
    expect([waits, halts, bump < 0.6]).toEqual([true, true, true])
    // It ends at -27.
    expect(z).toBeGreaterThan(-27 + 2.35)
  })

  it.each([0.5, 0.65, 0.8, 0.95, 1.1, 1.25])(
    'is also a beam that hangs in the air, %d metres above the ground',
    high => {
      const { waits, bump } = goes([{ id: 'beam', kind: 'box', pos: [0, high, -30], size: [8, 0.26, 0.26] }])
      expect([waits, bump < 0.6]).toEqual([true, true])
    },
  )

  it('is not a beam under which the car fits', () => {
    const { z, bump } = goes([{ id: 'beam', kind: 'box', pos: [0, 1.4, -30], size: [8, 0.26, 0.26] }])
    expect([z < -40, bump < 0.6]).toEqual([true, true])
  })

  it('is what the side of the car would touch, and nothing beside that', () => {
    const block = (edge: number) => ({ id: 'block', kind: 'box', pos: [edge + 2, 1, -30], size: [4, 2, 3] })
    const { waits, bump } = goes([block(1.01)])
    expect([waits, bump < 0.6]).toEqual([true, true])
    const past = goes([block(1.15)])
    expect([past.z < -40, past.bump < 0.6]).toEqual([true, true])
  })

  it('is as far away as it is from the nose, or from the tail', () => {
    // Both walls end 6 metres from the middle of the car.
    const { ride } = before([wall(-6.5), { ...wall(6.5), id: 'behind' }]).game
    const room = [false, true].map(backs => roomFor(ride, backs, false, 6))
    expect(room).toEqual([expect.closeTo(6 - 2.35, 1), expect.closeTo(6 - 1.95, 1)])
  })

  it('is not a kerb', () => {
    expect(goes([{ id: 'kerb', kind: 'box', pos: [0, 0.075, -30], size: [8, 0.15, 6] }]).z).toBeLessThan(-40)
  })

  it.each([8, 13, 18, 23, 28])('is no ramp that rises by %d degrees, and the upright back of one is', degrees => {
    const high = Math.tan((degrees / 180) * PI) * 14
    const ramp = (turned: number) => [
      { id: 'ramp', kind: 'ramp', pos: [0, high / 2, -30], size: [8, high, 14], rot: [0, turned, 0] },
    ]
    const up = drive({ x: 0, z: 0, heading: NORTH }, { place: field, more: ramp(0) })
    up.cruise.flip()
    let top = 0
    up.wait(9, () => {
      top = Math.max(top, up.game.ride.y - 0.85)
      expect(up.cruise.waits).toBe(0)
    })
    expect(top).toBeGreaterThan(high * 0.9)
    const { z, waits, bump } = goes(ramp(180))
    expect([waits, bump < 0.6, z > -23 + 2.35]).toEqual([true, true, true])
  })

  it.each([0, 0.25, 0.5, 0.75, 0.95])(
    'is seen also when it is as thin as a lamp post, %d metres beside its middle',
    x => {
      const post = (x: number) => ({ id: 'post', kind: 'cylinder', pos: [x, 3, -30], size: [0.2, 6, 0.2] })
      for (const side of [-x, x]) {
        const { waits, bump } = goes([post(side)])
        expect([side, waits, bump < 0.6]).toEqual([side, true, true])
      }
      // Beside the car it is in nobody's way.
      expect(goes([post(1.4)]).z).toBeLessThan(-40)
    },
  )

  it('is the edge of the realm as well, which nobody sees', () => {
    const { z, waits, halts, bump } = goes([], { x: 0, z: -400, heading: 0 })
    expect([waits, halts, bump < 0.6]).toEqual([true, true, true])
    // The simulation has a wall there, at -449.5.
    expect(z).toBeGreaterThan(-449.5 + 2.35)
    expect(z).toBeLessThan(-443)
  })

  it('goes on by itself when the way is free again', () => {
    const c = before([wall(-40)])
    c.cruise.flip()
    c.wait(8)
    expect(c.game.ride.speed).toBeCloseTo(0)
    const { z } = c.game.ride
    c.game.remove('wall')
    expect(c.wait(4).z).toBeLessThan(z - 10)
  })

  it('is left behind with Back', () => {
    const c = before([wall(-30)])
    c.cruise.flip()
    c.wait(8)
    const { z } = c.game.ride
    c.cruise.back()
    c.wait(3)
    c.cruise.stop()
    expect(c.wait(1).z).toBeGreaterThan(z + 3)
  })

  it('is not what stands beside the car, or it could go neither way', () => {
    // Two cars at a crossing can get that close: the corner of the other one is at the door of this one.
    const far = ({ x, z }: { x: number; z: number }) => (x < -0.9 && abs(z) < 1.5 ? 0 : Number.POSITIVE_INFINITY)
    const ride = { x: 0, y: 1, z: 0, heading: NORTH, pitch: 0, roll: 0, speed: 0, far }
    expect([roomFor(ride), roomFor(ride, true)]).toEqual([Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY])
  })

  it('is seen behind the car as well', () => {
    const c = before([wall(12)])
    c.cruise.back()
    const { z, speed } = c.wait(10)
    expect(speed).toBeCloseTo(0)
    expect(z).toBeLessThan(11.5 - 2.3)
    expect(z).toBeGreaterThan(5)
  })
})
