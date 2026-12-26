// @vitest-environment happy-dom
/** Files come over the network, so any of them can fail to arrive. The next realm, or the next tree, tries again. */
import * as THREE from 'three/webgpu'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { person } from '../../../web/src/game/avatars.ts'
import { Fleet } from '../../../web/src/game/cars.ts'
import { gltf, loadModel } from '../../../web/src/game/gltf.ts'
import { levels } from '../../../web/src/game/quality.ts'
import { Trees } from '../../../web/src/game/trees.ts'
import { arrive, gameFiles, modelFile, online, standIns } from './setup.ts'

const asked = () => vi.mocked(gltf.loadAsync).mock.calls.map(([file]) => file)
const offline = () => vi.mocked(gltf.loadAsync).mockRejectedValue(new Error('offline'))

let warn: ReturnType<typeof vi.spyOn>
beforeEach(async () => {
  await standIns()
  warn = vi.spyOn(console, 'warn').mockReturnValue()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

test('a model is fetched once, however often it stands in a realm', async () => {
  online({ 'models/bench.glb': modelFile(['a']) })
  const [one, two] = await Promise.all([loadModel('models/bench.glb'), loadModel('models/bench.glb')])
  expect(one).toBe(two)
  expect(one.parts).toHaveLength(1)
  expect(asked()).toEqual(['models/bench.glb'])
})

test('a model that did not arrive is asked for again', async () => {
  offline()
  await expect(loadModel('models/late.glb')).rejects.toThrow('offline')
  online({ 'models/late.glb': modelFile(['a']) })
  expect((await loadModel('models/late.glb')).parts).toHaveLength(1)
})

test('trees that did not arrive are asked for again when another one is planted', async () => {
  const tree = { id: 'a', kind: 'oak', x: 0, y: 0, z: 0, turn: 0, height: 5, tint: new THREE.Color() } as const
  const trees = new Trees(levels.low)
  offline()
  trees.add(tree)
  trees.add({ ...tree, id: 'b' })
  await arrive()
  expect(asked()).toEqual(['models/trees.glb'])
  expect(warn).toHaveBeenCalledTimes(1)
  trees.update(new THREE.Vector3())
  expect(trees.group.children).toHaveLength(0)
  online(gameFiles())
  trees.add({ ...tree, id: 'c' })
  await arrive()
  trees.update(new THREE.Vector3())
  expect(trees.group.children.length).toBeGreaterThan(0)
  expect(asked()).toHaveLength(2)
})

test('the car that did not arrive is asked for again in the next realm', async () => {
  offline()
  new Fleet(new THREE.Group(), 0)
  await arrive()
  expect(warn).toHaveBeenCalledWith('car model did not load')
  online(gameFiles())
  new Fleet(new THREE.Group(), 0)
  await arrive()
  new Fleet(new THREE.Group(), 0)
  await arrive()
  expect(asked()).toEqual(['models/car.glb', 'models/car.glb'])
})

test('the moves that did not arrive are asked for again, or nobody would ever walk', async () => {
  const { 'people/women.glb': moves, 'people/Female_Adult_01.glb': body } = gameFiles()
  online({ 'people/Female_Adult_04.glb': body })
  await expect(person('Female_Adult_04')).rejects.toThrow('404')
  online({ 'people/Female_Adult_04.glb': body, 'people/women.glb': moves })
  expect([...(await person('Female_Adult_04')).moves.keys()]).toContain('Walk')
})

test('a character that this site does not have becomes one that it has, always the same', async () => {
  offline()
  const files = async (id: string) => {
    vi.mocked(gltf.loadAsync).mockClear()
    await expect(person(id)).rejects.toThrow('offline')
    return asked().filter(file => !/women|men/.test(file))
  }
  expect(await files('Female_Adult_01')).toEqual(['people/Female_Adult_01.glb'])
  const first = await files('../../secret')
  expect(first).toEqual([expect.stringMatching(/^people\/\w+\.glb$/)])
  expect(await files('../../secret')).toEqual(first)
})
