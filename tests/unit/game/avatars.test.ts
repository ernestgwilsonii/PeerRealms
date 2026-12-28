// @vitest-environment happy-dom
/** People as you see them, yourself and others: which way they face, how they stand and sit, and what they do. */
import * as THREE from 'three/webgpu'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { Avatar } from '../../../web/src/game/avatars.ts'
import { levels } from '../../../web/src/game/quality.ts'
import { core } from '../../helpers/core.ts'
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
  const ann = new Avatar({ id: 1, name: 'Ann', color: '#ff8800', look: 'Female_Adult_01', score: 0 })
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
