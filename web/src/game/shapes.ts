/** The basic shapes, one unit in size: what stands in a realm is a stretched copy of one of these. */
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import * as THREE from 'three/webgpu'

function lumpy(radius: number, detail: number, amount: number, seed: number) {
  const g = new THREE.IcosahedronGeometry(radius, detail)
  const p = g.attributes.position
  const v = new THREE.Vector3()
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i)
    const k = 1 + (Math.sin(v.x * 5 + seed) * Math.cos(v.y * 4.3 + seed * 2) + Math.sin(v.z * 6.1 + seed * 3)) * amount
    p.setXYZ(i, v.x * k, v.y * k, v.z * k)
  }
  g.deleteAttribute('uv')
  g.computeVertexNormals()
  return g
}

const shapes = {
  box: () => new THREE.BoxGeometry(1, 1, 1),
  crate: () => new RoundedBoxGeometry(1, 1, 1, 2, 0.04),
  sphere: () => new THREE.SphereGeometry(0.5, 32, 20),
  ball: () => new THREE.SphereGeometry(0.5, 24, 16),
  cylinder: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 32),
  bounce: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 32),
  ramp: () => {
    // High edge at -Z, like the physics shape.
    const s = new THREE.Shape([
      new THREE.Vector2(-0.5, -0.5),
      new THREE.Vector2(0.5, -0.5),
      new THREE.Vector2(0.5, 0.5),
    ])
    return new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5).rotateY(Math.PI / 2)
  },
  rock: () => lumpy(0.55, 2, 0.12, 3),
  trunk: () => new THREE.CylinderGeometry(0.03, 0.06, 0.62, 7).translate(0, 0.3, 0).deleteAttribute('uv'),
  leaves: () =>
    mergeGeometries([
      lumpy(0.34, 2, 0.1, 1).translate(0, 0.68, 0),
      lumpy(0.24, 2, 0.12, 5).translate(0.24, 0.56, 0.08),
      lumpy(0.23, 2, 0.12, 8).translate(-0.2, 0.58, -0.14),
      lumpy(0.2, 2, 0.12, 2).translate(-0.05, 0.86, 0.12),
    ]),
  cactus: () =>
    mergeGeometries([
      new THREE.CapsuleGeometry(0.09, 0.62, 4, 10).translate(0, 0.4, 0),
      new THREE.CapsuleGeometry(0.055, 0.2, 4, 8).translate(0.24, 0.55, 0),
      new THREE.CapsuleGeometry(0.055, 0.14, 4, 8).rotateZ(Math.PI / 2).translate(0.15, 0.42, 0),
      new THREE.CapsuleGeometry(0.05, 0.16, 4, 8).translate(-0.21, 0.45, 0),
      new THREE.CapsuleGeometry(0.05, 0.1, 4, 8).rotateZ(Math.PI / 2).translate(-0.13, 0.35, 0),
    ]),
  pole: () => new THREE.CylinderGeometry(0.02, 0.03, 0.9, 8).translate(0, 0.45, 0),
  bulb: () => new THREE.SphereGeometry(0.07, 14, 10).translate(0, 0.94, 0),
  orb: () => new THREE.OctahedronGeometry(0.5, 1),
}
export type ShapeName = keyof typeof shapes

const made = new Map<ShapeName, THREE.BufferGeometry>()

/** Made when first needed, then shared by every realm you visit. */
export function shape(name: ShapeName) {
  let g = made.get(name)
  if (!g) {
    g = shapes[name]() as THREE.BufferGeometry
    made.set(name, g)
  }
  return g
}
