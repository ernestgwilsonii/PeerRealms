// @vitest-environment happy-dom
/** Taking something out, aiming, firing, loading and putting it away, with real characters at 60 pictures a second. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import * as THREE from 'three/webgpu'
import { beforeAll, describe, expect, test, vi } from 'vitest'
import { Arms, type Doing } from '../../../../web/src/game/arms/arms.ts'
import { arrow, model } from '../../../../web/src/game/arms/models.ts'
import { type Person, person } from '../../../../web/src/game/avatars.ts'
import { gltf } from '../../../../web/src/game/gltf.ts'
import { core, root } from '../../../helpers/core.ts'
import { standIns } from '../setup.ts'

const people: Person[] = JSON.parse(readFileSync(join(root, 'web/public/people/people.json'), 'utf8'))
/** All women have the same bones and moves, and so have all men. */
let [woman, man]: Awaited<ReturnType<typeof person>>[] = []

beforeAll(async () => {
  await standIns()
  // Pictures need a browser, and change nothing about the bodies. This takes the place of what loads them.
  gltf.register(() => ({ name: 'EXT_texture_webp', loadTexture: async () => new THREE.Texture() }) as never)
  vi.mocked(gltf.loadAsync).mockImplementation(url => {
    const { buffer, byteOffset, byteLength } = readFileSync(join(root, 'web/public', url))
    return gltf.parseAsync(buffer.slice(byteOffset, byteOffset + byteLength) as ArrayBuffer, '')
  })
  ;[woman, man] = await Promise.all(['women', 'men'].map(moves => person(people.find(p => p.moves === moves)!.id)))
})

const FEET = core.stand_height()
const PICTURE = 1 / 60
/** The joints of the fingers, without the thumb. */
const FINGERS = [1, 2, 3, 4].flatMap(f => ['', 1, 2].map(joint => `Finger${f}${joint}`))
const at = (...spot: THREE.Vector3Tuple) => new THREE.Vector3(...spot)

/** Somebody who stands on the ground, which is at 0, and looks along +z. */
class Someone {
  readonly group = new THREE.Group()
  readonly arms: Arms
  private mixer: THREE.AnimationMixer

  constructor({ root, moves } = woman) {
    const body = clone(root)
    body.position.y = -FEET
    this.group.add(body)
    this.group.position.y = FEET
    this.mixer = new THREE.AnimationMixer(body)
    this.mixer.clipAction(moves.get('Idle')!.clip).play()
    this.arms = new Arms(body, this.group, FEET)
  }

  /** One picture after the other for so many seconds. After each of them it calls `look`. */
  does(doing?: Doing, seconds = PICTURE, look?: () => void) {
    for (let i = 0; i < Math.round(seconds / PICTURE); i++) {
      this.arms.update(PICTURE, doing)
      this.arms.undo()
      this.mixer.update(PICTURE)
      this.arms.pose(0)
      this.group.updateMatrixWorld()
      look?.()
    }
    return this
  }

  bone = (name: string) => this.group.getObjectByName(`Bip01_${name}`)!.getWorldPosition(at(0, 0, 0))

  /** What is drawn of the thing in their hands. */
  get parts() {
    const all: THREE.Mesh[] = []
    this.group.traverseVisible(o => {
      if (o instanceof THREE.Sprite || (o instanceof THREE.Mesh && !(o instanceof THREE.SkinnedMesh)))
        all.push(o as THREE.Mesh)
    })
    return all
  }

  part = (shape?: THREE.BufferGeometry) => this.parts.find(({ geometry }) => geometry === shape)

  /** Where its handle is. */
  get handle() {
    return this.parts[0].getWorldPosition(at(0, 0, 0))
  }

  get muzzle() {
    return this.arms.muzzle(at(0, 0, 0))
  }

  /** How many degrees it points beside what they look at, which is `pitch` above the horizon. */
  off(pitch: number) {
    const way = at(0, 0, 1).applyQuaternion(this.parts[0].getWorldQuaternion(new THREE.Quaternion()))
    return THREE.MathUtils.radToDeg(way.angleTo(at(0, Math.sin(pitch), Math.cos(pitch))))
  }

  /** How far the nearest joint of a finger is from there. */
  fingers = (side: 'L' | 'R', there: THREE.Vector3) =>
    Math.min(...FINGERS.map(finger => this.bone(`${side}_${finger}`).distanceTo(there)))

  /** How every bone is turned. */
  get bones() {
    const all: number[] = []
    this.group.traverse(o => {
      if (o instanceof THREE.Bone) all.push(...o.quaternion)
    })
    return all
  }
}

/** The largest difference between how two people hold their bones. */
function difference(one: Someone, other: Someone) {
  const [a, b] = [one.bones, other.bones]
  expect(a.length).toBeGreaterThan(200)
  return Math.max(...a.map((v, i) => Math.abs(v - b[i])))
}

// The hand that has it, and how far its fingers are from the middle of it at most, in metres.
describe.each([
  ['pistol', 'R', 0.04],
  ['rifle', 'R', 0.04],
  ['bow', 'L', 0.04],
  ['lamp', 'R', 0.04],
  ['barrel', 'R', 0.17],
] as const)('a %s', (what, side, thick) => {
  test('is in their hands in a fifth of a second, and away as fast', () => {
    for (const body of [woman, man]) {
      const [who, nobody, always] = [0, 1, 2].map(() => new Someone(body))
      const all = (seconds: number, doing?: Doing) => {
        who.does(doing, seconds)
        nobody.does({ what: 'nothing', pitch: 0 }, seconds)
        always.does({ what, pitch: 0 }, seconds)
      }
      /** How much of the way to where it is held the hand has made. */
      const made = () => {
        const [is, down, held] = [who, nobody, always].map(one => one.bone(`${side}_Hand`))
        return is.distanceTo(down) / held.distanceTo(down)
      }
      all(1)
      expect([who.arms.what, who.parts.length, difference(who, nobody)]).toEqual([undefined, 0, 0])
      all(0.1, { what, pitch: 0 })
      expect(made()).toBeGreaterThan(0.3)
      expect(made()).toBeLessThan(0.7)
      all(0.1, { what, pitch: 0 })
      expect(difference(who, always)).toBeCloseTo(0)
      all(0.1)
      expect(made()).toBeGreaterThan(0.3)
      expect(made()).toBeLessThan(0.7)
      expect([who.arms.what, who.parts.length]).toEqual([what, 1])
      all(0.1)
      expect([who.arms.what, who.parts.length, difference(who, nobody)]).toEqual([undefined, 0, 0])
    }
  })

  test('is in the hand on all the way, and never jumps, also if they change their mind', () => {
    const who = new Someone().does(undefined, 0.5)
    const hands = () => [who.bone('R_Hand'), who.bone('L_Hand')]
    let before = hands()
    let [loose, jump] = [0, 0]
    const look = () => {
      jump = Math.max(jump, ...hands().map((hand, i) => hand.distanceTo(before[i])))
      before = hands()
      if (who.parts.length) loose = Math.max(loose, who.fingers(side, who.handle))
    }
    const [ready, aimed] = [false, true].map(up => ({ what, up, pitch: 0.8 }))
    who.does(ready, 0.1, look).does(undefined, 0.05, look).does(ready, 0.3, look).does(aimed, 0.3, look)
    expect(who.parts).toHaveLength(1)
    who.does(undefined, 0.3, look)
    expect(who.parts).toHaveLength(0)
    expect(loose).toBeLessThan(thick)
    // Their hands make up to 60 cm on the way.
    expect(jump).toBeLessThan(0.25)
  })

  test('is there at once after a long break', () => {
    const [who, always] = [new Someone(), new Someone().does({ what, pitch: 0 }, 0.5)]
    who.does(undefined, 0.5).arms.update(10, { what, pitch: 0 })
    who.does({ what, pitch: 0 })
    expect(difference(who, always.does({ what, pitch: 0 }))).toBeCloseTo(0)
  })
})

test('one thing is put away before the next one comes', () => {
  const [pistol, bow] = (['pistol', 'bow'] as const).map(what => new Someone().does({ what, pitch: 0 }, 0.9))
  const shapes = new Map([pistol, bow].map(({ arms, parts }) => [parts[0].geometry, arms.what]))
  const [who, nobody] = [new Someone().does({ what: 'pistol', pitch: 0 }, 0.5), new Someone().does(undefined, 0.5)]
  const seen: string[] = []
  let least = 1
  who.does({ what: 'bow', pitch: 0 }, 0.4, () => {
    for (const { geometry } of who.parts) seen.push(`${shapes.get(geometry)} as ${who.arms.what}`)
    least = Math.min(least, difference(who, nobody.does()))
  })
  expect(seen.filter((what, i) => what !== seen[i - 1])).toEqual(['pistol as pistol', 'bow as bow'])
  // Their hands are at their sides once, between the two.
  expect(least).toBe(0)
  expect(difference(who, bow)).toBeCloseTo(0)
})

describe('aiming', () => {
  test.each(['pistol', 'rifle', 'bow'] as const)('takes a %s to their face in an eighth of a second', what => {
    for (const body of [woman, man])
      for (const pitch of [0, 0.5, -0.5]) {
        const who = new Someone(body).does({ what, pitch }, 0.5)
        const ready = who.off(pitch)
        expect(ready).toBeGreaterThan(5)
        for (const up of [true, false]) {
          who.does({ what, pitch, up }, 0.05)
          expect(who.off(pitch) / ready).toBeGreaterThan(0.3)
          expect(who.off(pitch) / ready).toBeLessThan(0.7)
          who.does({ what, pitch, up }, 0.09)
          expect(who.off(pitch)).toBeCloseTo(up ? 0 : ready, 0)
          if (!up) continue
          const eyes = who.arms.eyes(at(0, 0, 0)).add(who.group.position)
          const sight = new THREE.Ray(eyes, at(0, Math.sin(pitch), Math.cos(pitch)))
          expect(sight.distanceToPoint(who.muzzle)).toBeLessThan(0.16)
        }
      }
  })

  test('is not needed to see it through their own eyes', () => {
    for (const body of [woman, man])
      for (const what of ['pistol', 'rifle', 'bow', 'lamp'] as const) {
        const who = new Someone(body).does({ what, own: true, pitch: 0 }, 0.5)
        // A wide screen, and a phone held upright.
        for (const shape of [16 / 9, 9 / 16]) {
          const camera = new THREE.PerspectiveCamera(68, shape, 0.1, 100)
          camera.position.copy(who.arms.eyes(at(0, 0, 0)).add(who.group.position))
          camera.rotation.y = Math.PI
          camera.updateMatrixWorld()
          const [x, y] = (what === 'lamp' ? who.handle : who.muzzle).project(camera)
          expect(Math.abs(x)).toBeLessThan(0.9)
          expect(Math.abs(y)).toBeLessThan(0.9)
        }
      }
  })
})

test.each(['pistol', 'rifle'] as const)('a shot throws a %s up and back for an eighth of a second', what => {
  const aimed = { what, up: true, pitch: 0 }
  const [who, other] = [0, 1].map(() => new Someone().does(aimed, 0.5))
  const both = (seconds: number) => {
    other.does(aimed, seconds)
    return who.does(aimed, seconds).muzzle.sub(other.muzzle)
  }
  who.arms.jump()
  const [first, then, last] = [PICTURE, 0.05, 0.08].map(both)
  expect(first.y).toBeGreaterThan(0.01)
  expect(first.z).toBeLessThan(-0.01)
  expect(then.length()).toBeLessThan(first.length() * 0.8)
  expect(then.length()).toBeGreaterThan(first.length() * 0.2)
  expect([last.length(), who.arms.kick]).toEqual([0, 0])
})

test('with empty hands nobody feels a shot', () => {
  const who = new Someone().does()
  who.arms.jump()
  expect([who.arms.kick, who.arms.what]).toEqual([0, undefined])
})

test('the string of the bow goes with their fingers, and is back at once when they let go', () => {
  const who = new Someone().does({ what: 'bow', pitch: 0 }, 0.5)
  const nock = () => who.part(arrow())!.getWorldPosition(at(0, 0, 0))
  const back: number[] = []
  for (const draw of [0.1, 0.4, 0.7, 1]) {
    who.does({ what: 'bow', draw, pitch: 0 })
    expect(who.fingers('R', nock())).toBeLessThan(0.02)
    back.push(nock().distanceTo(who.handle))
  }
  expect(back[3] - back[0]).toBeGreaterThan(0.35)
  who.does({ what: 'bow', draw: 1, pitch: 0 }, 0.2)
  expect(who.off(0)).toBeCloseTo(0, 0)
  who.does({ what: 'bow', pitch: 0 })
  expect(nock().distanceTo(who.handle)).toBeGreaterThan(back[1])
  expect(who.does({ what: 'bow', pitch: 0 }, 0.05).parts).toHaveLength(1)
})

test('a bow has an arrow on it only if there is one left', () => {
  const [long, short] = [false, true].map(bare => {
    const box = new THREE.Box3()
    for (const part of new Someone().does({ what: 'bow', bare, up: true, pitch: 0 }, 0.5).parts)
      box.expandByObject(part, true)
    return box.max.z - box.min.z
  })
  expect(long).toBeGreaterThan(0.7)
  expect(short).toBeLessThan(0.4)
})

test.each(['pistol', 'rifle'] as const)('the other hand loads a %s', what => {
  const who = new Someone().does({ what, pitch: 0 }, 0.5)
  const { magazine } = model(what)
  who.does({ what, pitch: 0, load: 0.4 })
  const it = who.part(magazine)!.getWorldPosition(at(0, 0, 0))
  expect(it.distanceTo(who.handle)).toBeGreaterThan(0.2)
  expect(it.distanceTo(who.bone('L_Hand'))).toBeLessThan(0.15)
  expect(who.does({ what, pitch: 0 }).parts).toHaveLength(1)
})

test('a lamp is lit and put out in their hand', () => {
  const [who, other] = [0, 1].map(() => new Someone().does({ what: 'lamp', pitch: 0 }, 0.5))
  for (const what of ['light', 'lamp', 'light'] as const) {
    who.does({ what, pitch: 0 })
    const glows = who.parts.some(part => part instanceof THREE.Sprite)
    expect([who.arms.what, glows, difference(who, other.does({ what: 'lamp', pitch: 0 }))]).toEqual([
      'lamp',
      what === 'light',
      0,
    ])
  }
})

test('their eyes and what they aim are where they stand', () => {
  const who = new Someone().does({ what: 'pistol', up: true, pitch: 0 }, 0.5)
  who.group.position.set(100, 50 + FEET, -20)
  who.group.rotation.y = Math.PI / 2
  who.group.updateMatrixWorld()
  expect(who.arms.head.name).toBe('Bip01_Head')
  const eyes = who.arms.eyes(at(0, 0, 0)).applyMatrix4(who.group.matrixWorld)
  expect(eyes.y).toBeCloseTo(51.6, 1)
  expect(eyes.distanceTo(who.bone('Head'))).toBeLessThan(0.15)
  // Half a metre before them, which is along x, a little below their eyes and to the right.
  const { x, y, z } = who.muzzle.sub(eyes)
  expect([x, y, z]).toEqual([0.5, -0.1, 0.1].map(v => expect.closeTo(v, 1)))
})

test('it has a shadow only if they have one, and goes with them', () => {
  const who = new Someone().does({ what: 'rifle', pitch: 0 }, 0.5)
  for (const on of [true, false]) {
    who.arms.shadow = on
    expect(who.parts.map(part => part.castShadow)).toEqual([on])
  }
  who.arms.dispose()
  expect(who.parts).toHaveLength(0)
})

test.each([
  ['pistol', 'L_Hand'],
  ['rifle', 'L_Hand'],
  ['bow', 'R_Hand'],
] as const)('the hand that loads a %s does not jump when they put it away', (what, side) => {
  const who = new Someone().does({ what, pitch: 0 }, 0.5)
  for (let load = 0.01; load < 0.4; load += 0.01) who.does({ what, load, bare: true, pitch: 0 })
  let [before, jump] = [who.bone(side), 0]
  who.does(undefined, 0.3, () => {
    const hand = who.bone(side)
    jump = Math.max(jump, hand.distanceTo(before))
    before = hand
  })
  expect(jump).toBeLessThan(0.25)
})

test('an empty bow has no arrow while it is put away', () => {
  const full = new Someone().does({ what: 'bow', pitch: 0 }).parts[0].geometry
  const who = new Someone().does({ what: 'bow', bare: true, pitch: 0 }, 0.5)
  const seen: boolean[] = []
  who.does({ what: 'pistol', pitch: 0 }, 0.18, () => seen.push(!!who.part(full)))
  expect(seen).not.toContain(true)
})

test.each([
  ['waved', undefined],
  ['held something else', { what: 'rifle', pitch: 0 }],
] as const)('what they fire is in their hands in the same picture, also if they %s until then', (_, before) => {
  const pistol: Doing = { what: 'pistol', up: true, pitch: 0 }
  const usual = new Someone().does(pistol, 0.5)
  const who = new Someone().does(before, 0.5)
  who.arms.jump()
  who.does(pistol)
  expect(who.arms.what).toBe('pistol')
  expect(who.arms.kick).toBeGreaterThan(0.8)
  // Not out of their hip.
  expect(who.muzzle.distanceTo(usual.muzzle)).toBeLessThan(0.6)
  expect(who.muzzle.z).toBeGreaterThan(0.3)
  // One shot is one, and after it all is as it always is.
  who.does(pistol, 0.5)
  expect(who.arms.kick).toBe(0)
  expect(who.muzzle.distanceTo(usual.muzzle)).toBeLessThan(0.05)
  who.does(undefined, 0.5)
  expect([who.arms.what, who.parts]).toEqual([undefined, []])
})
