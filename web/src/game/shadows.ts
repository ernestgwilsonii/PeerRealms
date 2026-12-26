/** Shadows cover only the surroundings of the player. What is far away need not be drawn into them. */
import type * as THREE from 'three/webgpu'

/** Metres. The sun's shadows end sooner, see `lights` in scenery.ts, but those of tall things are long. */
export const SHADOW_REACH = 60

/** Of all copies of a shape, only the first throw a shadow. `count` says how many, so the nearest come first. */
export function shadowOfFirst(mesh: THREE.InstancedMesh, count: () => number) {
  let all = 0
  mesh.onBeforeShadow = () => {
    all = mesh.count
    mesh.count = Math.min(all, count())
  }
  mesh.onAfterShadow = () => {
    mesh.count = all
  }
}
