// @vitest-environment happy-dom
/** The models that come with the project, read from their real files. */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as THREE from 'three/webgpu'
import { beforeAll, expect, test, vi } from 'vitest'
import { gltf, loadModel } from '../../../web/src/game/gltf.ts'
import { root } from '../../helpers/core.ts'

beforeAll(() => {
  // Pictures need a browser, and change nothing about the shapes.
  gltf.register(() => ({ name: 'no pictures', loadTexture: async () => new THREE.Texture() }) as never)
  vi.spyOn(gltf, 'loadAsync').mockImplementation(url => {
    const { buffer, byteOffset, byteLength } = readFileSync(join(root, 'web/public', url))
    return gltf.parseAsync(buffer.slice(byteOffset, byteOffset + byteLength) as ArrayBuffer, '')
  })
})

/** Two corners, in centimetres. */
const corners = ({ min, max }: THREE.Box3) => [min, max].map(p => p.toArray().map(v => Math.round(v * 100)))

const models = readdirSync(join(root, 'web/public/models')).filter(file => file.endsWith('.glb'))
test.each(models)('%s can be drawn as many copies, each in its own size and pose', async file => {
  const { parts, box } = await loadModel(`models/${file}`)
  expect(parts.length).toBeGreaterThan(0)
  const drawn = new THREE.Box3()
  const corner = new THREE.Vector3()
  for (const { geometry, matrices } of parts) {
    // three.js draws copies neither with bones nor with shapes that change: the whole picture would stay black.
    expect(geometry.morphAttributes).toEqual({})
    const { position } = geometry.attributes
    for (const matrix of matrices)
      for (let i = 0; i < position.count; i++)
        drawn.expandByPoint(corner.fromBufferAttribute(position, i).applyMatrix4(matrix))
  }
  const [low, high] = corners(box)
  expect(high[1]).toBeGreaterThan(low[1])
  // It is placed by this size: a wrong one would sink it into the ground, or let it float.
  expect(corners(drawn)).toEqual([low, high])
})
