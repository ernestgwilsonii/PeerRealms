/** What a car for a single hand sees in its way, and what a tap on the picture means. The rules are the real ones. */
import * as THREE from 'three/webgpu'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { atEdge, room, spotAt } from '../../../web/src/game/road.ts'
import type { Session } from '../../../web/src/game/session.ts'
import type { Stays } from '../../../web/src/input/ride.ts'
import { core } from '../../helpers/core.ts'
import { type Driver, field } from '../../helpers/ride.ts'

let games: Driver[] = []
afterEach(() => {
  for (const game of games) game.free()
  games = []
})

/** So many cars of the traffic drive, somebody sits on these seats of the others, and has got out of the last ones. */
type Others = { cars?: number; seats?: Record<string, number[]>; left?: string[]; stood?: number }
type Thing = { id: string; kind: string; pos?: number[]; rot?: number[]; [more: string]: unknown }

/** A car as the page has it. */
const car = ({ pos: [x, y, z] = [0, 0, 0], rot: [, turned] = [0, 0, 0], ...more }: Thing, stood: number) => ({
  ...more,
  stood,
  group: { position: { x, y, z } },
  heading: () => (turned / 180) * Math.PI,
})

/** You sit in a car at 0, 0 that looks north, to -Z. These things are in the field, and these people stand there. */
function drive(things: Thing[] = [], people: number[][] = [], { cars, seats = {}, left = [], stood = 0 }: Others = {}) {
  const game = field({ x: 0, z: 0, heading: 0 }, things)
  games.push(game)
  const { x, y, z } = game.ride
  const from = { x, y, z }
  const all = new Map(things.map(({ id, kind }) => [id, { id, kind }]))
  const made = things.filter(t => t.kind === 'car').map(t => [t.id, car(t, stood)] as const)
  const others = new Map(made)
  return {
    game,
    from,
    s: {
      client: game.client,
      realm: { terrain: { size: 900 }, city: cars && { cars } },
      objects: { things: all, cars: others },
      afoot: people.map(at => new THREE.Vector3(...at)),
      taken: ({ id }: { id: string }) => new Set(seats[id]),
      left: new Set(left.map(id => others.get(id))),
      position: from,
      driving: { car: 0, seat: 0, heading: 0, speed: 0 },
    } as unknown as Session,
  }
}
const north = { x: 0, y: 0, z: -1 }
const wall = (z: number, more = {}) => ({ id: 'wall', kind: 'box', pos: [0, 2, z], size: [8, 4, 1], ...more })

describe('the way before a car', () => {
  /** So many metres to what is before you, no farther away than 30. */
  const before = (...all: Parameters<typeof drive>) => {
    const { s, from } = drive(...all)
    return room(s, from, north, 30)
  }

  test('is free where there is nothing but its own car, and ends at a wall', () => {
    expect(before()).toBe(Number.POSITIVE_INFINITY)
    expect(before([wall(-12)])).toBeCloseTo(11.5, 1)
    expect(before([wall(-40)])).toBe(Number.POSITIVE_INFINITY)
  })

  test('goes on through what a car pushes aside, to what comes after that', () => {
    const loose = [
      { id: 'one', kind: 'crate', pos: [0, 0.5, -6] },
      { id: 'two', kind: 'ball', pos: [0, 0.6, -9] },
      { id: 'three', kind: 'crate', pos: [0, 0.5, -11] },
    ]
    expect(before(loose)).toBe(Number.POSITIVE_INFINITY)
    expect(before([...loose, wall(-15)])).toBeCloseTo(14.5, 1)
  })

  test('goes up a ramp, but not through its back', () => {
    const [up, back] = [0, 180].map(turned =>
      before([{ id: 'ramp', kind: 'ramp', pos: [0, 0.75, -10], size: [6, 1.5, 6], rot: [0, turned, 0] }]),
    )
    expect([up, back]).toEqual([Number.POSITIVE_INFINITY, expect.closeTo(7)])
  })

  test('ends at somebody who stands there, and not at who stands beside it, behind it or on a roof', () => {
    const people = [
      [0.3, 0.9, -8],
      [0, 0.9, -5],
      [0.7, 0.9, -4],
      [0, 0.9, 6],
      [0, 5, -4],
      [0, 0.9, -40],
    ]
    const each = people.map(who => before([], [who]))
    expect(each).toEqual([expect.closeTo(7.5), expect.closeTo(4.5), ...Array(4).fill(Number.POSITIVE_INFINITY)])
    expect(before([], people)).toBeCloseTo(4.5)
    // Behind a wall they are in nobody's way, and before one they come first.
    expect(before([wall(-3)], people)).toBeCloseTo(2.5, 1)
    expect(before([wall(-7)], people)).toBeCloseTo(4.5)
  })

  test('is never less than nothing when somebody leans on the car', () => {
    expect(before([], [[0, 0.9, -0.3]])).toBe(0)
  })

  test('ends at the edge of the realm, where nobody sees anything', () => {
    const { s, game } = drive()
    const at = (x: number, z: number, way: { x: number; z: number }) => room(s, { x, y: 0.9, z }, { ...way, y: 0 }, 30)
    const slanting = { x: -Math.SQRT1_2, z: -Math.SQRT1_2 }
    // The ground is 900 metres wide. The nearer one of two edges counts.
    expect([at(0, -440, north), at(445, 0, { x: 1, z: 0 }), at(-440, -446, slanting)]).toEqual([
      expect.closeTo(9.5),
      expect.closeTo(4.5),
      expect.closeTo(3.5 * Math.SQRT2),
    ])
    expect([at(0, -400, north), at(0, -440, { x: 0, z: 1 })]).toEqual(Array(2).fill(Number.POSITIVE_INFINITY))
    // Whoever is there already gets no farther.
    expect(at(0, -449.8, north)).toBe(0)
    // And there the real rules stop a car: its nose is 2.35 metres before its middle.
    while (game.ride.z > -430) game.step(0, -1)
    for (let i = 0; i < 240; i++) game.step(0, -1)
    expect(game.ride.z - 2.35).toBeCloseTo(-449.5, 0)
  })

  test('is known to end there, for a car that stands before it and for no other', () => {
    const { realm } = drive().s
    const at = (x: number, z: number, heading: number) =>
      atEdge({ realm, position: new THREE.Vector3(x, 0.9, z), driving: { car: 0, seat: 0, heading, speed: 0 } })
    expect([at(0, -446, 0), at(446, 9, -Math.PI / 2), at(-446, 9, Math.PI / 2)]).toEqual([true, true, true])
    // Too far away, and with its back to it.
    expect([at(0, -440, 0), at(0, -446, Math.PI)]).toEqual([false, false])
    expect(atEdge({ realm, position: new THREE.Vector3(0, 0.9, -446), driving: undefined })).toBe(false)
    // At a slant it is one corner of its nose that stops the car, 1.2 metres before the edge.
    for (const turned of [30, 50, 70, 80, 85]) {
      const a = (turned / 180) * Math.PI
      const z = -449.5 + 1.03 * Math.sin(a) + (2.35 + 1.2) * Math.cos(a)
      const from = [z, z + 3 * Math.cos(a)].flatMap(z => [at(0, z, a), at(0, z, -a)])
      expect(from, `${turned} degrees`).toEqual([true, true, false, false])
    }
  })

  test('is seen along the ground, up and down the hills', () => {
    const hills = { biome: 'meadow', size: 260, height: 16, seed: 42, flat: 10 }
    const ground = new core.Client(JSON.stringify({ terrain: hills }))
    const steep: number[] = []
    for (let i = 0; i < 60; i++) {
      const [turn, to] = [i * 2.4, i * 1.7]
      const out = 40 + ((i * 7.3) % 60)
      const from = { x: Math.cos(turn) * out, z: Math.sin(turn) * out }
      const way = { x: -Math.sin(to), y: 0, z: -Math.cos(to) }
      const up = (far: number) => ground.height_at(from.x + way.x * far, from.z + way.z * far)
      steep.push(Math.abs(up(12) - up(0)))
      const look = (objects: object[]) => {
        const client = new core.Client(JSON.stringify({ terrain: hills, objects }))
        const s = { ...drive().s, client, realm: { terrain: hills } } as unknown as Session
        const far = room(s, { ...from, y: up(0) + 0.43 }, way, 20)
        client.free()
        return far
      }
      expect(look([]), `nothing at ${i}`).toBe(Number.POSITIVE_INFINITY)
      // It is as high as a parapet.
      const low = {
        id: 'low',
        kind: 'box',
        pos: [from.x + way.x * 12, up(12) + 0.6, from.z + way.z * 12],
        size: [8, 1.2, 1],
        rot: [0, (to * 180) / Math.PI, 0],
      }
      const far = look([low])
      expect(Math.abs(far - 11.5), `${far.toFixed(1)} metres to what is 11.5 away at ${i}`).toBeLessThan(1.5)
    }
    ground.free()
    expect(steep.filter(by => by > 1.5).length).toBeGreaterThan(20)
  })

  test('has nothing in it when the car stands on a hillside, and a ray comes out of the ground', () => {
    const { s, from } = drive()
    const strike = vi.spyOn(s.client, 'strike')
    const free = (up: number) => {
      strike.mockReturnValue(JSON.stringify([3, 0, up, 0, '']))
      return room(s, from, north, 30)
    }
    const near = expect.closeTo(3)
    expect([-0.9, -0.3, 0.3, 0.9].map(free)).toEqual([Number.POSITIVE_INFINITY, near, near, Number.POSITIVE_INFINITY])
  })

  test.each<[string, string, Others, boolean]>([
    ['a car of the traffic', 'traffic3', { cars: 4 }, false],
    ['a car that is parked in the same city', 'traffic4', { cars: 4 }, true],
    ['one of the traffic from which somebody has got out', 'traffic3', { cars: 4, left: ['traffic3'] }, true],
    [
      'one of the traffic that somebody drives',
      'traffic3',
      { cars: 4, left: ['traffic3'], seats: { traffic3: [0] } },
      false,
    ],
    ['one with somebody at its wheel', 'theirs', { seats: { theirs: [0] } }, false],
    ['one in which somebody sits beside the wheel', 'theirs', { seats: { theirs: [1, 2] } }, true],
    ['one with nobody in it', 'theirs', { cars: 4 }, true],
  ])('says what will not go away by itself: %s', (_, id, others, stays) => {
    const car = { id, kind: 'car', pos: [0, 0, -12] }
    const far = (more: (typeof car)[], still: Stays) => {
      const { s, from } = drive([car, ...more], [[0, 0.9, -5]], others)
      return room(s, from, north, 30, still)
    }
    // The person comes first, and will not stand there for ever.
    expect(far([], false)).toBeCloseTo(4.5)
    for (const still of [true, 'empty'] as const) {
      expect(far([], still)).toEqual(stays ? expect.closeTo(9.65, 0) : Number.POSITIVE_INFINITY)
      expect(far([wall(-20)], still)).toBeCloseTo(stays ? 9.65 : 19.5, 0)
    }
  })

  test.each<[string, { pos: number[]; rot?: number[] }, number, boolean, boolean?]>([
    ['who stands nose to nose with it', { pos: [0, 0, -7], rot: [0, 180, 0] }, 1, true],
    ['who has done so for a minute', { pos: [0, 0, -7], rot: [0, 180, 0] }, 60, true],
    ['who looks across its nose', { pos: [2, 0, -6], rot: [0, 135, 0] }, 1, true],
    ['who stands right behind it', { pos: [0, 0, 6.5] }, 1, true],
    ['who still comes nearer', { pos: [0, 0, -7], rot: [0, 180, 0] }, 0, false],
    ['who stands so far away that it is for another reason', { pos: [0, 0, -9], rot: [0, 180, 0] }, 1, false],
    ['whose nose is past it already', { pos: [1, 0, -5], rot: [0, 90, 0] }, 1, false],
    ['who has their back to it', { pos: [0, 0, -7] }, 19, false],
    ['who has stood there for longer than any red light', { pos: [0, 0, -7] }, 21, true, true],
  ])(
    'knows who drives and will stand there for ever all the same: somebody %s',
    (_, at, stood, stays, then = false) => {
      // A player, and a car of the traffic.
      const both: [string, Others][] = [
        ['theirs', { seats: { theirs: [0] } }],
        ['traffic3', { cars: 4 }],
      ]
      for (const [id, others] of both) {
        const { s, from } = drive([{ id, kind: 'car', ...at }], [], { ...others, stood })
        const way = { ...north, z: Math.sign(at.pos[2]) }
        const far = ([false, true, 'then', 'empty'] as const).map(still => room(s, from, way, 30, still) < 8)
        // There is somebody in it all the time. Whoever only waits for this car would go away after it.
        expect([id, ...far]).toEqual([id, true, stays, then, false])
      }
    },
  )

  test.each([
    [0, 3.2, true],
    [0, 4.8, false],
    [30, 3.2, false],
  ])('knows that those who turn off look to the side as well: %d metres from a crossing, %d beside them', (...at) => {
    const [off, beside, stays] = at
    // There is a crossing in the middle of this city.
    const city = { blocks: 2, block: 62, road: 14, cars: 4 }
    const theirs = { id: 'traffic3', kind: 'car', pos: [beside, 0, off - 6], rot: [0, 180, 0] }
    const { s, from } = drive([theirs], [], { stood: 1 })
    const mine = { ...from, z: from.z + off }
    const there = { ...s, realm: { ...s.realm, city }, position: mine } as unknown as Session
    expect(room(there, { ...mine, x: beside }, north, 30, true) < 8).toBe(stays)
  })

  test.each<[string, number, number, boolean, boolean]>([
    // Metres to the right of the middle of the street, and for so many seconds they have stood there.
    ['has parked at the kerb', 5.6, 1.1, true, true],
    ['has parked on the other side', -5.6, 1.1, true, true],
    ['has parked there, but not quite at the kerb', 4, 1.1, true, true],
    ['drives off from there', 5.6, 0, false, false],
    ['drives back and forth there', 5.6, 0.9, false, false],
    ['stands in the lane', 2.4, 19, false, false],
    ['stands in the lane, for longer than any red light', 2.4, 60, true, false],
    ['stands a little beside the lane, as in a queue', 3.7, 19, false, false],
  ])('knows who has parked and who is in a queue: somebody %s', (_, right, stood, stays, parked) => {
    const city = { blocks: 2, block: 62, road: 14, cars: 4 }
    for (const turned of [0, 180]) {
      const thing = { id: 'theirs', kind: 'car', pos: [right, 0, -45], rot: [0, turned, 0] }
      const { s, from } = drive([thing], [], { seats: { theirs: [0] }, stood })
      const position = { ...from, x: right, z: -30 }
      const there = { ...s, realm: { ...s.realm, city }, position } as unknown as Session
      const far = ([false, true, 'then', 'parked', 'empty'] as const).map(
        still => room(there, position, north, 30, still) < 14,
      )
      expect([turned, ...far]).toEqual([turned, true, stays, stays, parked, false])
    }
  })

  test('has nobody in it who waits for somebody on foot', () => {
    const theirs = { id: 'theirs', kind: 'car', pos: [0, 0, -7], rot: [0, 180, 0] }
    const { s, from } = drive([theirs], [], { seats: { theirs: [0] }, stood: 1 })
    expect(room({ ...s, driving: undefined } as Session, from, north, 30, true)).toBe(Number.POSITIVE_INFINITY)
  })
})

describe('a tap on the picture', () => {
  /** The camera is 4 metres above the ground and 6 behind the car, and looks this way. */
  const seen = (way: number[], things: Parameters<typeof drive>[0] = []) =>
    spotAt(drive(things).s, new THREE.Vector3(0, 4, 6), new THREE.Vector3(...way).normalize())

  test('on the ground is that place', () => {
    const spot = seen([1, -1, -1])
    expect(spot).toEqual({ x: expect.closeTo(4), y: expect.closeTo(0), z: expect.closeTo(2), far: false })
  })

  test('on a wall is the ground before it, also high up', () => {
    const [low, high] = [
      [0, -0.2, -1],
      [0, -0.02, -1],
    ].map(way => seen(way, [wall(-10)]))
    for (const spot of [low, high])
      expect(spot).toEqual({ x: expect.closeTo(0), y: expect.closeTo(0), z: expect.closeTo(-9.15), far: false })
  })

  test('on a roof is a place on that roof', () => {
    const roof = wall(-10, { size: [8, 1, 8], pos: [0, 2.5, -10] })
    expect(seen([0, -0.06, -1], [roof])).toMatchObject({ y: expect.closeTo(3), far: false })
  })

  test('on the sky, or on what is too far away to tell how far, is only a direction', () => {
    const east = { x: expect.closeTo(1000), z: expect.closeTo(6), far: true }
    expect([seen([1, 0.3, 0]), seen([1, -0.01, 0])]).toEqual([
      expect.objectContaining(east),
      expect.objectContaining(east),
    ])
  })

  test('straight up is nowhere, and does no harm', () => {
    const { x, z } = seen([0, 1, 0])
    expect([x, z].every(Number.isFinite)).toBe(true)
  })
})
