// @vitest-environment happy-dom
import * as THREE from 'three/webgpu'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { roomFor } from '../../../web/src/game/batch.ts'
import { gltf } from '../../../web/src/game/gltf.ts'
import { Objects } from '../../../web/src/game/objects.ts'
import { levels, type Quality } from '../../../web/src/game/quality.ts'
import type { Thing } from '../../../web/src/game/types.ts'
import { core, kinds } from '../../helpers/core.ts'
import { fence } from '../../helpers/fence.ts'
import { arrive, cameraAt, drawn, gameFiles, modelFile, onCard, online, shaded, standIns, used } from './setup.ts'

beforeEach(async () => {
  await standIns()
  online({
    ...gameFiles(),
    'models/cube.glb': modelFile(['cube']),
    // Two metres wide, four high, and not in the middle of its own file.
    'models/post.glb': modelFile(['post'], new THREE.BoxGeometry(2, 4, 2).translate(5, 7, 9)),
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function open({ biome = 'meadow', night = 0, quality = levels.low as Quality } = {}) {
  const scene = new THREE.Scene()
  const objects = new Objects(scene, biome, night, quality)
  const client = new core.Client('{}')
  return {
    objects,
    /** Adds something the way it reaches us: cleaned by the core. */
    async add(thing: Partial<Thing>) {
      const clean: Thing = JSON.parse(client.add(JSON.stringify({ pos: [0, 0, 0], ...thing })))
      objects.add(clean)
      await arrive()
      return clean
    },
    /** Draws a frame with you standing here, and says where everything is. */
    frame(x = 0, z = 0, time = 1) {
      const me = new THREE.Vector3(x, 1, z)
      objects.update(time, me, 1 / 60, cameraAt(x, 3, z + 6))
      return drawn(scene).map(p => p.toArray().map(v => Math.round(v * 10) / 10))
    },
    /** What the build tool finds when you point from here to there. */
    pick(from: [number, number, number], to: [number, number, number], max = 40) {
      const start = new THREE.Vector3(...from)
      return objects.pick(start, new THREE.Vector3(...to).sub(start).normalize(), max)
    },
    /** How far you get from here to there before the rules say that something is in your way. */
    bump(from: [number, number, number], to: [number, number, number], max = 40) {
      const [x, y, z] = to.map((v, i) => v - from[i])
      return client.ray(...from, x, y, z, max)[0]
    },
  }
}

describe('things in a realm', () => {
  test.each(kinds)('a %s can be put up, replaced and taken away without a trace', async kind => {
    const realm = open()
    const thing = { id: 'a', kind, text: 'Hello', url: 'models/cube.glb' }
    expect(realm.frame()).toEqual([])
    await realm.add({ ...thing, pos: [4, 0, -9] })
    const here = realm.frame()
    expect(here.length).toBeGreaterThan(0)
    for (const [x, , z] of here) expect(Math.hypot(x - 4, z + 9)).toBeLessThan(2)
    await realm.add({ ...thing, pos: [-6, 0, -9] })
    const there = realm.frame()
    expect(there).toHaveLength(here.length)
    for (const [x, , z] of there) expect(Math.hypot(x + 6, z + 9)).toBeLessThan(2)
    realm.objects.remove('a')
    expect(realm.frame()).toEqual([])
    expect(realm.pick([-6, 1, 0], [-6, 1, -9])).toBeUndefined()
    realm.objects.remove('a')
    realm.objects.remove('never there')
  })

  test('that look alike are drawn with a single call, also when more of them come', async () => {
    const realm = open()
    for (const [boxes, cars] of [
      [1, 1],
      [500, 20],
    ]) {
      for (let i = 0; i < boxes; i++) await realm.add({ id: `b${i}`, kind: 'box', pos: [i, 0, 0], color: '#123456' })
      for (let i = 0; i < cars; i++) await realm.add({ id: `c${i}`, kind: 'car', pos: [i, 0, -9], text: 'suv' })
      expect(realm.frame()).toHaveLength(boxes + cars * (1 + 4))
      const calls = realm.objects.group.children.filter(o => (o as THREE.Mesh).isMesh && o.visible)
      expect(calls).toHaveLength(3) // blocks, bodies, wheels
    }
  })

  // Orbs turn, so they are drawn anew all the time. A box is not, unless somebody says so.
  test.each(['orb', 'box'])('can be hidden and shown again (%s)', async kind => {
    const realm = open()
    await realm.add({ id: 'a', kind, pos: [1, 1, 0] })
    await realm.add({ id: 'b', kind, pos: [3, 1, 0] })
    const both = realm.frame()
    realm.objects.hide('a', true)
    realm.objects.hide('no such thing', true)
    expect(realm.frame()).toEqual([both[1]])
    realm.objects.hide('a', false)
    expect(realm.frame()).toEqual(both)
  })

  test('stand still, but an orb floats up and down for everybody to notice', async () => {
    const realm = open()
    await realm.add({ id: 'a', kind: 'orb', pos: [0, 2, 0] })
    await realm.add({ id: 'b', kind: 'box', pos: [3, 2, 0] })
    /** The lowest and the highest place of the thing at this x, within 20 seconds. */
    const range = (x: number) => {
      const seen = Array.from({ length: 20 }, (_, time) => realm.frame(0, 0, time).find(([at]) => at === x)![1])
      return [Math.min(...seen), Math.max(...seen)]
    }
    const [low, high] = range(0)
    expect(low).toBeLessThan(2)
    expect(high).toBeGreaterThan(2)
    expect(high - low).toBeLessThan(0.5)
    expect(range(3)).toEqual([2, 2])
  })

  test('go where the host says, by their number in the network', async () => {
    const realm = open()
    await realm.add({ id: 'a', kind: 'crate', net: 3, size: [6, 2, 2] })
    await realm.add({ id: 'b', kind: 'car', net: 4, text: 'van' })
    const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2).toArray()
    realm.frame() // once where they were built
    realm.objects.move(3, 5, 6, -7, ...turn)
    realm.objects.move(4, -5, 0, -9, ...turn)
    realm.objects.move(99, 1, 1, 1, ...turn)
    const at = realm.frame()
    for (const place of [
      [5, 6, -7],
      [-5, 0, -9],
    ])
      expect(at).toContainEqual(place)
    expect(realm.objects.cars.get('b')?.heading()).toBeCloseTo(Math.PI / 2)
    // The long side of the crate points north and south now.
    expect(realm.pick([5, 20, -9], [5, 6, -9])).toEqual({ id: 'a', distance: 13 })
    // The number is free again once the crate is gone.
    realm.objects.remove('a')
    await realm.add({ id: 'c', kind: 'ball', net: 3 })
    realm.objects.move(3, 1, 2, -3, ...turn)
    expect(realm.frame()).toContainEqual([1, 2, -3])
    expect(realm.objects.things.has('a')).toBe(false)
  })

  test('have the colour that was chosen for them, whenever they come', async () => {
    const realm = open()
    const colors = () => {
      realm.frame()
      const blocks = realm.objects.group.children.find(o => 'isInstancedMesh' in o) as THREE.InstancedMesh
      const all = onCard(blocks.instanceColor!)
      return Array.from({ length: blocks.count }, (_, i) => new THREE.Color().fromArray(all, i * 3).getHexString())
    }
    await realm.add({ id: 'a', kind: 'box', color: '#ff8800' })
    expect(colors()).toEqual(['ff8800'])
    await realm.add({ id: 'b', kind: 'box', color: '#2244ff' })
    expect(colors()).toEqual(['ff8800', '2244ff'])
    realm.objects.remove('a')
    expect(colors()).toEqual(['2244ff'])
  })

  test.each([
    ['white', { color: '#ffffff' }, '#20242e'],
    ['light grey', { color: '#a0a0a0' }, '#20242e'],
    ['red', { color: '#ff5a3c' }, '#fff'],
    ['black', { color: '#111111' }, '#fff'],
    ['dark, because nobody chose a colour', {}, '#fff'],
    ['white, because it has a photo and no colour', { material: 'brick' }, '#20242e'],
  ])('have words that can be read when they are signs. This one is %s', async (_, board, ink) => {
    await open().add({ id: 'a', kind: 'sign', text: 'Hello', ...board })
    expect(used('fillText')).toEqual(['Hello'])
    expect(used('fillStyle')).toEqual([ink])
  })

  test('are made of plaster when nobody knows their material', async () => {
    const realm = open()
    await realm.add({ id: 'a', kind: 'box' })
    for (const material of ['cheese', 'constructor', '__proto__'])
      await realm.add({ id: material, kind: 'box', material })
    realm.frame()
    expect(realm.objects.group.children.filter(o => (o as THREE.Mesh).isMesh)).toHaveLength(1)
  })
})

test('there is room for more things in few sizes, because each size is another shader', () => {
  const sizes = new Set<number>()
  for (let copies = 1; copies <= 1000; copies++) {
    expect(roomFor(copies)).toBeGreaterThan(copies)
    expect(roomFor(copies)).toBeLessThan(copies * 2.7 + 64)
    sizes.add(roomFor(copies))
  }
  expect(sizes.size).toBeLessThan(7)
  // Whoever builds a house of blocks gets no other shader for it.
  expect(roomFor(40)).toBe(roomFor(1))
})

describe('trees', () => {
  const heights = (realm: ReturnType<typeof open>) => {
    const found = new Set<number>()
    realm.objects.group.traverse(o => {
      const mesh = o as THREE.InstancedMesh
      if (!mesh.isInstancedMesh || !mesh.visible) return
      const m = new THREE.Matrix4()
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, m)
        found.add(Math.round(new THREE.Vector3().setFromMatrixScale(m).y * 10) / 10)
      }
    })
    return [...found]
  }

  test.each(['meadow', 'snow', 'desert', 'neon', 'island'])('are as tall as asked (%s)', async biome => {
    const realm = open({ biome })
    await realm.add({ id: 'a', kind: 'tree', size: [4, 9, 4] })
    realm.frame()
    expect(heights(realm)).toEqual([9])
  })

  test('turn into a picture when far away', async () => {
    const realm = open()
    for (let i = 0; i < 5; i++) await realm.add({ id: `t${i}`, kind: 'tree', pos: [i * 5, 0, 0] })
    expect(realm.frame()).toHaveLength(10) // a trunk and a crown each
    expect(realm.frame(500, 0)).toHaveLength(5)
  })

  test('stay where they were planted while you walk past them', async () => {
    const realm = open()
    const row = [0, 50, 100, 150, 200]
    for (const x of row) await realm.add({ id: `${x}`, kind: 'tree', pos: [x, 0, -9] })
    for (const here of [0, 100, 200, 0]) {
      const seen = realm.frame(here).map(([x]) => x)
      // The one beside you is a trunk and a crown, all others are pictures.
      expect(seen.sort((a, b) => a - b)).toEqual([...row, here].sort((a, b) => a - b))
    }
  })
})

describe('models from a file', () => {
  /** The space taken by the first copy of the first model. */
  const space = (realm: ReturnType<typeof open>) => {
    const mesh = realm.objects.group.children.find(o => 'isInstancedMesh' in o) as THREE.InstancedMesh
    const m = new THREE.Matrix4()
    mesh.getMatrixAt(0, m)
    const around = new THREE.Box3().setFromBufferAttribute(mesh.geometry.attributes.position as THREE.BufferAttribute)
    around.applyMatrix4(m)
    return [around.min, around.max].map(v => v.toArray().map(n => Math.round(n * 100) / 100))
  }
  /** What takes a draw call. */
  const calls = (realm: ReturnType<typeof open>) => realm.objects.group.children.filter(o => 'isInstancedMesh' in o)

  test('stand on their base, at their own height or the one asked for', async () => {
    const own = open()
    await own.add({ id: 'a', kind: 'model', url: 'models/post.glb', pos: [10, 1, 20] })
    own.frame(10, 20)
    expect(space(own)).toEqual([
      [9, 1, 19],
      [11, 5, 21],
    ])
    const tall = open()
    await tall.add({ id: 'a', kind: 'model', url: 'models/post.glb', pos: [10, 1, 20], size: [0, 8, 0] })
    tall.frame(10, 20)
    expect(space(tall)).toEqual([
      [8, 1, 18],
      [12, 9, 22],
    ])
  })

  describe('that hold a part once and repeat it', () => {
    const load = async (once: boolean) => {
      const { buffer, byteOffset, byteLength } = await fence({ once })
      return gltf.parseAsync(buffer.slice(byteOffset, byteOffset + byteLength) as ArrayBuffer, '')
    }
    beforeEach(async () => {
      online({ 'models/once.glb': await load(true), 'models/each.glb': await load(false) })
    })

    test('look as if every copy were in the file, and take a single call', async () => {
      const [once, each] = [open(), open()]
      const pose: Partial<Thing> = { pos: [3, 1, -9], rot: [0, 40, 0], size: [0, 5, 0] }
      await once.add({ id: 'a', kind: 'model', url: 'models/once.glb', ...pose })
      await each.add({ id: 'a', kind: 'model', url: 'models/each.glb', ...pose })
      const places = each.frame()
      expect(places).toHaveLength(6)
      expect(once.frame()).toEqual(places)
      expect(calls(once)).toHaveLength(1)
      once.objects.remove('a')
      expect(once.frame()).toEqual([])
    })

    test('are not taken for many things because of that, or they would lose these parts in the distance', async () => {
      const realm = open()
      const add = (i: number) => realm.add({ id: `f${i}`, kind: 'model', url: 'models/once.glb', pos: [i, 0, 0] })
      for (let i = 0; i < 5; i++) await add(i)
      expect(realm.frame(500)).toHaveLength(5 * 6)
      for (let i = 5; i < 30; i++) await add(i)
      expect(realm.frame(500)).toEqual([])
      expect(realm.frame()).toHaveLength(30 * 6)
    })
  })

  test('that do not load leave everything else in place', async () => {
    const warn = vi.spyOn(console, 'warn').mockReturnValue()
    const realm = open()
    // Without all three numbers people walk through it.
    await realm.add({ id: 'a', kind: 'model', url: 'models/gone.glb', size: [3, 5, 0] })
    await realm.add({ id: 'b', kind: 'sphere', pos: [2, 0, 0] })
    expect(realm.frame()).toEqual([[2, 0, 0]])
    expect(calls(realm)).toHaveLength(1)
    expect(warn).toHaveBeenCalledWith('model did not load:', 'models/gone.glb')
  })

  test('that do not load, but are solid, are a plain box where you bump into them', async () => {
    const warn = vi.spyOn(console, 'warn').mockReturnValue()
    const realm = open()
    const pose: Partial<Thing> = { pos: [3, 1, -9], rot: [10, 30, 20], size: [6, 3, 4] }
    await realm.add({ id: 'a', kind: 'model', url: 'models/gone.glb', ...pose })
    realm.frame()
    const sides: [number, number, number][] = [
      [3, 2, 0],
      [20, 2, -9],
      [3, 20, -9],
    ]
    for (const from of sides) {
      const way = realm.bump(from, [3, 2, -9])
      expect(way).toBeGreaterThan(5)
      expect(realm.pick(from, [3, 2, -9])).toEqual({ id: 'a', distance: expect.closeTo(way, 3) })
    }
    expect(warn).toHaveBeenCalledWith('model did not load:', 'models/gone.glb')
    realm.objects.remove('a')
    expect(realm.frame()).toEqual([])
  })

  test('that should be the post of a lamp, but do not load, leave an ordinary lamp where the solid post is', async () => {
    vi.spyOn(console, 'warn').mockReturnValue()
    const realm = open()
    const thing: Partial<Thing> = { kind: 'lamp', pos: [0, 0, -9], size: [0.9, 6, 0.5] }
    await realm.add({ ...thing, id: 'a' })
    const plain = realm.frame()
    await realm.add({ ...thing, id: 'a', url: 'models/gone.glb' })
    expect(realm.frame()).toEqual(plain)
    // Beside its thin post there is nothing to bump into, and nothing to see.
    expect(realm.bump([0.3, 2, 0], [0.3, 2, -20], 12)).toBeUndefined()
    expect(realm.pick([0.3, 2, 0], [0.3, 2, -20], 12)).toBeUndefined()
  })

  test.each(['arrive', 'fail'])('that %s too late are not put up any more', async end => {
    vi.spyOn(console, 'warn').mockReturnValue()
    const file = Promise.withResolvers<never>()
    vi.mocked(gltf.loadAsync).mockReturnValue(file.promise)
    const slow: Partial<Thing> = { id: 'a', kind: 'model', url: `models/${end}.glb`, size: [2, 2, 2] }
    const [removed, left] = [open(), open()]
    for (const realm of [removed, left]) await realm.add(slow)
    removed.objects.remove('a')
    left.objects.dispose()
    if (end === 'arrive') file.resolve(modelFile(['slow']) as never)
    else file.reject(new Error('404'))
    await arrive()
    expect(removed.frame()).toEqual([])
    expect(left.frame()).toEqual([])
  })

  test('throw a shadow only where it can be seen, when they are many', async () => {
    const realm = open()
    for (let i = 0; i < 30; i++)
      await realm.add({ id: `p${i}`, kind: 'model', url: 'models/post.glb', pos: [(i * 37) % 150, 0, 0] })
    const all = realm.frame()
    const furthest = (places: THREE.Vector3[]) => Math.max(...places.map(p => p.x))
    const shadows = shaded(realm.objects.group)
    expect(all.length).toBeGreaterThan(shadows.length)
    expect(shadows.length).toBeGreaterThan(8)
    expect(furthest(shadows)).toBeLessThan(75)
    expect(furthest(drawn(realm.objects.group))).toBeGreaterThan(75)
    expect(realm.frame()).toEqual(all)
  })

  test('have all they need before you come near, because to make it then would stop the picture for a moment', async () => {
    const realm = open()
    for (let i = 0; i < 40; i++)
      await realm.add({ id: `p${i}`, kind: 'model', url: 'models/cube.glb', pos: [300 + i, 0, 0] })
    const calls = () => realm.objects.group.children.filter(o => (o as THREE.InstancedMesh).isInstancedMesh)
    expect(realm.frame()).toEqual([])
    const before = calls()
    expect(before).toHaveLength(1)
    expect(realm.frame(310)).toHaveLength(40)
    expect(calls()).toEqual(before)
  })

  test('are left out when they are small, many and far away', async () => {
    const realm = open()
    for (let i = 0; i < 40; i++)
      await realm.add({ id: `p${i}`, kind: 'model', url: 'models/cube.glb', pos: [i * 5, 0, 0] })
    const seenFrom = (x: number) => realm.frame(x).map(([x]) => x)
    expect(Math.min(...seenFrom(0))).toBe(0)
    expect(Math.max(...seenFrom(0))).toBeLessThan(60)
    expect(Math.min(...seenFrom(195))).toBeGreaterThan(135)
    expect(Math.max(...seenFrom(195))).toBe(195)
  })
})

describe('signs', () => {
  /** What the words are painted on: a sheet on each side. */
  const sheetsOf = (realm: ReturnType<typeof open>) => {
    const sheets: THREE.Mesh[] = []
    realm.objects.group.traverse(o => {
      if (o instanceof THREE.Mesh && o.geometry instanceof THREE.PlaneGeometry) sheets.push(o)
    })
    return sheets
  }

  test('carry their words on both sides, inside their edges', async () => {
    for (const text of ['Hi', 'W'.repeat(80)]) {
      const realm = open()
      await realm.add({ id: 'a', kind: 'sign', text, size: [3, 1.2, 0.2], rot: [0, 90, 0] })
      realm.frame()
      const sheets = sheetsOf(realm)
      const sides = sheets.map(s => s.getWorldPosition(new THREE.Vector3()).x.toFixed(2))
      expect(sides.sort()).toEqual(['-0.11', '0.11'])
      for (const { geometry } of sheets) {
        const { width, height } = (geometry as THREE.PlaneGeometry).parameters
        expect(width).toBeLessThan(3)
        expect(height).toBeLessThan(1.2)
      }
    }
  })

  test('take little memory, however much is written on them, because a realm may have thousands', async () => {
    const realm = open()
    await realm.add({ id: 'a', kind: 'sign', text: 'W'.repeat(80) })
    const picture = (sheet: THREE.Mesh) => (sheet.material as THREE.MeshBasicMaterial).map!.image as HTMLCanvasElement
    const [front, back] = sheetsOf(realm).map(picture)
    expect(back).toBe(front)
    expect(front.width * front.height * 4).toBeLessThan(400_000) // bytes
  })
})

describe('lamps', () => {
  const shining = (realm: ReturnType<typeof open>) =>
    realm.objects.group.children
      .filter(o => o instanceof THREE.PointLight && o.intensity > 0)
      .map(o => Math.round(o.position.x))
      .sort((a, b) => a - b)

  test('nearest to you give light, as many as the device can bear', async () => {
    const realm = open({ night: 1 })
    realm.frame()
    expect(shining(realm)).toEqual([])
    for (const x of [0, 10, 20, 30]) await realm.add({ id: `l${x}`, kind: 'lamp', pos: [x, 0, 0] })
    realm.frame(4)
    expect(shining(realm)).toEqual([0, 10])
    realm.frame(26)
    expect(shining(realm)).toEqual([20, 30])
    realm.objects.remove('l30')
    realm.frame(26)
    expect(shining(realm)).toEqual([10, 20])
    realm.frame(500)
    expect(shining(realm)).toEqual([])
  })

  test('are joined at night by the headlights of your own car', async () => {
    for (const night of [0, 1]) {
      const realm = open({ night })
      await realm.add({ id: 'car', kind: 'car', pos: [100, 0, 0] })
      realm.objects.mine = realm.objects.cars.get('car')
      realm.frame(100)
      expect(shining(realm)).toEqual(night ? [100] : [])
      const beam = realm.objects.group.children.find(o => o instanceof THREE.PointLight && o.intensity > 0)
      if (night) expect(beam?.position.z).toBe(-7)
    }
  })
})

describe('pointing at something', () => {
  test('finds the nearest thing on the line, up to a distance', async () => {
    const realm = open()
    await realm.add({ id: 'near', kind: 'box', pos: [0, 1, -10], size: [2, 2, 2] })
    await realm.add({ id: 'far', kind: 'crate', pos: [0, 1, -20], size: [2, 2, 2] })
    realm.frame()
    expect(realm.pick([0, 1, 0], [0, 1, -5])).toEqual({ id: 'near', distance: 9 })
    expect(realm.pick([0, 1, -30], [0, 1, -20])).toEqual({ id: 'far', distance: 9 })
    expect(realm.pick([0, 1, 0], [0, 1, -5], 8)).toBeUndefined()
    expect(realm.pick([0, 1, 0], [0, 1, 5])).toBeUndefined()
  })

  test.each(kinds)('works for a %s', async kind => {
    const realm = open()
    await realm.add({ id: 'a', kind, text: 'Hi', url: 'models/cube.glb', pos: [0, 0, -10] })
    await realm.add({ id: 'behind', kind: 'box', pos: [0, 0, -30], size: [20, 20, 1] })
    realm.frame()
    expect(realm.pick([0, 0.1, 0], [0, 0.1, -10])?.id).toBe('a')
  })
})

describe('what is hidden', () => {
  test.each(kinds)('is known from what is shown (%s)', async kind => {
    const { add, objects } = open()
    expect(objects.shows('a')).toBe(false)
    await add({ id: 'a', kind, text: 'Hi', url: 'models/cube.glb' })
    expect(objects.shows('a')).toBe(true)
    objects.remove('a')
    expect(objects.shows('a')).toBe(false)
  })

  test('is all of a thing, also of one that is drawn in two parts, until it is shown again', async () => {
    const realm = open({ biome: 'neon' }) // trees have a trunk and a glowing crown there
    await realm.add({ id: 'a', kind: 'tree', pos: [1, 0, 0] })
    await realm.add({ id: 'b', kind: 'tree', pos: [9, 0, 0] })
    const both = realm.frame()
    expect(both.map(([x]) => x)).toEqual([1, 9, 1, 9])
    realm.objects.hide('a', true)
    expect(realm.frame().map(([x]) => x)).toEqual([9, 9])
    expect(['a', 'b'].map(id => realm.objects.shows(id))).toEqual([false, true])
    realm.objects.hide('a', false)
    expect(realm.frame()).toEqual(both)
    expect(realm.objects.shows('a')).toBe(true)
  })

  test('is on a list until it is shown again or taken away, and only what is there can be on it', async () => {
    const { add, objects } = open()
    await add({ id: 'a', kind: 'box' })
    await add({ id: 'b', kind: 'crate', net: 3 })
    const hidden = () => [...objects.hidden]
    for (const id of ['a', 'b', 'no such thing']) objects.hide(id, true)
    expect(hidden()).toEqual(['a', 'b'])
    objects.hide('a', false)
    expect(hidden()).toEqual(['b'])
    objects.remove('b')
    expect(hidden()).toEqual([])
    // Another one with the same name is there to be seen.
    await add({ id: 'b', kind: 'crate', net: 3 })
    expect(objects.shows('b')).toBe(true)
  })
})

describe('your way back', () => {
  const home = { pos: [0, 0, -8] as Thing['pos'], to: 'realm:meadow', text: 'Back to Meadow' }

  test('is not part of the realm, so the build tool cannot name it', async () => {
    const realm = open()
    realm.objects.addWayBack(home)
    realm.frame()
    expect(realm.objects.things.size).toBe(0)
    expect(realm.pick([0, 2, 0], [0, 2, -8])?.id).toBe('')
  })

  test('is never mixed up with a PeerGate that the realm calls "back"', async () => {
    const realm = open()
    realm.objects.addWayBack(home)
    const mine = realm.objects.gates.get('back')
    await realm.add({ id: 'back', kind: 'peergate', pos: [9, 0, -8], text: 'Theirs' })
    realm.frame()
    expect(realm.pick([9, 2, 0], [9, 2, -8])?.id).toBe('back')
    expect([...realm.objects.gates.values()].map(g => g.title)).toEqual(['Back to Meadow', 'Theirs'])
    realm.objects.remove('back')
    expect([...realm.objects.gates.values()]).toEqual([mine])
    expect(mine?.group.parent).toBe(realm.objects.group)
  })
})
