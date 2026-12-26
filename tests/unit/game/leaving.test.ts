// @vitest-environment happy-dom
/**
 * Leaving a realm gives back all the memory that it took, above all on the graphics card. A file of its own: trees and
 * cars load their shapes only once, and here these have to arrive.
 */
import * as THREE from 'three/webgpu'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { Builder } from '../../../web/src/game/build.ts'
import { core } from '../../helpers/core.ts'
import { cameraAt, gameFiles, modelFile, online, openRealm, standIns, used, type Visit } from './setup.ts'

beforeEach(async () => {
  await standIns()
  online({ ...gameFiles(), 'models/bench.glb': modelFile(['bench']) })
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

type Held = THREE.BufferGeometry | THREE.Texture | THREE.RenderTarget
/** All that the graphics card holds for this scene: shapes, and the pictures that its materials and its haze use. */
function heldFor(scene: THREE.Scene) {
  const held = new Set<Held>()
  const picture = (t: THREE.Texture) => held.add(t.renderTarget ?? t)
  const search = (part: any) => {
    if (part?.isTexture) picture(part)
    else if (part?.isNode) part.traverse((n: any) => n.isTextureNode && picture(n.value))
  }
  search(scene.environment)
  search(scene.fogNode)
  scene.traverse(o => {
    const { geometry, material, skeleton } = o as THREE.SkinnedMesh
    if (geometry) held.add(geometry)
    if (material) Object.values(material).forEach(search)
    // How somebody stands is a picture too, which three.js makes when it first draws them.
    if (skeleton) search(skeleton.boneTexture ?? skeleton.computeBoneTexture().boneTexture)
  })
  return held
}

test('all that was painted for a realm goes with it, and only what every realm shares is kept', async () => {
  const visit = async () => {
    const realm = openRealm({
      sky: { time: 12, weather: 'rain' },
      objects: [
        { id: 'gate', kind: 'peergate', to: 'realm:x', text: 'Garden', pos: [0, 0, -20] },
        { id: 'sign', kind: 'sign', text: 'Mind the roses', pos: [8, 0, -20] },
        { id: 'gone', kind: 'sign', text: 'Not for long', pos: [16, 0, -20] },
      ],
    })
    const ann = (await realm.join('Ann', 'high')).enter()
    const ben = (await realm.join('Ben')).enter()
    await realm.pass(0.5)
    ann.session.objects.gates.get('gate')!.set('open')
    ann.session.objects.remove('gone')
    ben.session.dispose()
    await realm.pass(0.5)
    ann.session.dispose()
  }
  await visit()

  const painting = vi.mocked(HTMLCanvasElement.prototype.getContext)
  painting.mockClear()
  const freeing = vi.spyOn(THREE.Texture.prototype, 'dispose')
  const freeingTargets = vi.spyOn(THREE.RenderTarget.prototype, 'dispose')
  await visit()

  // What stands on the signs and over the gate, both names, and where the grass grows.
  const painted = [...new Set(painting.mock.contexts)]
  const freed = new Set((freeing.mock.contexts as THREE.Texture[]).map(texture => texture.image))
  expect(used('fillText')).toEqual(expect.arrayContaining(['Garden', 'Mind the roses', 'Not for long', 'Ann', 'Ben']))
  expect(painted.length).toBeGreaterThan(7)
  expect(painted.filter(picture => !freed.has(picture))).toEqual([])
  // Each of the two has clouds in the sky, and once more in the haze that takes its colour.
  const targets = new Set(freeingTargets.mock.contexts as THREE.RenderTarget[])
  expect([...targets].filter(target => target.width === 512)).toHaveLength(4)
})

test.each([
  ['by day', { sky: { time: 12, weather: 'rain' }, terrain: { biome: 'meadow', height: 3, water: -1 } }],
  ['at night in a city', { sky: { time: 23 }, terrain: { biome: 'neon' }, city: { blocks: 1, people: 9 } }],
])('every shape and every picture on the graphics card goes, and the simulation too (%s)', async (_, land) => {
  const free = vi.spyOn(core.Client.prototype, 'free')
  const visit = async () => {
    const kinds = ['box', 'tree', 'car', 'building', 'sign', 'peergate']
    const objects = kinds.map((kind, i) => ({ kind, text: 'Hello', pos: [i * 9 - 20, 0, -20] }))
    const realm = openRealm({ ...land, objects })
    const { session } = (await realm.join('Ann', 'high')).enter()
    /** What the graphics card was given, and what it has lost again. */
    const [given, back] = [new Set<Held>(), new Set<Held>()]
    const look = async () => {
      await realm.pass(0.2)
      for (const held of heldFor(session.scene)) {
        if (given.has(held)) continue
        given.add(held)
        held.addEventListener('dispose', () => back.add(held))
      }
    }
    await look()
    // So many cars that they need more room.
    for (let i = 0; i < 9; i++) session.objects.add({ id: `car${i}`, kind: 'car', pos: [i * 5, 0, 20] } as never)
    await look()
    session.dispose()
    return { given, back }
  }
  const [first, second] = [await visit(), await visit()]
  // What the second visit has in common with the first is there for every realm.
  const own = [...second.given].filter(held => !first.given.has(held))
  expect(own.length).toBeGreaterThan(20)
  expect(own.filter(held => !second.back.has(held)).map(held => held.constructor.name)).toEqual([])
  expect(free).toHaveBeenCalledTimes(2)
})

test('three.js hears of all that is gone, or it would keep the whole realm', async () => {
  /** What was drawn and is not reported as gone yet. */
  const kept = new Set<THREE.Object3D>()
  const look = (v: Visit) =>
    v.session.scene.traverse(o => {
      if (kept.has(o) || !(o instanceof THREE.Mesh || o instanceof THREE.Sprite)) return
      kept.add(o)
      o.addEventListener('dispose', () => kept.delete(o))
    })
  const thing = (kind: string, x: number, more = {}) => ({ id: kind, kind, pos: [x, 0, -20], ...more })
  const realm = openRealm({
    sky: { time: 12, weather: 'rain' },
    terrain: { height: 0, water: -1 },
    rules: { build: 'everyone' },
    city: { blocks: 1 },
    objects: [
      thing('peergate', 0, { to: 'realm:x' }),
      thing('sign', 8, { text: 'Mind the roses' }),
      thing('model', 16, { url: 'models/bench.glb' }),
      thing('building', 40),
      thing('tree', 24),
      thing('car', 32),
      thing('box', -8),
    ],
  })
  const ann = (await realm.join('Ann', 'high')).enter()
  const ben = (await realm.join('Ben')).enter()
  const builder = new Builder()
  builder.on = true
  for (const step of [
    () => builder.update(ann.session, cameraAt(0, 2, 0)),
    // So many that they need more room.
    () => {
      for (let i = 0; i < 9; i++)
        for (const kind of ['box', 'tree', 'car', 'building'])
          ann.session.objects.add(thing(kind, i, { id: kind + i }) as never)
    },
    () => ben.session.dispose(),
    () => {
      builder.on = false
      builder.update(ann.session, cameraAt(0, 2, 0))
    },
    () => {
      for (const id of [...ann.session.objects.things.keys()]) ann.session.objects.remove(id)
    },
  ]) {
    step()
    await realm.pass(0.5)
    look(ann)
  }
  const seen = kept.size
  ann.session.dispose()
  expect(seen).toBeGreaterThan(30) // cars and trees too, which come as files
  expect([...kept].map(o => `${o.type} ${o.name}`)).toEqual([])
})
