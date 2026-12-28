// @vitest-environment happy-dom
/** People as you see them, yourself and others: which way they face, how they stand and sit, and what they do. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as THREE from 'three/webgpu'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { Avatar, crowd, loadPeople, person } from '../../../web/src/game/avatars.ts'
import type { Car } from '../../../web/src/game/cars.ts'
import { gltf } from '../../../web/src/game/gltf.ts'
import { levels } from '../../../web/src/game/quality.ts'
import { core, root } from '../../helpers/core.ts'
import { arrive, cameraAt, drawn, gameFiles, moves, online, openRealm, people, standIns, type Visit } from './setup.ts'

beforeEach(async () => {
  await standIns()
  online(gameFiles())
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** Ann and Ben in one realm. Each of them sees themselves first, and then the other. Ann looks where `yaw` says. */
async function together(file: object = {}, yaw = 0) {
  const realm = openRealm({ spawn: [0, 1, 0], ...file })
  const [ann, ben] = [(await realm.join('Ann')).enter(), (await realm.join('Ben')).enter()]
  ann.yaw = yaw
  await realm.pass(0.5)
  return {
    realm,
    ann,
    ben,
    /** Into the nearest car, one after the other. Whoever is first drives. */
    async getIn(...who: Visit[]) {
      for (const v of who) {
        v.session.send({ t: 'use' })
        await realm.pass(0.5)
      }
    },
  }
}

/** Where somebody's face points. */
const faces = (who: THREE.Object3D) => {
  const { x, z } = new THREE.Vector3(0, 0, 1).applyQuaternion(who.quaternion)
  return ['north', 'east', 'south', 'west'][Math.round(Math.atan2(x, -z) / (Math.PI / 2) + 4) % 4]
}
/** How high somebody's hips are, in metres. */
const hips = (who: THREE.Object3D) => who.getObjectByName('Bip01')!.getWorldPosition(new THREE.Vector3()).y
/** The move that somebody's body is in. */
const move = (who: THREE.Object3D) => {
  const height = (hips(who) - who.position.y + core.stand_height()) * 100
  return Object.keys(moves).find(m => Math.abs(moves[m] - height) < 0.5)
}

describe('which way people face', () => {
  test('is where they look when they arrive, and where they walk from then on', async () => {
    const { realm, ann, ben } = await together({}, Math.PI / 2) // a quarter turn to the left
    expect(people(ann).map(faces)).toEqual(['west', 'north'])
    expect(people(ben).map(faces)).toEqual(['north', 'west'])
    for (const [x, z, way] of [
      [0, -1, 'west'],
      [1, 0, 'north'],
      [0, 1, 'east'],
      [-1, 0, 'south'],
    ] as const) {
      Object.assign(ann.keys, { x, z })
      await realm.pass(1)
      expect([faces(people(ann)[0]), faces(people(ben)[1])]).toEqual([way, way])
    }
    ann.keys.x = 0
    await realm.pass(1)
    expect([faces(people(ann)[0]), faces(people(ben)[1])]).toEqual(['south', 'south'])
    // A gesture is meant for whoever they are looking at.
    ann.session.playEmote(0)
    await realm.pass(1)
    expect([faces(people(ann)[0]), faces(people(ben)[1])]).toEqual(['west', 'west'])
  })

  test('is ahead in a car, with everybody in their own seat, whichever way the car stands', async () => {
    const { ann, ben, getIn } = await together({
      objects: [
        { id: 'car', kind: 'car', pos: [2, 0.2, 0], rot: [0, 90, 0] },
        { id: 'beside it', kind: 'car', pos: [2, 0.2, 2.6], rot: [0, 90, 0] },
        { id: 'slope', kind: 'box', pos: [2.5, 0, 1], rot: [0, 0, 15], size: [4, 0.4, 7] },
      ],
    })
    await getIn(ann, ben)
    const up = (o: THREE.Object3D) => new THREE.Vector3(0, 1, 0).applyQuaternion(o.quaternion)
    for (const [v, seats] of [
      [ann, [0, 1]],
      [ben, [1, 0]],
    ] as const) {
      const car = v.session.objects.cars.get('car')!
      expect(up(car.group).y).toBeLessThan(0.99) // it leans
      for (const [i, who] of people(v).entries()) {
        const at = car.group.worldToLocal(who.position.clone())
        const [x, , z] = car.seat(seats[i])
        expect([at.x, at.z]).toEqual([expect.closeTo(x, 1), expect.closeTo(z, 1)])
        expect(faces(who)).toBe('west')
        expect(up(who).distanceTo(up(car.group))).toBeCloseTo(0)
      }
    }
  })
})

test('people stand on the ground with their feet, and sit on their seat with their hips', async () => {
  const { ann, ben, getIn } = await together({ objects: [{ id: 'car', kind: 'car', pos: [2.5, 0.1, 0] }] })
  const both = () => [people(ann)[0], people(ben)[1]].map(hips)
  const standing = moves.Idle / 100
  expect(both()).toEqual([expect.closeTo(standing, 1), expect.closeTo(standing, 1)])
  await getIn(ann)
  const car = ann.session.objects.cars.get('car')!
  const seat = car.group.localToWorld(new THREE.Vector3(...car.seat(0)))
  expect(both()).toEqual([expect.closeTo(seat.y, 1), expect.closeTo(seat.y, 1)])
})

// README.md says which key makes which gesture. The keys 1 to 6 are gestures 0 to 5.
test.each(['Wave', 'Dance', 'Cheer', 'Yes', 'No', 'Clap'].map((name, i) => [name, i] as const))(
  'a gesture is what its key promises, for you and for everybody (%s)',
  async (name, gesture) => {
    const { realm, ann, ben } = await together()
    expect([move(people(ann)[0]), move(people(ben)[1])]).toEqual(['Idle', 'Idle'])
    ann.session.playEmote(gesture)
    await realm.pass(0.5)
    expect([move(people(ann)[0]), move(people(ben)[1])]).toEqual([name, name])
  },
)

// crouch.test.ts has the characters that can bend. The one here is all hips.
test('whoever ducks stands or walks, and a body without legs stays upright instead of breaking', async () => {
  const ann = new Avatar({ id: 1, name: 'Ann', color: '#ff8800', look: 'Female_Adult_01', score: 0, holds: 'nothing' })
  await arrive()
  let z = 0
  /** What the body does after half a second of this. */
  const after = (anim: number, speed: number) => {
    for (let i = 0; i < 30; i++) {
      z += speed / 60
      ann.update(1 / 60, 0, core.stand_height(), z, 0, anim, new THREE.Vector3(5, 2, z), false)
    }
    return move(ann.group)
  }
  expect([after(7, 0), after(8, 2.5), after(1, 2.5), after(0, 0)]).toEqual(['Idle', 'Walk', 'Jog', 'Idle'])
})

test.each([
  ['waves', 10, 'Wave', false],
  ['claps', 15, 'Clap', false],
  ['waves and stays down', 20, 'Wave', true],
  ['claps and stays down', 25, 'Clap', true],
  // What a newer host may say one day.
  ['only stands', 9, 'Idle', false],
  ['only stands', 16, 'Idle', false],
  ['only stands', 26, 'Idle', false],
  ['only stands', 99, 'Idle', false],
])('somebody who crouches %s when the host says %d', async (_, anim, name, down) => {
  const ann = new Avatar({ id: 1, name: 'Ann', color: '#ff8800', look: 'Female_Adult_01', score: 0, holds: 'nothing' })
  await arrive()
  const does = (anim: number) => {
    for (let i = 0; i < 30; i++)
      ann.update(1 / 60, 0, core.stand_height(), 0, 0, anim, new THREE.Vector3(5, 2, 0), false)
    return [move(ann.group), ann.crouches]
  }
  expect([does(7), does(anim)]).toEqual([
    ['Idle', true],
    [name, down],
  ])
})

test('names float over others who are near, and never over yourself, on foot and in a car', async () => {
  const { ann, ben, getIn } = await together({ objects: [{ id: 'car', kind: 'car', pos: [2.5, 0.1, 0] }] })
  // People are placed by their middle, and their head is as far above it as the ground is below.
  const overhead = (o: THREE.Object3D) => o instanceof THREE.Sprite && o.visible && o.position.y > core.stand_height()
  /** Who has a name over their head, seen from so many metres away. */
  const named = (away: number) => {
    ann.session.update(1 / 60, 0, 1, cameraAt(0, 2, away), 0, false, levels.low)
    return people(ann).map(who => who.children.some(overhead))
  }
  const check = () =>
    expect([5, 80, 5].map(named)).toEqual([
      [false, true],
      [false, false],
      [false, true],
    ])
  check()
  await getIn(ann, ben)
  check()
})

test('through your own eyes you see the inside of your car, and never your own head', async () => {
  const { ann, getIn } = await together({
    terrain: { biome: 'desert', height: 0 }, // no woods to count
    objects: [{ id: 'car', kind: 'car', pos: [2.5, 0.1, 0], text: 'suv' }],
  })
  /** Whether Ann sees herself and Ben, and how many parts of the car. */
  const seen = (firstPerson: boolean) => {
    ann.session.update(1 / 60, 0, 1, cameraAt(0, 2, 5), 0, firstPerson, levels.low)
    return [...people(ann).map(who => drawn(who).length > 0), drawn(ann.session.objects.group).length]
  }
  const outside = [true, true, 1 + 4] // the body of the car, and its wheels
  expect([false, true, false].map(seen)).toEqual([outside, [false, true, 1 + 4], outside])
  await getIn(ann)
  expect([false, true, false].map(seen)).toEqual([outside, [false, true, 1 + 4 + 1], outside])
})

// The people above are all hips. This man has all his bones and his real moves.
describe('somebody with a pistol in their hands', () => {
  const at = (...spot: THREE.Vector3Tuple) => new THREE.Vector3(...spot)

  beforeAll(() => {
    // Pictures need a browser, and change nothing about the bodies. This takes the place of what loads them.
    gltf.register(() => ({ name: 'EXT_texture_webp', loadTexture: async () => new THREE.Texture() }) as never)
  })
  beforeEach(() => {
    vi.mocked(gltf.loadAsync).mockImplementation(url => {
      const { buffer, byteOffset, byteLength } = readFileSync(join(root, 'web/public', url))
      return gltf.parseAsync(buffer.slice(byteOffset, byteOffset + byteLength) as ArrayBuffer, '')
    })
  })

  /** Somebody who aims straight ahead, and you beside them, so many metres away. */
  class Someone {
    readonly avatar: Avatar
    readonly at = at(0, core.stand_height(), 0)
    away = 5
    shadow = true
    /** You see through their eyes, which are here. */
    eyes?: THREE.Vector3

    constructor(...armed: [armed?: boolean]) {
      const info = { id: 1, name: 'Ann', color: '#ff8800', look: 'Male_Adult_04', score: 0, holds: 'nothing' } as const
      this.avatar = new Avatar(info, ...armed)
      this.avatar.doing = { what: 'pistol', up: true, pitch: 0 }
    }

    /** One picture after the other for so many seconds, at this speed along x and z. After each it calls `look`. */
    does(anim: number, seconds: number, { x = 0, z = 0, yaw = 0 } = {}, look?: () => void) {
      for (let i = 0; i < Math.round(seconds * 60); i++) {
        this.at.add(at(x / 60, 0, z / 60))
        this.avatar.update(1 / 60, ...this.at.toArray(), yaw, anim, at(this.away, 0, 0).add(this.at), this.shadow)
        this.avatar.within(this.eyes)
        this.avatar.group.updateMatrixWorld()
        look?.()
      }
      return this
    }

    bone = (name = '') => this.avatar.group.getObjectByName(`Bip01${name}`)!.getWorldPosition(at(0, 0, 0))

    /** What is drawn of them: their body, which is "near" or "far", and what they have in their hands. */
    get parts() {
      const all: THREE.Mesh[] = []
      this.avatar.group.traverseVisible(o => {
        if (o instanceof THREE.Mesh) all.push(o)
      })
      return all
    }

    /** Where they aim, as the yaw of somebody who looks there. */
    get aim() {
      const { x, z } = at(0, 0, 1).applyQuaternion(this.parts[1].getWorldQuaternion(new THREE.Quaternion()))
      return Math.atan2(x, z)
    }

    get hips() {
      return this.avatar.group.rotation.y
    }
  }

  async function somebody(...armed: [armed?: boolean]) {
    const who = new Someone(...armed)
    await who.avatar.dressed
    return who
  }
  /** One who has it in their hands, and one who never has anything there. */
  const two = async () => [await somebody(true), await somebody()]

  const car = { group: new THREE.Group(), seat: () => [0, 0.4, 0] } as unknown as Car

  /** The largest difference between how these two hold their bones. */
  function difference(...both: Someone[]) {
    const [a, b] = both.map(({ avatar }) => {
      const all: number[] = []
      avatar.group.traverse(o => {
        if (o instanceof THREE.Bone) all.push(...o.quaternion)
      })
      return all
    })
    expect(a.length).toBeGreaterThan(200)
    return Math.max(...a.map((v, i) => Math.abs(v - b[i])))
  }

  /** Degrees from one direction to the other. */
  const apart = (a: number, b: number) => THREE.MathUtils.radToDeg(Math.acos(Math.cos(a - b)))

  test.each([
    [0, 'forwards'],
    [45, 'forwards'],
    [90, 'forwards'],
    [135, 'backwards'],
    [180, 'backwards'],
    [225, 'backwards'],
    [270, 'forwards'],
    [315, 'forwards'],
  ])('aims where they look and walks %i degrees beside that, %s', async (aside, how) => {
    const yaw = 2.5
    const way = yaw + THREE.MathUtils.degToRad(aside)
    const along = at(Math.sin(way), 0, Math.cos(way))
    for (const [anim, speed] of [
      [1, 1.5],
      [8, 2], // crouched
    ]) {
      const who = await somebody(true)
      const { x, z } = along.clone().multiplyScalar(speed)
      // Without a stop after they have gone the other way.
      who.does(anim, 0.5, { x: -x, z: -z, yaw }).does(anim, 1, { x, z, yaw })
      const feet = () => ['_L_Foot', '_R_Foot'].map(who.bone)
      let before = feet()
      let slides = 0
      who.does(anim, 2, { x, z, yaw }, () => {
        const now = feet()
        const down = now[0].y < now[1].y ? 0 : 1
        slides += now[down].clone().sub(before[down]).dot(along)
        before = now
        expect(apart(who.aim, yaw)).toBeLessThan(1)
      })
      // A foot that went the wrong way would be twice as fast as they are.
      expect(Math.abs(slides / 2)).toBeLessThan(speed * 0.6)
      expect(apart(who.hips, how === 'forwards' ? way : way + Math.PI)).toBeLessThan(30)
      // Nobody can twist more than this.
      expect(apart(who.hips, yaw)).toBeLessThan(65)
    }
  })

  test.each([
    ['an aimed pistol', { what: 'pistol', up: true }],
    ['an aimed rifle', { what: 'rifle', up: true }],
    ['a ready bow', { what: 'bow' }],
    ['a drawn bow', { what: 'bow', up: true, draw: 1 }],
  ] as const)('is not wrung at the waist with %s, whichever way they walk', async (_, how) => {
    const who = await somebody(true)
    who.avatar.doing = { pitch: 0, ...how }
    for (let way = 0; way < 2 * Math.PI; way += Math.PI / 4) {
      who.does(1, 1, { x: Math.sin(way) * 1.5, z: Math.cos(way) * 1.5 })
      const [left, right] = ['_L_UpperArm', '_R_UpperArm'].map(who.bone)
      const chest = Math.atan2(right.z - left.z, left.x - right.x)
      expect(apart(chest, who.hips)).toBeLessThan(90)
    }
  })

  test('does not swing their hips to and fro when they walk sideways', async () => {
    const who = await somebody(true)
    const hips = [90, 100, 85, 100, 85].map(aside => {
      const way = THREE.MathUtils.degToRad(aside)
      return who.does(1, 0.5, { x: Math.sin(way) * 1.5, z: Math.cos(way) * 1.5 }).hips
    })
    for (const turned of hips) expect(apart(turned, hips[0])).toBeLessThan(1)
  })

  test('turns with their look when they stand, and somebody with empty hands does not', async () => {
    const [who, other] = await two()
    for (const one of [who, other]) one.does(0, 0.5)
    // They aim there at once, and their feet follow.
    const aims = () => expect(apart(who.aim, 1.5)).toBeLessThan(1)
    who.does(0, 0.05, { yaw: 1.5 }, aims)
    expect(who.hips).toBeGreaterThan(0.2)
    expect(who.hips).toBeLessThan(1.2)
    who.does(0, 1, { yaw: 1.5 }, aims)
    other.does(0, 1, { yaw: 1.5 })
    expect([who.hips, other.hips]).toEqual([expect.closeTo(1.5), 0])
  })

  test.each([
    ['wave', 0, 10],
    ['clap', 0, 15],
    ['wave while they crouch', 7, 20],
    ['clap while they crouch', 7, 25],
  ])('puts it away to %s, and takes it out again', async (_, still, gesture) => {
    const [who, other] = await two()
    const after = (anim: number, seconds: number) => {
      for (const one of [who, other]) one.does(anim, seconds)
      return [who.avatar.armed, who.parts.length, difference(who, other) > 0]
    }
    const holds = [true, 2, true]
    const free = [false, 1, false]
    expect(after(still, 0.5)).toEqual(holds)
    expect(after(gesture, 0.2)).toEqual(free)
    expect(after(gesture, 1)).toEqual(free)
    expect(after(still, 0.2)).toEqual(holds)
    for (const low of [who.bone().y < 0.6, who.avatar.crouches]) expect(low).toBe(still === 7)
  })

  test.each([
    ['standing', 0, 10],
    ['crouching', 7, 20],
  ])(
    'stops waving when they fire, though the host may not know that yet, and can wave again (%s)',
    async (_, still, wave) => {
      const [who, other] = await two()
      other.avatar.doing = undefined
      const high = other.does(wave, 1).bone('_R_Hand').y
      who.does(wave, 0.5)
      expect(who.avatar.armed).toBe(false)
      who.avatar.jump()
      // In the same picture, and for as long as the news of it takes.
      who.does(wave, 1 / 60)
      expect([who.avatar.armed, who.avatar.kick > 0.8]).toEqual([true, true])
      who.does(wave, 0.3)
      expect(who.avatar.armed).toBe(true)
      expect(who.avatar.crouches).toBe(still === 7)
      who.does(still, 0.3)
      expect(who.avatar.armed).toBe(true)
      who.does(wave, 1)
      expect(who.avatar.armed).toBe(false)
      expect(who.bone('_R_Hand').y).toBeCloseTo(high, 1)
    },
  )

  test.each([
    [5, 'near'],
    [30, 'far'],
  ])('has both hands free in a car, and it back in them after that (%i metres away)', async (away, body) => {
    const [who, other] = await two()
    for (const one of [who, other]) one.does(0, 0.5)
    for (let i = 0; i < 12; i++) for (const { avatar } of [who, other]) avatar.ride(1 / 60, car, 0, at(away, 1, 0))
    expect([who.avatar.armed, difference(who, other)]).toEqual([false, 0])
    // The shadow of the car is enough.
    expect(who.parts.map(({ name, castShadow }) => [name, castShadow])).toEqual([[body, false]])
    who.does(0, 0.2)
    expect([who.avatar.armed, who.parts.length]).toEqual([true, 2])
  })

  test('sits in a car as soon as their body is there, if they have driven off before that', async () => {
    const who = new Someone(true).does(0, 0.1)
    const ride = () => who.avatar.ride(1 / 60, car, 0, at(5, 1, 0))
    ride()
    expect(who.parts).toHaveLength(0)
    await who.avatar.dressed
    ride()
    expect(who.parts.map(({ name }) => name)).toEqual(['near'])
  })

  test('feels a shot, which starts in front of their face', async () => {
    const [who, other] = await two()
    const shots = [who, other].map(one => {
      one.at.set(100, 50, -20)
      one.does(0, 0.5, { yaw: Math.PI / 2 }) // along x
      one.avatar.jump()
      const { x, y, z } = one.avatar.muzzle(at(0, 0, 0)).sub(one.at)
      return [one.avatar.kick, x, y, z, one.does(0, 0.15).avatar.kick]
    })
    const near = (...spot: number[]) => spot.map(v => expect.closeTo(v, 1))
    expect(shots).toEqual([
      [1, ...near(0.6, 0.7, 0.1), 0],
      [0, 0, 0, 0, 0],
    ])
  })

  test('sees it through their own eyes wherever they look, and nothing of their head', async () => {
    const [who, other] = await two()
    /** How near their body comes to this place, and how high it reaches. */
    const skin = ({ avatar }: Someone, from = at(0, 0, 0)) => {
      const body = avatar.group.getObjectByName('near') as THREE.SkinnedMesh
      const all = Array.from({ length: body.geometry.attributes.position.count }, (_, i) =>
        body.getVertexPosition(i, at(0, 0, 0)).applyMatrix4(body.matrixWorld),
      )
      return { near: Math.min(...all.map(v => v.distanceTo(from))), top: Math.max(...all.map(v => v.y)) }
    }
    const eyes = at(20, 31.6, -7)
    who.eyes = eyes
    /** Where the muzzle and a finger are in the picture. */
    const seen = [
      [0, 0],
      [2, 0.7],
      [4, -0.7],
    ].map(([yaw, pitch]) => {
      who.avatar.doing = { what: 'pistol', own: true, pitch }
      who.does(0, 1, { yaw })
      expect(skin(who, eyes).near).toBeGreaterThan(0.07)
      expect(who.parts.map(({ castShadow }) => castShadow)).toEqual([false, false])
      const camera = cameraAt(...eyes.toArray(), yaw + Math.PI)
      camera.rotation.x = pitch
      camera.updateMatrixWorld()
      const spots = [who.avatar.muzzle(at(0, 0, 0)), who.bone('_R_Finger1')]
      return spots.flatMap(spot => spot.project(camera).toArray())
    })
    for (const v of seen[0]) expect(Math.abs(v)).toBeLessThan(0.9)
    for (const spots of seen) expect(spots).toEqual(seen[0].map(v => expect.closeTo(v, 1)))
    // Seen from outside they have a head again.
    who.eyes = undefined
    who.avatar.doing = undefined
    for (const one of [who, other]) one.does(0, 0.5)
    expect(skin(who).top).toBeCloseTo(skin(other).top)
    expect(who.parts.map(({ castShadow }) => castShadow)).toEqual([true])
  })

  test.each([
    [5, 'near'],
    [30, 'far'],
    [70, 'far'],
  ])('has it in their hand from %i metres away, with a shadow only if that is wanted', async (away, body) => {
    const who = await somebody(true)
    who.away = away
    who.does(0, 0.5).does(1, 0.5, { x: 1.5 }, () => {
      const pistol = who.parts[1].getWorldPosition(at(0, 0, 0))
      expect(pistol.distanceTo(who.bone('_R_Finger2'))).toBeLessThan(0.05)
    })
    for (const shadow of [true, false]) {
      who.shadow = shadow
      who.does(0, 0.1)
      expect(who.parts.map(({ name, castShadow }) => [name, castShadow])).toEqual([
        [body, shadow],
        ['', shadow],
      ])
    }
  })

  test('moves in every picture near you, and less often far away, where nobody can tell', async () => {
    const who = await somebody(true)
    const knee = who.avatar.group.getObjectByName('Bip01_L_Calf')!
    /** How many ways of bending their knee you see in a second. */
    const moves = [5, 30, 70].map(away => {
      who.away = away
      const seen = new Set<string>()
      who.does(1, 1, { x: 1.5 }, () => seen.add(knee.quaternion.toArray().join()))
      return seen.size
    })
    expect(moves[0]).toBe(60)
    expect(moves[1]).toBeGreaterThan(10)
    expect(moves[1]).toBeLessThan(25)
    expect(moves[2]).toBeGreaterThan(5)
    expect(moves[2]).toBeLessThan(10)
  })

  test('takes it along when they go, and the graphics card keeps nothing of it', async () => {
    const who = await somebody(true)
    const realm = new THREE.Scene().add(who.avatar.group)
    const kept = new Set<unknown>()
    const keep = (thing: { addEventListener: (what: 'dispose', then: () => void) => void }) => {
      kept.add(thing)
      thing.addEventListener('dispose', () => kept.delete(thing))
    }
    for (const what of ['pistol', 'bow', 'light'] as const) {
      who.avatar.doing = { what, pitch: 0, draw: what === 'bow' ? 1 : 0 }
      who.does(0, 0.5).parts.forEach(keep)
      // Its string is their own.
      if (what === 'bow') keep(who.parts[2].geometry)
    }
    expect(kept.size).toBeGreaterThan(6)
    who.avatar.dispose()
    expect([kept.size, realm.children.length]).toEqual([0, 0])
  })
})

test('people have something in their hands only where the rules of the realm say so', async () => {
  for (const [rules, more] of [
    [{}, 0],
    [{ weapons: 'practice' }, 1],
  ] as const) {
    const { realm, ann, ben } = await together({ rules })
    /** How many things are drawn of Ann, on her own screen and on Ben's. */
    const parts = () => [people(ann)[0], people(ben)[1]].map(who => drawn(who).length)
    const before = parts()
    ann.session.hands({ what: 'pistol', pitch: 0 })
    await realm.pass(0.5)
    expect(parts()).toEqual(before.map(many => many + more))
  }
})

test('passers-by are all the characters we have in turn, and a look that we do not have is always the same one', async () => {
  const all = (await loadPeople('high')).map(({ id }) => id)
  expect(all.length).toBeGreaterThan(1)
  expect([...all, ...all].map((_, n) => crowd(n))).toEqual([...all, ...all])
  expect(person('Somebody from elsewhere')).toBe(person('Somebody from elsewhere'))
})

test.each([
  ['low', 'Female_Adult_04', 512, false],
  ['medium', 'Female_Adult_09', 512, true],
  ['high', 'Female_Adult_12', 1024, true],
] as const)('pictures of people are smaller where memory is short (%s)', async (detail, look, size, relief) => {
  const smaller = async (_: object, { resizeWidth, resizeHeight }: ImageBitmapOptions) => {
    return { width: resizeWidth, height: resizeHeight }
  }
  vi.stubGlobal('createImageBitmap', smaller)
  const { 'people/Female_Adult_01.glb': body, ...files } = gameFiles() as any
  const { material } = body.scene.getObjectByName('near')
  material.map.image = { width: 1024, height: 1024 }
  material.normalMap = new THREE.Texture()
  online({ ...files, [`people/${look}.glb`]: body })
  await loadPeople(detail)
  const { map, normalMap } = ((await person(look)).root.getObjectByName('far') as any).material
  expect([map.image, !!normalMap]).toEqual([{ width: size, height: size }, relief])
})

test('a body with other bones does not stop every picture in a realm with weapons', async () => {
  const info = { id: 1, name: 'Ann', color: '#ff8800', look: 'Female_Adult_01', score: 0, holds: 'nothing' } as const
  const who = new Avatar(info, true)
  await who.dressed
  who.within()
  who.within(new THREE.Vector3(0, 1.6, 0))
})
