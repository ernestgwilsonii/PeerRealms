import { existsSync } from 'node:fs'
import { join } from 'node:path'
import * as THREE from 'three/webgpu'
import { expect, test, vi } from 'vitest'
import { root } from '../../helpers/core.ts'

test('every surface made of photos has all of its pictures', async () => {
  vi.resetModules() // It asks for each picture only once.
  const { material, photos } = await import('../../../web/src/game/materials.ts')
  const load = vi.spyOn(THREE.TextureLoader.prototype, 'load').mockImplementation(() => new THREE.Texture())
  for (const name of Object.keys(photos)) material(name)
  const files = load.mock.calls.map(([file]) => file)
  expect(files).toContain('textures/brick_r.webp')
  // Without the one for roughness a wall mirrors the sky, and nothing says why.
  expect(files.filter(file => !existsSync(join(root, 'web/public', file)))).toEqual([])
})
