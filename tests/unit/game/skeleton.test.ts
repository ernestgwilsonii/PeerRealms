// @vitest-environment happy-dom
/** The bones of the real characters: where each one is, and that a move gets back those that somebody has turned. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import * as THREE from 'three/webgpu'
import { beforeAll, describe, expect, test, vi } from 'vitest'
import { type Person, person } from '../../../web/src/game/avatars.ts'
import { gltf } from '../../../web/src/game/gltf.ts'
import { body, Kept, Place } from '../../../web/src/game/skeleton.ts'
import { root } from '../../helpers/core.ts'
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

/** Somebody in the middle of a move. */
async function somebody(look: string, move = 'Walk') {
  const { root, moves } = await person(look)
  const who = clone(root)
  const mixer = new THREE.AnimationMixer(who)
  mixer.clipAction(moves.get(move)!.clip).play()
  mixer.update(0.4)
  who.updateMatrixWorld()
  return { who, mixer, bone: (name: string) => who.getObjectByName(`Bip01${name}`)! }
}

/** How these bones are turned, as numbers. */
const turns = (bones: THREE.Object3D[]) => bones.map(bone => bone.quaternion.toArray())

describe('a place that goes from bone to bone', () => {
  /** This bone and all that it hangs from, the first one first. */
  const upTo = (bone: THREE.Object3D): THREE.Object3D[] =>
    bone.name === 'Bip01' ? [bone] : [...upTo(bone.parent!), bone]

  test.each([
    ['a woman', woman],
    ['a man', man],
  ])('arrives where %s has the last of them, and is turned like it', async (_, look) => {
    for (const move of ['Walk', 'Dance']) {
      const { bone } = await somebody(look, move)
      for (const end of ['_Head', '_R_Finger42', '_L_Finger02', '_R_Foot', '_L_Foot'].map(bone)) {
        const [first, ...others] = upTo(end)
        const place = new Place().on(first, body)
        for (const next of others) place.on(next)
        // It counts in centimetres. The clips are rounded, so that a turn may differ by half a degree.
        expect(place.at.divideScalar(100).distanceTo(end.getWorldPosition(new THREE.Vector3()))).toBeLessThan(0.002)
        expect(place.turn.normalize().angleTo(end.getWorldQuaternion(new THREE.Quaternion()))).toBeLessThan(0.01)
      }
    }
  })

  test('leaves the one that it starts from where it is, so that two arms can start from one neck', async () => {
    const { bone } = await somebody(woman)
    const neck = new Place()
    for (const next of upTo(bone('_Neck'))) neck.on(next)
    const before = new Place().copy(neck)
    const [left, right] = ['_L_Clavicle', '_R_Clavicle'].map(collar => new Place().on(bone(collar), neck))
    expect(left.at.x).toBeGreaterThan(right.at.x)
    expect(neck).toEqual(before)
    neck.on(bone('_Head'))
    expect(before.at.y).toBeLessThan(neck.at.y)
  })
})

describe('bones that somebody turns after a move', () => {
  const names = ['', '_Spine', '_Head', '_R_Hand', '_L_Finger42']

  test('come back exactly as the move had them, picture after picture', async () => {
    const { who, mixer } = await somebody(man)
    const kept = new Kept(who)
    const bones = names.map(name => kept.bone(name))
    expect(bones.map(bone => bone.name)).toEqual(names.map(name => `Bip01${name}`))
    for (let picture = 0; picture < 3; picture++) {
      mixer.update(0.1)
      const before = turns(bones)
      kept.keep()
      for (const bone of bones) bone.rotateX(1)
      expect(kept.undo()).toBe(true)
      expect(turns(bones)).toEqual(before)
    }
  })

  test('are left to the move when there is nothing to give back', async () => {
    const { who, mixer } = await somebody(man)
    const kept = new Kept(who)
    const bones = names.map(name => kept.bone(name))
    const untouched = () => {
      const before = turns(bones)
      expect(kept.undo()).toBe(false)
      expect(turns(bones)).toEqual(before)
    }
    untouched()
    kept.keep()
    expect(kept.undo()).toBe(true)
    mixer.update(0.1)
    untouched()
  })

  test('have to be there, all of them', async () => {
    const { who, bone } = await somebody(woman)
    const kept = new Kept(who)
    for (const name of names) kept.bone(name)
    expect(kept.whole).toBe(true)
    bone('_L_Finger42').removeFromParent()
    const other = new Kept(who)
    for (const name of names) other.bone(name)
    expect(other.whole).toBe(false)
  })
})
