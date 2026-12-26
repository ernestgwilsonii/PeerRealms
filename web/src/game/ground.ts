/** The land you walk on: one surface, from the realm's own ground out to the hills on the horizon. */
import {
  cameraPosition,
  cameraViewMatrix,
  color,
  float,
  hash,
  mix,
  normalMap,
  normalWorldGeometry,
  positionWorld,
  rotateUV,
  sin,
  texture,
  time,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import * as THREE from 'three/webgpu'
import { spanOf } from '../shared/city-plan.ts'
import { biomeOf, biomes } from './biomes.ts'
import { land } from './horizon.ts'
import { matte } from './matte.ts'
import { bumps as rough } from './noise.ts'
import type { Quality } from './quality.ts'
import { streets } from './streets.ts'
import { tiled } from './textures.ts'
import type { RealmFile } from './types.ts'
import { air } from './weather.ts'

export function ground(realm: RealmFile, heights: Float32Array, q: Quality, night: number): THREE.Mesh[] {
  const m = surface(realm, q, night)
  return [land(realm, heights, m), ...tiles(realm, heights, m)]
}

function surface(realm: RealmFile, q: Quality, night: number) {
  const b = biomeOf(realm.terrain.biome)
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 })
  const p = positionWorld.xz
  const near = texture(tiled(b.ground, true), p.div(5))
  const far = texture(tiled(b.ground, true), rotateUV(p.div(23), float(0.6), vec2(0)))
  const patches = rough(p.div(31)).mul(0.5).add(0.5)
  // Photo textures carry the detail; the tint carries the art direction.
  const lum = (t: any) => t.rgb.dot(vec3(0.3, 0.55, 0.15))
  const detail = lum(near).mul(0.65).add(lum(far).mul(0.6)).mul(2.1)
  let ground: any = mix(color(b.tint), color(b.tint2), patches)
    .mul(detail)
    .mul(0.62 * (b.gain ?? 1))
  // From afar small stones would show as a pattern. A larger copy, turned a little, takes their place there.
  const stones = texture(tiled('rock', true), p.div(7).add(vec2(positionWorld.y.mul(0.11), 0)))
  const cliffs = texture(tiled('rock', true), rotateUV(p.div(83), float(0.6), vec2(0)).add(positionWorld.y.div(190)))
  const away = positionWorld.sub(cameraPosition).length()
  const rock = mix(stones.rgb, cliffs.rgb, away.smoothstep(40, 170)).mul(color(b.rock)).mul(1.25)
  const steep = normalWorldGeometry.y.oneMinus().smoothstep(0.16, 0.34)
  if (realm.terrain.water > -50) {
    // Beaches where the land meets the water.
    const sand = texture(tiled('sand', true), p.div(6)).rgb.mul(color(0xffe2b4)).mul(1.35)
    const beach = positionWorld.y.sub(realm.terrain.water).add(patches.mul(0.8)).smoothstep(0.7, 1.9).oneMinus()
    ground = mix(ground, sand, beach)
    ground = ground.mul(positionWorld.y.sub(realm.terrain.water).smoothstep(-6, 0.15).mul(0.6).add(0.4))
  }
  if (realm.terrain.biome === 'neon') {
    const g = p.div(4).fract().sub(0.5).abs()
    const line = g.x.max(g.y).smoothstep(0.485, 0.5)
    m.emissiveNode = color(0x7b3cff).mul(line).mul(1.6)
  }
  const wide = rough(p.div(160)).mul(0.16).add(1)
  const half = realm.terrain.size / 2
  /** 1 where the city or its tarmac has ended and dry grass begins. */
  let past: any
  let lamplight: any
  const lawn = () =>
    lum(texture(tiled('grass', true), p.div(6)))
      .mul(mix(color(0x8f9a58), color(0xb7ab74), patches))
      .mul(1.5)
  if (realm.city?.blocks) {
    const edge = spanOf(realm.city) / 2
    past = p.x
      .abs()
      .max(p.y.abs())
      .add(patches.mul(3))
      .smoothstep(edge + 1, edge + 4)
    const street = streets(realm.city, ground, p, night)
    ground = mix(street.color, lawn(), past)
    lamplight = street.light
  } else if (b === biomes.city && half > realm.terrain.flat + 15) {
    past = p
      .length()
      .add(patches.mul(14))
      .smoothstep(realm.terrain.flat - 6, realm.terrain.flat + 5)
    ground = mix(ground, lawn(), past)
  }
  // Bare peaks with snow on top.
  const peak = positionWorld.y.add(patches.mul(30)).smoothstep(150, 200)
  const all = mix(
    mix(ground, rock, steep.max(positionWorld.y.smoothstep(55, 120).mul(0.85))),
    vec3(0.86, 0.9, 0.96),
    peak.mul(steep.mul(0.6).oneMinus()),
  )
  const flat = normalWorldGeometry.y.smoothstep(0.985, 0.998)
  const white = air.white.mul(normalWorldGeometry.y.smoothstep(0.6, 0.85)).mul(patches.mul(0.5).add(0.6)).clamp(0, 0.95)
  let pool: any
  if (b !== biomes.neon) {
    // Rain darkens the ground, then puddles spread from the low spots.
    const city = b === biomes.city
    const still = rough(p.div(5.5)).add(rough(p.div(1.7)).mul(0.35))
    const start = air.wet
      .oneMinus()
      .mul(0.75)
      .add(city ? 0.05 : 0.3)
    pool = still.smoothstep(start, start.add(0.32)).mul(flat).mul(air.wet.smoothstep(0, 0.2))
    pool = pool.mul(away.smoothstep(50, 190).mul(0.85).oneMinus())
    if (past) pool = pool.mul(past.oneMinus())
    // Through shallow water you would see puddles on its bed.
    if (realm.terrain.water > -50) pool = pool.mul(positionWorld.y.step(realm.terrain.water))
    const dry = float(city ? 0.88 : 0.95)
    m.roughnessNode = mix(mix(dry, float(city ? 0.5 : 0.7), air.wet), float(0.06), pool)
    m.colorNode = mix(
      all
        .mul(wide)
        .mul(city ? air.wet.oneMinus().mul(0.4).add(1) : float(1))
        .mul(air.wet.mul(0.32).oneMinus())
        .mul(mix(float(1), float(0.5), pool)),
      vec3(0.86, 0.9, 0.95),
      white,
    )
    if (lamplight) m.emissiveNode = (m.colorNode as any).mul(lamplight).mul(air.wet.mul(0.5).add(1))
    matte(m, mix(air.wet.mul(0.4).add(0.12), float(1), pool))
  } else m.colorNode = all
  if (q.detail) {
    const bumps: any = normalMap(
      texture(tiled(`${b.ground}_n`), p.div(5)),
      (pool ? vec2(pool.oneMinus().mul(0.9)) : vec2(0.9)) as any,
    )
    m.normalNode = bumps
    if (pool) {
      // Rings where drops land in the puddles.
      const rings = (scale: number, shift: number) => {
        const at: any = p.mul(scale).add(shift),
          c = at.floor(),
          f = at.fract().sub(0.5)
        const age = time
          .mul(1.4)
          .add(hash(c.x.add(c.y.mul(57)).add(3000)))
          .fract()
        const r = f.length(),
          edge = r.sub(age.mul(0.45))
        return f
          .div(r.add(0.01))
          .mul(sin(edge.mul(55)))
          .mul(edge.abs().smoothstep(0, 0.09).oneMinus())
          .mul(age.oneMinus())
      }
      const push: any = rings(2.3, 0).add(rings(3.1, 0.37)).mul(pool).mul(air.rain).mul(0.3)
      m.normalNode = bumps.add((cameraViewMatrix as any).mul(vec4(push.x, 0, push.y, 0)).xyz).normalize()
    }
  }
  return m
}

/** The realm's own ground in squares, so the graphics card only draws the part you can see. */
function tiles(realm: RealmFile, heights: Float32Array, material: THREE.Material) {
  const n = Math.round(Math.sqrt(heights.length))
  const size = realm.terrain.size
  const step = size / (n - 1)
  const h = (x: number, z: number) =>
    heights[THREE.MathUtils.clamp(z, 0, n - 1) * n + THREE.MathUtils.clamp(x, 0, n - 1)]
  const out: THREE.Mesh[] = []
  const level = heights.every(v => v === 0)
  const across = level ? 1 : Math.max(1, Math.round((n - 1) / 32))
  const per = Math.ceil((n - 1) / across)
  for (let tz = 0; tz < across; tz++) {
    for (let tx = 0; tx < across; tx++) {
      const x0 = tx * per,
        z0 = tz * per
      const x1 = Math.min(n - 1, x0 + per),
        z1 = Math.min(n - 1, z0 + per)
      const w = x1 - x0 + 1
      const pos: number[] = [],
        nor: number[] = [],
        tan: number[] = [],
        uvs: number[] = [],
        idx: number[] = []
      const v = new THREE.Vector3()
      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) {
          pos.push(x * step - size / 2, h(x, z), z * step - size / 2)
          v.set(h(x - 1, z) - h(x + 1, z), 2 * step, h(x, z - 1) - h(x, z + 1)).normalize()
          nor.push(v.x, v.y, v.z)
          tan.push(1, 0, 0, 1)
          uvs.push(x / (n - 1), z / (n - 1))
        }
      }
      if (level) {
        // Level ground needs no more than its corners.
        const last = (z1 - z0) * w
        idx.push(0, last, w - 1, w - 1, last, last + w - 1)
      } else
        for (let z = 0; z < z1 - z0; z++) {
          for (let x = 0; x < w - 1; x++) {
            const a = z * w + x
            idx.push(a, a + w, a + 1, a + 1, a + w, a + w + 1)
          }
        }
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
      g.setAttribute('tangent', new THREE.Float32BufferAttribute(tan, 4))
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
      g.setIndex(idx)
      const mesh = new THREE.Mesh(g, material)
      mesh.receiveShadow = true
      out.push(mesh)
    }
  }
  return out
}

/** Heights as a texture, so shaders can tell where the ground is. */
export function heightMap(heights: Float32Array) {
  const n = Math.round(Math.sqrt(heights.length))
  const half = new Uint16Array(heights.length)
  for (let i = 0; i < half.length; i++) half[i] = THREE.DataUtils.toHalfFloat(heights[i])
  const t = new THREE.DataTexture(half, n, n, THREE.RedFormat, THREE.HalfFloatType)
  t.minFilter = t.magFilter = THREE.LinearFilter
  t.needsUpdate = true
  return t
}
