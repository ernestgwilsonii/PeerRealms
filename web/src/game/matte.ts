import { float, specularColor, specularColorBlended, specularF90, vec3 } from 'three/tsl'
import type { MeshStandardNodeMaterial } from 'three/webgpu'

/** Leaves, grass and dry earth do not mirror the sky at a glance. `shine` 0 to 1 can be a node, such as wetness. */
export function matte(m: MeshStandardNodeMaterial, shine: any = 0.04) {
  const s: any = typeof shine === 'number' ? float(shine) : shine
  m.setupSpecular = () => {
    ;(specularColor as any).assign(vec3(0.04).mul(s))
    ;(specularColorBlended as any)?.assign(vec3(0.04).mul(s))
    ;(specularF90 as any).assign(s)
  }
}
