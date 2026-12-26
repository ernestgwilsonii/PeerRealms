/** Smooth noise from a small repeating picture: one lookup, where working it out per pixel costs phones dearly. */

import { texture } from 'three/tsl'
import * as THREE from 'three/webgpu'

const CELLS = 32,
  SIZE = 512
let picture: THREE.DataTexture | undefined
function make() {
  const corner = (x: number, z: number) => {
    let h = Math.imul(((x % CELLS) + CELLS) % CELLS, 0x9e3779b1) ^ Math.imul(((z % CELLS) + CELLS) % CELLS, 0x85ebca77)
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d)
    return (((h ^ (h >>> 13)) >>> 0) / 4294967296) * Math.PI * 2
  }
  const s = (t: number) => t * t * t * (t * (t * 6 - 15) + 10)
  const data = new Uint16Array(SIZE * SIZE)
  for (let j = 0; j < SIZE; j++)
    for (let i = 0; i < SIZE; i++) {
      const x = (i / SIZE) * CELLS,
        z = (j / SIZE) * CELLS,
        ix = Math.floor(x),
        iz = Math.floor(z),
        fx = x - ix,
        fz = z - iz
      const g = (dx: number, dz: number) => {
        const a = corner(ix + dx, iz + dz)
        return Math.cos(a) * (fx - dx) + Math.sin(a) * (fz - dz)
      }
      const a = g(0, 0) + (g(1, 0) - g(0, 0)) * s(fx),
        b = g(0, 1) + (g(1, 1) - g(0, 1)) * s(fx)
      data[j * SIZE + i] = THREE.DataUtils.toHalfFloat((a + (b - a) * s(fz)) * 1.4)
    }
  const t = new THREE.DataTexture(data, SIZE, SIZE, THREE.RedFormat, THREE.HalfFloatType)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.needsUpdate = true
  return t
}
/** About -1 to 1, one bump per unit. */
export function bumps(p: any): any {
  picture ??= make()
  return texture(picture, p.div(CELLS)).r
}
