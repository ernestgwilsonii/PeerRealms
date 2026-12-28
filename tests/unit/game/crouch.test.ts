// @vitest-environment happy-dom
/** Crouching, with the real characters and their real moves: how low they get, and that nothing else changes. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as THREE from 'three/webgpu'
import { beforeAll, describe, expect, test, vi } from 'vitest'
import { Avatar, type Person } from '../../../web/src/game/avatars.ts'
import type { Car } from '../../../web/src/game/cars.ts'
import { gltf } from '../../../web/src/game/gltf.ts'
import { bendLimb } from '../../../web/src/game/skeleton.ts'
import { core, root } from '../../helpers/core.ts'
import { standIns } from './setup.ts'

const people: Person[] = JSON.parse(readFileSync(join(root, 'web/public/people/people.json'), 'utf8'))
/** All women have the same bones and moves, and so have all men. */
const [woman, man] = ['women', 'men'].map(moves => people.find(p => p.moves === moves)!.id)

beforeAll(async () => {
  await standIns()
  // Pictures need a browser, and change nothing about the bodies. This takes the place of what loads them.
  gltf.register(() => ({ name: 'EXT_texture_webp', loadTexture: async () => new THREE.Texture() }) as never)
  vi.mocked(gltf.loadAsync).mockImplementation(url => {
    const { buffer, byteOffset, byteLength } = readFileSync(join(root, 'web/public', url))
    return gltf.parseAsync(buffer.slice(byteOffset, byteOffset + byteLength) as ArrayBuffer, '')
  })
})

/** The numbers that the core has for what people do. */
const [stand, walk, run, jump, duck, sneak, wave] = [0, 1, 2, 3, 7, 8, 10]
/** Gestures: wave, dance, cheer, yes, no, clap. While somebody crouches their numbers are higher by ten. */
const gestures = [10, 11, 12, 13, 14, 15]

/** Somebody on their way south. You keep beside them, so many metres away. */
class Someone {
  avatar: Avatar
  private away: number
  private z = 0

  constructor(look: string, away: number) {
    this.avatar = new Avatar({ id: 1, name: 'Ann', color: '#ff8800', look, score: 0, holds: 'nothing' })
    this.away = away
  }

  /** One frame. `speed` is in metres per second. */
  step(anim: number, speed = 0) {
    this.z += speed / 60
    const y = core.stand_height()
    this.avatar.update(1 / 60, 0, y, this.z, 0, anim, new THREE.Vector3(this.away, y, this.z), false)
  }

  does(anim: number, seconds: number, speed = 0) {
    for (let i = 0; i < Math.round(seconds * 60); i++) this.step(anim, speed)
  }

  bone = (name: string) => this.avatar.group.getObjectByName(`Bip01${name}`)!
  /** Where the joint is that this bone turns in, in metres. The ground is at 0. */
  at = (name: string) => this.bone(name).getWorldPosition(new THREE.Vector3())
  /** Where two of the sides of this bone point. */
  sides(name: string) {
    this.bone(name).updateWorldMatrix(true, false)
    return [0, 1].map(i => new THREE.Vector3().setFromMatrixColumn(this.bone(name).matrixWorld, i).normalize())
  }

  /** How high their name is. */
  name() {
    return this.avatar.group.children.find(o => o instanceof THREE.Sprite)!.getWorldPosition(new THREE.Vector3()).y
  }

  /** How high the highest point of their body is. */
  top() {
    const body = this.avatar.group.getObjectByName('near') as THREE.SkinnedMesh
    this.avatar.group.updateMatrixWorld()
    const p = new THREE.Vector3()
    const heights = Array.from({ length: body.geometry.attributes.position.count }, (_, i) => {
      return body.getVertexPosition(i, p).applyMatrix4(body.matrixWorld).y
    })
    return heights.reduce((a, b) => Math.max(a, b))
  }
}

/** Two people with the same looks: one to duck, and one to compare with. */
async function twins(look = woman, away = 5) {
  const both = [new Someone(look, away), new Someone(look, away)]
  await vi.waitFor(() => {
    for (const { avatar } of both) expect(avatar.group.children).toHaveLength(2) // their name and their body
  })
  return both
}

/** How differently they hold this bone, in radians. */
function turned(name: string, a: Someone, b: Someone) {
  const other = b.sides(name)
  return Math.max(...a.sides(name).map((side, i) => side.distanceTo(other[i])))
}

/** The largest difference between their bones, in centimetres or as part of a turn. */
function difference(a: Someone, b: Someone) {
  const [one, other] = [a, b].map(who => {
    const all: number[] = []
    who.avatar.group.traverse(o => {
      if (o instanceof THREE.Bone) all.push(...o.position.toArray(), ...o.quaternion.toArray())
    })
    return all
  })
  expect(one.length).toBeGreaterThan(300) // the whole body
  return Math.max(...one.map((v, i) => Math.abs(v - other[i])))
}

describe.each(people.map(p => [p.name, p.id]))('%s', (_, id) => {
  test.each([
    ['standing', duck, stand, 0],
    ['walking', sneak, walk, 1.5],
  ])('gets low enough while %s, looks ahead, and has their name above their head', async (_, low, upright, speed) => {
    const [who, twin] = await twins(id)
    who.does(low, 1, speed)
    twin.does(upright, 1, speed)
    expect(twin.top()).toBeGreaterThan(1.6)
    expect(who.top()).toBeGreaterThan(1.05)
    expect(who.top()).toBeLessThan(1.2)
    expect(who.at('').y).toBeLessThan(0.6) // the hips
    expect(turned('_Head', who, twin)).toBeLessThan(0.001)
    for (const { name, top } of [who, twin].map(w => ({ name: w.name(), top: w.top() }))) {
      expect(name - top).toBeGreaterThan(0.15)
      expect(name - top).toBeLessThan(0.4)
    }
  })

  test.each([
    ['standing', duck, stand, 0],
    ['walking', sneak, walk, 1.5],
  ])('keeps their feet where they were while %s, with their knees ahead', async (_, low, upright, speed) => {
    const [who, twin] = await twins(id)
    let [moved, tilted, knee, ahead] = [0, 0, 9, 9]
    // Down, about two steps of each foot, and up again.
    for (let i = 0; i < 180; i++) {
      who.step(i < 150 ? low : upright, speed)
      twin.step(upright, speed)
      for (const side of ['_L', '_R']) {
        const [hip, joint, ankle] = ['_Thigh', '_Calf', '_Foot'].map(part => who.at(side + part))
        moved = Math.max(moved, ankle.distanceTo(twin.at(`${side}_Foot`)))
        tilted = Math.max(tilted, turned(`${side}_Foot`, who, twin))
        if (i < 12 || i >= 150) continue
        knee = Math.min(knee, joint.y)
        ahead = Math.min(ahead, joint.z - (hip.z + ankle.z) / 2)
      }
      if (i === 149) expect(who.at('').y).toBeLessThan(0.6)
    }
    expect(moved).toBeLessThan(0.001)
    expect(tilted).toBeLessThan(0.001)
    expect(knee).toBeGreaterThan(0.12)
    expect(ahead).toBeGreaterThan(0.1)
  })
})

describe('gestures while crouched', () => {
  test.each([
    ['a woman', woman],
    ['a man', man],
  ])('of %s stay low, and their arms and head do the same as when they stand', async (_, look) => {
    for (const gesture of gestures) {
      const [who, twin] = await twins(look)
      let [high, low] = [0, 9]
      for (let i = 0; i < 180; i++) {
        who.step(gesture + 10)
        twin.step(gesture)
        if (i < 15) continue
        for (const arm of ['_L_UpperArm', '_L_Forearm', '_L_Hand', '_R_UpperArm', '_R_Forearm', '_R_Hand', '_Head'])
          expect(turned(arm, who, twin)).toBeLessThan(0.001)
        high = Math.max(high, who.at('').y)
        low = Math.min(low, who.at('_Head').y)
      }
      expect(high).toBeLessThan(0.6)
      expect(low).toBeGreaterThan(0.7)
    }
  })

  test('begin and end without a jump, and leave nothing behind', async () => {
    const [who, twin] = await twins()
    who.does(duck, 1)
    const hands = [who.at('_R_Hand')]
    for (let i = 0; i < 120; i++) {
      who.step(i < 60 ? wave + 10 : duck)
      hands.push(who.at('_R_Hand'))
    }
    expect(Math.max(...hands.map((p, i) => p.distanceTo(hands[i - 1] ?? p)))).toBeLessThan(0.12)
    who.does(stand, 1)
    twin.does(stand, 1)
    twin.does(stand, 2)
    expect(who.at('').y).toBeCloseTo(twin.at('').y, 1)
  })

  test('show the hand of somebody who waves above their head', async () => {
    for (const look of [woman, man]) {
      const [who] = await twins(look)
      let above = -9
      for (let i = 0; i < 90; i++) {
        who.step(wave + 10)
        above = Math.max(above, ...['_L_Hand', '_R_Hand'].map(hand => who.at(hand).y - who.at('_Head').y))
      }
      expect(above).toBeGreaterThan(0.1)
    }
  })
})

test('the hands of people who crouch turn a little, and are not wrung', async () => {
  for (const look of [woman, man])
    for (const [low, upright, speed] of [
      [duck, stand, 0],
      [sneak, walk, 1.5],
    ]) {
      const [who, twin] = await twins(look)
      who.does(low, 1, speed)
      twin.does(upright, 1, speed)
      for (const hand of ['_L_Hand', '_R_Hand'])
        expect(who.bone(hand).quaternion.angleTo(twin.bone(hand).quaternion)).toBeCloseTo(0.4, 1)
    }
})

test('people go down and up in a fifth of a second, and never jump, even when they change their mind', async () => {
  const [who] = await twins()
  who.does(stand, 0.5)
  const [upright, heights] = [who.at('_Head').y, [] as number[]]
  const go = (anim: number, frames: number) => {
    for (let i = 0; i < frames; i++) {
      who.step(anim)
      heights.push(who.at('_Head').y)
    }
    return heights.at(-1)
  }
  expect(go(duck, 6)).toBeCloseTo((upright + 0.9) / 2)
  expect(go(duck, 6)).toBeCloseTo(0.9)
  expect(go(stand, 6)).toBeCloseTo((upright + 0.9) / 2)
  expect(go(duck, 3)).toBeLessThan(1.1)
  expect(go(stand, 9)).toBeCloseTo(upright)
  const jumps = heights.map((h, i) => Math.abs(h - (heights[i - 1] ?? upright)))
  expect(Math.max(...jumps)).toBeLessThan(0.09)
})

test('whoever starts to walk while ducked comes up a little, goes down again to stand, and never jumps', async () => {
  const [who] = await twins()
  who.does(duck, 1)
  const hips = [who.at('').y]
  for (let i = 0; i < 40; i++) {
    who.step(i < 20 ? sneak : duck, i < 20 ? 1.5 : 0)
    hips.push(who.at('').y)
  }
  expect(hips[0]).toBeCloseTo(0.41)
  expect(hips[20]).toBeCloseTo(0.54)
  expect(hips[40]).toBeCloseTo(0.41)
  expect(Math.max(...hips.map((h, i) => Math.abs(h - (hips[i - 1] ?? h))))).toBeLessThan(0.02)
})

describe('nothing is left of it', () => {
  /** Ducks for so many seconds, while the twin stands or walks. */
  async function ducked(look: string, seconds: number, speed = 0, away = 5) {
    const [who, twin] = await twins(look, away)
    who.does(speed ? sneak : duck, seconds, speed)
    twin.does(speed ? walk : stand, seconds, speed)
    expect(who.at('').y).toBeLessThan(0.6)
    expect(difference(who, twin)).toBeGreaterThan(0.1)
    return [who, twin]
  }

  test.each([
    ['a woman', woman],
    ['a man', man],
  ])('when %s has stood up again, and after ducking often and briefly', async (_, look) => {
    for (const speed of [0, 1.5]) {
      const [low, upright] = speed ? [sneak, walk] : [duck, stand]
      const [who, twin] = await ducked(look, 1, speed)
      who.does(upright, 0.25, speed)
      twin.does(upright, 0.25, speed)
      expect(difference(who, twin)).toBeLessThan(1e-9)
      for (let i = 0; i < 20; i++) {
        who.does(low, 0.1, speed)
        who.does(upright, 0.05, speed)
      }
      who.does(upright, 0.25, speed)
      twin.does(upright, 3.25, speed)
      expect(difference(who, twin)).toBeLessThan(1e-9)
    }
  })

  test('at once, when they get into a car, and when they get out again', async () => {
    const [who, twin] = await ducked(woman, 1)
    const car = { group: new THREE.Group(), seat: () => [0, 0.4, 0] } as unknown as Car
    // The first frame takes no time, so that nothing hides what is left of the pose.
    for (let i = 0; i < 30; i++) {
      for (const { avatar } of [who, twin]) avatar.ride(i ? 1 / 60 : 0, car, 0, new THREE.Vector3(5, 1, 0))
      expect(difference(who, twin)).toBeLessThan(1e-9)
      expect(who.name()).toBeCloseTo(twin.name())
    }
    for (let i = 0; i < 30; i++) {
      for (const w of [who, twin]) w.step(stand)
      expect(difference(who, twin)).toBeLessThan(1e-9)
    }
  })

  test.each([
    ['run', run, 6],
    ['jump', jump, 0],
    ['wave', wave, 0],
  ])('when they %s', async (_, anim, speed) => {
    const [who, twin] = await ducked(man, 1)
    for (const w of [who, twin]) w.does(anim, 0.25, speed)
    expect(difference(who, twin)).toBeLessThan(1e-9)
  })

  test('when somebody far away stands up, whose moves are shown less often', async () => {
    for (const away of [30, 70]) {
      const [who, twin] = await ducked(man, 1, 1.5, away)
      expect(who.at('_Head').y).toBeCloseTo(0.9)
      for (const foot of ['_L_Foot', '_R_Foot']) expect(who.at(foot).distanceTo(twin.at(foot))).toBeLessThan(0.001)
      for (const w of [who, twin]) w.does(walk, 0.5, 1.5)
      expect(difference(who, twin)).toBeLessThan(1e-9)
    }
  })
})

test.each([
  ['standing', duck, stand, 0],
  ['walking', sneak, walk, 1.5],
])('ten seconds of it look like one (%s)', async (_, low, upright, speed) => {
  const [who, twin] = await twins()
  who.does(low, 10, speed)
  twin.does(upright, 9, speed)
  twin.does(low, 1, speed)
  expect(who.at('').y).toBeLessThan(0.6)
  expect(difference(who, twin)).toBeLessThan(1e-9)
})

test('at their fastest they take as many steps for the same way as upright, so that no foot slides', async () => {
  for (const look of [woman, man]) {
    const [who, twin] = await twins(look)
    /** How often the left foot overtakes the right one on thirty metres. */
    const steps = (w: Someone, anim: number, speed: number) => {
      let [count, before] = [0, 0]
      for (let i = 0; i < (30 / speed) * 60; i++) {
        w.step(anim, speed)
        const now = w.at('_L_Foot').z - w.at('_R_Foot').z
        if (before < 0 && now >= 0) count++
        before = now
      }
      return count
    }
    const upright = steps(twin, walk, 1.5)
    expect(upright).toBeGreaterThan(15)
    expect(Math.abs(steps(who, sneak, 2.5) - upright)).toBeLessThanOrEqual(1)
  }
})

describe('a leg', () => {
  const [thigh, calf] = [42, 40]
  const hip = new THREE.Vector3(10, 50, 0)
  /** Where its knee and its ankle get to. `out` is how far the knee points outwards, in radians. */
  function bent(ankle: THREE.Vector3, out = 0) {
    const turn = new THREE.Quaternion()
    const axis = new THREE.Vector3(-Math.cos(out), 0, Math.sin(out))
    const bend = bendLimb(hip, ankle, axis, thigh, calf, turn)
    const knee = new THREE.Vector3(thigh, 0, 0).applyQuaternion(turn).add(hip)
    turn.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -bend))
    return { bend, knee, ankle: new THREE.Vector3(calf, 0, 0).applyQuaternion(turn).add(knee) }
  }

  test.each([
    [10, 10, 0],
    [14, 12, 35],
    [4, 25, -45],
    [30, 10, 5],
  ])('reaches an ankle at %d, %d, %d, and its knee points ahead', (...place) => {
    const goal = new THREE.Vector3(...place)
    const { knee, ankle } = bent(goal)
    expect(ankle.distanceTo(goal)).toBeCloseTo(0)
    expect(knee.z).toBeGreaterThan(goal.z / 2 + 10)
  })

  test('has its knee where it points, also outwards', () => {
    const { knee, ankle } = bent(new THREE.Vector3(10, 10, 0), 0.5)
    expect(ankle.distanceTo(new THREE.Vector3(10, 10, 0))).toBeCloseTo(0)
    expect(Math.atan2(knee.x - hip.x, knee.z - hip.z)).toBeCloseTo(0.5)
  })

  test('stretches towards what is out of its reach, and folds up for what is too close', () => {
    const far = bent(new THREE.Vector3(10, -200, 0))
    expect(far.bend).toBeCloseTo(0, 1)
    expect(far.ankle.distanceTo(new THREE.Vector3(10, 50 - thigh - calf, 0))).toBeLessThan(0.1)
    const close = bent(new THREE.Vector3(10, 49, 0))
    expect(close.bend).toBeCloseTo(Math.PI, 1)
    expect(close.ankle.distanceTo(hip)).toBeLessThan(3)
  })
})
