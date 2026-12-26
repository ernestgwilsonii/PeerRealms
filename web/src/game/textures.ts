/** Photo-scanned surfaces from textures/, made to repeat. */
import * as THREE from 'three/webgpu'

const loader = new THREE.TextureLoader()
/** Every realm uses the same few, and each takes megabytes on the graphics card. */
const loaded = new Map<string, THREE.Texture>()

/** `srgb` is for pictures. Maps of bumps and shine hold plain numbers. */
export function tiled(name: string, srgb = false) {
  const before = loaded.get(name)
  if (before) return before
  const t = loader.load(`textures/${name}.webp`)
  loaded.set(name, t)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.anisotropy = 8
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  return t
}
