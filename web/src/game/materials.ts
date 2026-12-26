/** Surfaces: what a realm's objects are made of. Each copy brings its own colour; the rest is shared. */
import {
  cameraViewMatrix,
  color,
  float,
  mix,
  mx_noise_float,
  normalWorldGeometry,
  positionLocal,
  positionWorld,
  sin,
  texture,
  time,
  transformDirection,
  uv,
  varyingProperty,
  vec2,
  vec3,
} from 'three/tsl'
import * as THREE from 'three/webgpu'
import { lookup } from './lookup.ts'
import { tiled } from './textures.ts'

/** The colour of each kind of object when its maker chose none. */
export const defaults: Record<string, string> = {
  box: '#d9d4c8',
  sphere: '#d9d4c8',
  cylinder: '#d9d4c8',
  ramp: '#d9d4c8',
  tree: '#6a8a3e',
  rock: '#8d8b86',
  crate: '#c08a4e',
  ball: '#ff7043',
  orb: '#ffd54a',
  bounce: '#37e0b0',
  lamp: '#ffd9a0',
  sign: '#2b3040',
  peergate: '#7c5cff',
}

/** Surfaces the shader makes up by itself. */
const painted = ['plaster', 'metal', 'glass', 'glow', 'wood', 'stone', 'leaves', 'crate', 'orb', 'pad', 'ball']
/** Photo-scanned surfaces: metres per repeat, and how shiny. Files are in textures/. */
export const photos: Record<string, { every: number; metal?: number; lawn?: boolean }> = {
  lawn: { every: 5, lawn: true },
  brick: { every: 2.4 },
  concrete: { every: 3 },
  pavement: { every: 3 },
  asphalt: { every: 4 },
  corrugated: { every: 2, metal: 0.6 },
}

export const isPhoto = (name: string) => !!lookup(photos, name)

/** What to use for a name from a Realm file. Made-up names all become plaster, or each would cost a shader. */
export const surfaceOf = (name = '') => (painted.includes(name) || isPhoto(name) ? name : 'plaster')

function photo(name: string, m: THREE.MeshStandardNodeMaterial, detail: boolean) {
  // Laid on in world space, so walls of any length and angle keep real-size bricks.
  const n: any = normalWorldGeometry
  const flat = n.y.abs().step(0.6)
  const along: any = mix(vec3(n.z.add(1e-4), 0, n.x.negate()).normalize(), vec3(1, 0, 0), flat)
  const up: any = mix(vec3(0, 1, 0), vec3(0, 0, -1), flat)
  const at = vec2(positionWorld.dot(along), positionWorld.dot(up)).div(photos[name].every)
  if (photos[name].lawn) {
    const blades: any = texture(tiled('grass', true), at).rgb,
      wide: any = texture(tiled('grass', true), at.div(4.3)).rgb
    m.colorNode = color(0x9fc06a)
      .mul(blades.g.mul(0.65).add(wide.g.mul(0.6)))
      .mul(1.25)
    m.roughness = 0.95
    return
  }
  m.colorNode = texture(tiled(name, true), at).rgb.mul(mx_noise_float(positionWorld.mul(0.35)).mul(0.22).add(1))
  m.metalness = photos[name].metal ?? 0
  m.roughnessNode = texture(tiled(`${name}_r`), at).r
  if (detail) {
    const t: any = texture(tiled(`${name}_n`), at)
      .xyz.mul(2)
      .sub(1)
    m.normalNode = (transformDirection as any)(
      along.mul(t.x).add(up.mul(t.y)).add(n.mul(t.z)).normalize(),
      cameraViewMatrix,
    )
  }
}

/** The colour given to each instance, for use in glows. */
const instanceTint = (): any => varyingProperty('vec3', 'vInstanceColor')

const made = new Map<string, THREE.MeshStandardNodeMaterial>()

/** Made when first needed, then shared by every realm you visit. */
export function material(name: string, detail = true): THREE.MeshStandardNodeMaterial {
  const hit = made.get(name)
  if (hit) return hit
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0 })
  const p = positionWorld
  const grain = mx_noise_float(p.mul(2.3))
    .mul(0.06)
    .add(mx_noise_float(p.mul(9)).mul(0.04))
    .add(1)
  switch (name) {
    case 'metal':
      m.roughness = 0.32
      m.metalness = 0.95
      m.colorNode = vec3(1).mul(grain)
      break
    case 'glass':
      m.roughness = 0.05
      m.metalness = 0.2
      m.transparent = true
      m.opacity = 0.34
      break
    case 'glow':
      m.emissiveNode = instanceTint().mul(1.8)
      break
    case 'wood': {
      const rings = sin(positionLocal.y.mul(34).add(mx_noise_float(p.mul(vec3(1, 7, 1))).mul(3)))
        .mul(0.09)
        .add(0.95)
      m.roughness = 0.75
      m.colorNode = vec3(1).mul(rings).mul(grain)
      break
    }
    case 'stone': {
      const blocks = mx_noise_float(p.mul(1.1))
        .mul(0.16)
        .add(mx_noise_float(p.mul(5)).mul(0.12))
        .add(0.95)
      m.roughness = 0.95
      m.colorNode = vec3(1).mul(blocks)
      break
    }
    case 'leaves': {
      // Sway with the wind, brighter on top.
      const sway = sin(time.mul(1.4).add(p.x.mul(0.5)).add(p.z.mul(0.4))).mul(0.015)
      m.positionNode = positionLocal.add(vec3(sway, 0, sway.mul(0.7)).mul(positionLocal.y))
      m.colorNode = vec3(1)
        .mul(positionLocal.y.smoothstep(0.3, 1).mul(0.6).add(0.38))
        .mul(mx_noise_float(p.mul(2)).mul(0.18).add(1))
      m.roughness = 0.9
      break
    }
    case 'crate': {
      const f = uv().sub(0.5).abs()
      const frame = f.x.max(f.y).smoothstep(0.38, 0.395)
      const brace = uv().x.sub(uv().y).abs().smoothstep(0.075, 0.09).oneMinus()
      m.colorNode = vec3(1)
        .mul(mix(float(0.68), float(1.12), frame.max(brace)))
        .mul(grain)
      break
    }
    case 'orb':
      m.emissiveNode = instanceTint().mul(1.7)
      m.roughness = 0.3
      break
    case 'pad': {
      const r = uv().sub(0.5).length()
      const rings = sin(r.mul(38).sub(time.mul(7))).smoothstep(0.2, 0.9)
      m.emissiveNode = instanceTint().mul(rings.mul(1.4).add(0.25))
      break
    }
    case 'ball':
      m.roughness = 0.35
      m.colorNode = vec3(1).mul(sin(uv().x.mul(37.7)).step(0).mul(0.6).add(0.55))
      break
    default:
      if (isPhoto(name)) photo(name, m, detail)
      else m.colorNode = vec3(1).mul(grain)
  }
  made.set(name, m)
  return m
}
