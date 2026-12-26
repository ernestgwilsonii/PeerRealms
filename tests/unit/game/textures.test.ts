import * as THREE from 'three/webgpu'
import { expect, test, vi } from 'vitest'
import { tiled } from '../../../web/src/game/textures.ts'

test('a surface is loaded once, however many realms show it', () => {
  const load = vi.spyOn(THREE.TextureLoader.prototype, 'load').mockImplementation(() => new THREE.Texture())
  const grass = tiled('grass', true)
  expect(grass.wrapS).toBe(THREE.RepeatWrapping)
  expect(grass.colorSpace).toBe(THREE.SRGBColorSpace)
  expect(tiled('grass', true)).toBe(grass)
  expect(load).toHaveBeenCalledTimes(1)
  // Bumps are numbers, not colours.
  expect(tiled('grass_n').colorSpace).toBe(THREE.NoColorSpace)
  expect(load).toHaveBeenCalledTimes(2)
})
