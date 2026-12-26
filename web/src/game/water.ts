/** Lakes and the sea: small waves, foam along the shore, darker where it is deep. */
import {
  color,
  float,
  mix,
  mx_noise_float,
  positionWorld,
  texture,
  time,
  transformNormalToView,
  vec2,
  vec3,
} from 'three/tsl'
import * as THREE from 'three/webgpu'
import { matte } from './matte.ts'
import type { RealmFile } from './types.ts'

export function water(realm: RealmFile, map: THREE.Texture, hue: number) {
  const level = realm.terrain.water
  const size = realm.terrain.size
  const m = new THREE.MeshStandardNodeMaterial({
    transparent: true,
    roughness: 0.06,
    metalness: 0.1,
    depthWrite: false,
  })
  const p = positionWorld.xz
  const wave = (k: number, s: number, dx: number, dz: number) =>
    mx_noise_float((vec3 as any)(p.mul(k).add(vec2(dx, dz).mul(time.mul(s))), time.mul(s * 0.7)))
  const e = float(0.12)
  const ripple = (o: any): any => {
    const q: any = p.add(o)
    return mx_noise_float(vec3(q.mul(0.55).add(time.mul(0.22)), time.mul(0.25))).add(
      mx_noise_float(vec3(q.mul(1.7).sub(time.mul(0.3)), time.mul(0.35))).mul(0.4),
    )
  }
  const c = ripple(vec2(0))
  const nx = c.sub(ripple(vec2(e, 0))).mul(0.55)
  const nz = c.sub(ripple(vec2(0, e))).mul(0.55)
  m.normalNode = transformNormalToView(vec3(nx, 1, nz).normalize())
  const at = p.div(size).add(0.5)
  const inLand = p.x
    .abs()
    .max(p.y.abs())
    .step(size / 2 - 0.5)
    .oneMinus()
  const land = mix(float(level - 20), texture(map, at).r, inLand)
  const depth = float(level).sub(land)
  const deep = color(hue)
  m.colorNode = mix(deep.mul(1.7).add(0.06), deep.mul(0.4), depth.smoothstep(0, 7))
  const foam = depth
    .add(wave(0.8, 0.5, 1, 0.4).mul(0.22))
    .smoothstep(0.05, 0.42)
    .oneMinus()
  m.colorNode = mix(m.colorNode as any, vec3(0.95), foam.mul(0.8))
  m.opacityNode = depth.smoothstep(0, 3.2).mul(0.62).add(0.3).max(foam.mul(0.85)).mul(depth.smoothstep(-0.1, 0.02))
  matte(m, 0.55)
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), m)
  mesh.scale.set(2400, 1, 2400)
  mesh.position.y = level
  mesh.renderOrder = 5
  mesh.receiveShadow = false
  return mesh
}
