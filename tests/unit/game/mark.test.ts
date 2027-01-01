/** The ring and the arrow on the ground, for whoever taps to get about. */
import * as THREE from 'three/webgpu'
import { expect, test } from 'vitest'
import { Mark } from '../../../web/src/game/mark.ts'
import { ahead } from '../../../web/src/input/ride.ts'

const scene = () =>
  ({ scene: new THREE.Scene(), client: { height_at: () => 2 } }) as unknown as Parameters<Mark['show']>[0]
const goal = { x: 3, y: 1, z: -4, far: false }
const nothing = { goal: undefined, turning: undefined }

test('a ring lies on the ground where somebody goes, for as long as they do', () => {
  const [mark, s] = [new Mark(), scene()]
  mark.show(s, nothing, 0.5, 0)
  expect(s.scene.children).toHaveLength(0)
  mark.show(s, { ...nothing, goal }, 0.5, 1)
  mark.show(s, { ...nothing, goal: { ...goal, x: 5 } }, 0.5, 2)
  expect(s.scene.children).toHaveLength(1)
  const [ring] = s.scene.children
  const { min, max } = new THREE.Box3().setFromObject(ring)
  expect([(min.x + max.x) / 2, (min.z + max.z) / 2]).toEqual([expect.closeTo(5), expect.closeTo(-4)])
  // It lies flat, just above the ground, and is about as wide as somebody needs.
  expect([min.y, max.y]).toEqual([expect.closeTo(1.06), expect.closeTo(1.06)])
  expect(max.x - min.x).toBeGreaterThan(0.9)
  expect(max.x - min.x).toBeLessThan(1.1)
  mark.show(s, nothing, 0.5, 3)
  expect(s.scene.children).toHaveLength(0)
})

test('there is none in the sky, because nobody can get there', () => {
  const [mark, s] = [new Mark(), scene()]
  mark.show(s, { ...nothing, goal: { ...goal, far: true } }, 0.5, 0)
  expect(s.scene.children).toHaveLength(0)
})

test('it comes along into the next realm', () => {
  const [mark, first, second] = [new Mark(), scene(), scene()]
  mark.show(first, { ...nothing, goal }, 0.5, 0)
  mark.show(second, { ...nothing, goal }, 0.5, 1)
  expect([first, second].map(s => s.scene.children.length)).toEqual([0, 1])
})

test.each([
  // Which way the car goes, to which side it turns off, and which way that is.
  ['north, to the right', 0, 1, 1, 0],
  ['north, to the left', 0, -1, -1, 0],
  ['west, to the right', Math.PI / 2, 1, 0, -1],
  ['south, to the left', Math.PI, -1, 1, 0],
] as const)('an arrow on the crossing points to where the car turns off: %s', (_, heading, side, x, z) => {
  const [mark, s] = [new Mark(), scene()]
  mark.show(s, { ...nothing, turning: { middle: { x: 38, z: 76 }, way: ahead(heading), side } }, 1.6, 0)
  const [arrow] = s.scene.children as THREE.Mesh[]
  expect(arrow.position.toArray()).toEqual([38, 2.06, 76])
  arrow.updateMatrixWorld()
  // Its tip is the point of the shape that is farthest from its tail, on the line in its middle.
  const points = arrow.geometry.getAttribute('position')
  const all = Array.from({ length: points.count }, (_, i) =>
    new THREE.Vector3().fromBufferAttribute(points, i).applyMatrix4(arrow.matrixWorld).sub(arrow.position),
  )
  const tip = all.reduce((a, b) => (a.x * x + a.z * z > b.x * x + b.z * z ? a : b)).normalize()
  expect([tip.x, tip.z]).toEqual([expect.closeTo(x), expect.closeTo(z)])
  mark.show(s, nothing, 1.6, 1)
  expect(s.scene.children).toHaveLength(0)
})
