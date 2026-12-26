/** Everything past the edge of the playable land: hills, mountains, islands, a skyline. */

import { attribute, color, float, hash, mix, normalWorldGeometry, positionWorld, vec2, vec3 } from 'three/tsl'
import * as THREE from 'three/webgpu'
import { lookup } from './lookup.ts'
import type { Quality } from './quality.ts'
import type { Species } from './trees.ts'
import type { RealmFile } from './types.ts'

const REACH = 1500 // metres from the centre to the last hills

const rand = (x: number, z: number, seed: number) => {
  let h = Math.imul(x | 0, 0x9e3779b1) ^ Math.imul(z | 0, 0x85ebca77) ^ seed
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d)
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39)
  return ((h ^ (h >>> 15)) >>> 0) / 4294967295
}
function noise(x: number, z: number, seed: number) {
  const ix = Math.floor(x),
    iz = Math.floor(z),
    s = (t: number) => t * t * (3 - 2 * t)
  const fx = s(x - ix),
    fz = s(z - iz),
    mix = (a: number, b: number, t: number) => a + (b - a) * t
  return mix(
    mix(rand(ix, iz, seed), rand(ix + 1, iz, seed), fx),
    mix(rand(ix, iz + 1, seed), rand(ix + 1, iz + 1, seed), fx),
    fz,
  )
}
function layers(x: number, z: number, seed: number, n: number, ridge = false) {
  let sum = 0,
    amp = 1,
    total = 0
  for (let i = 0; i < n; i++) {
    const v = noise(x, z, seed + i * 101)
    sum += (ridge ? 1 - Math.sqrt((v * 2 - 1) ** 2 + 0.006) : v) * amp
    total += amp
    amp *= 0.48
    x = x * 2.07 + 13.1
    z = z * 2.07 - 7.7
  }
  return sum / total
}
const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** Height out there; `edge` is the height where the land you can walk on ends. */
export function beyond(realm: RealmFile, x: number, z: number, edge: number) {
  const { biome, size, seed } = realm.terrain
  const d = Math.max(Math.abs(x), Math.abs(z)) - size / 2
  const keep = edge * Math.exp(-Math.max(0, d) / 70)
  const hills = (every: number, high: number) => (layers(x / every, z / every, seed + 5, 4) - 0.35) * high
  const peaks = (every: number, high: number, from: number, to: number) =>
    layers(x / every, z / every, seed + 77, 4, true) ** 1.35 * high * smooth(from, to, d)
  switch (biome) {
    case 'island': {
      const isle = smooth(0.56, 0.8, layers(x / 260, z / 260, seed + 9, 3)) * smooth(140, 420, d)
      return Math.min(keep, 0) - 14 * smooth(0, 60, d) + isle * (40 + 110 * layers(x / 110, z / 110, seed + 3, 4, true))
    }
    case 'desert':
      return keep + hills(150, 26) * smooth(0, 120, d) + Math.min(95, peaks(430, 330, 260, 700))
    case 'snow':
      return keep + hills(140, 50) * smooth(0, 100, d) + peaks(460, 520, 60, 640)
    case 'city':
      return keep + hills(240, 16) * smooth(20, 300, d) + peaks(520, 400, 520, 1150)
    case 'neon':
      return keep - 0.5 * smooth(0, 20, d)
    default:
      return keep + hills(170, 34) * smooth(0, 120, d) + peaks(500, 430, 260, 900)
  }
}

/** Rings of land that start exactly on the last row of the playable ground. */
export function land(realm: RealmFile, heights: Float32Array, material: THREE.Material) {
  const n = Math.round(Math.sqrt(heights.length)),
    half = realm.terrain.size / 2,
    last = n - 1
  const rim: [number, number, number][] = []
  const put = (ix: number, iz: number) =>
    rim.push([(ix / last - 0.5) * 2 * half, (iz / last - 0.5) * 2 * half, heights[iz * n + ix]])
  for (let i = 0; i < last; i++) put(i, 0)
  for (let i = 0; i < last; i++) put(last, i)
  for (let i = last; i > 0; i--) put(i, last)
  for (let i = last; i > 0; i--) put(0, i)
  const rings = 60,
    m = rim.length
  const pos: number[] = [],
    tan: number[] = [],
    uv: number[] = [],
    idx: number[] = []
  for (let r = 0; r <= rings; r++) {
    const k = (REACH / half) ** (r / rings)
    for (const [x, z, y] of rim) {
      pos.push(x * k, r ? beyond(realm, x * k, z * k, y) : y, z * k)
      tan.push(1, 0, 0, 1)
      uv.push(0, 0)
    }
  }
  for (let r = 0; r < rings; r++)
    for (let i = 0; i < m; i++) {
      const a = r * m + i,
        b = r * m + ((i + 1) % m),
        c = a + m,
        d = b + m
      idx.push(a, b, c, b, d, c)
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('tangent', new THREE.Float32BufferAttribute(tan, 4))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  const mesh = new THREE.Mesh(g, material)
  mesh.frustumCulled = false
  return mesh
}

export interface Spot {
  kind: Species
  x: number
  y: number
  z: number
  height: number
}

/** Woods on the hills. Only pictures of trees, two triangles each. */
export function woods(realm: RealmFile, heights: Float32Array, q: Quality): Spot[] {
  const { biome, size, seed, water } = realm.terrain
  const kinds: Record<string, Species[]> = {
    meadow: ['oak', 'ash', 'ash', 'pine'],
    city: ['ash', 'oak', 'ash'],
    snow: ['pine'],
    island: ['ash', 'oak'],
  }
  const list = lookup(kinds, biome)
  if (!list) return []
  const want = { high: 3200, medium: 1300, low: 450 }[q.name],
    out: Spot[] = []
  const n = Math.round(Math.sqrt(heights.length)),
    half = size / 2
  const rim = (x: number, z: number) => {
    const k = half / Math.max(Math.abs(x), Math.abs(z)),
      at = (v: number) => Math.round(((v * k) / size + 0.5) * (n - 1))
    return heights[at(z) * n + at(x)]
  }
  for (let i = 0; out.length < want && i < want * 8; i++) {
    const a = rand(i, 1, seed) * Math.PI * 2,
      r = half + 6 + rand(i, 2, seed) ** 1.5 * 620
    const c = Math.cos(a),
      s = Math.sin(a),
      k = 1 / Math.max(Math.abs(c), Math.abs(s))
    const x = c * r * k,
      z = s * r * k
    if (noise(x / 75, z / 75, seed + 31) < 0.47) continue // clearings
    const e = rim(x, z),
      y = beyond(realm, x, z, e)
    const steep = Math.abs(beyond(realm, x + 4, z, e) - y) + Math.abs(beyond(realm, x, z + 4, e) - y)
    if (steep > 4.5 || y > 120 || (water > -50 && y < water + 1.5)) continue
    out.push({ kind: list[i % list.length], x, y: y - 0.3, z, height: 7 + rand(i, 3, seed) * 8 })
  }
  return out
}

/** A city on the horizon. Windows are painted by the shader. */
export function skyline(realm: RealmFile, heights: Float32Array, q: Quality, night: number) {
  const { biome, size, seed } = realm.terrain,
    neon = biome === 'neon'
  const count = q.name === 'high' ? 420 : q.name === 'medium' ? 260 : 120
  const g = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0.1 })
  const n = normalWorldGeometry,
    p = positionWorld
  const wall = n.y.abs().step(0.5).oneMinus()
  const id: any = attribute('shade', 'float')
  const along = mix(p.x, p.z, n.x.abs().step(0.5))
  const cell = vec2(along.div(3.4), p.y.div(3.7)).add(id.mul(17))
  const f = cell.fract(),
    c = cell.floor()
  const inX = f.x.smoothstep(0.12, 0.2).mul(f.x.smoothstep(0.8, 0.88).oneMinus())
  const pane = inX.mul(f.y.smoothstep(0.2, 0.28).mul(f.y.smoothstep(0.82, 0.9).oneMinus()))
  // Panes smaller than a pixel would flicker, so they melt into an average.
  const near = p.length().smoothstep(600, 1300).oneMinus()
  const glass = mix(float(0.46), pane, near).mul(wall)
  const base = mix(
    mix(color(0xa89a88), color(0x6f7884), id.mul(3.1).fract().step(0.5)),
    color(0x8a5a48),
    id.mul(11.3).fract().step(0.82),
  ).mul(id.mul(5.3).fract().mul(0.5).add(0.6))
  m.colorNode = mix(base, vec3(0.045, 0.07, 0.1), glass.mul(0.88))
  m.roughnessNode = mix(float(0.9), float(0.22), glass)
  if (night > 0) {
    const lit = hash(c.x.add(c.y.mul(131)).add(id.mul(977))).step(0.7)
    const hue = neon
      ? mix(color(0xff4fd8), color(0x4fd8ff), id.mul(7).fract().step(0.5))
      : mix(color(0xffb566), color(0xdfe8ff), id.mul(9).fract().step(0.75))
    m.emissiveNode = hue
      .mul(glass)
      .mul(mix(float(0.3), lit, near))
      .mul(night * (neon ? 1.3 : 0.75))
  }
  const mesh = new THREE.InstancedMesh(g, m, count)
  const shade = new Float32Array(count),
    t = new THREE.Matrix4(),
    half = size / 2
  const edge = heights.reduce((a, b) => a + b, 0) / heights.length || 0
  const centres = [
    [-0.75, 1],
    [0.55, 0.8],
    [2.6, 0.7],
    [3.9, 0.5],
  ]
  for (let i = 0; i < count; i++) {
    const [a0, tall] = centres[Math.floor(rand(i, 4, seed) ** 1.5 * centres.length)]
    const off = rand(i, 5, seed) + rand(i, 6, seed) - 1,
      a = a0 + off * 0.75
    const r = Math.max(half * 1.5 + 60, half + 220) + rand(i, 7, seed) * 460
    // Angle 0 is straight ahead of a player who has just arrived.
    const x = Math.sin(a) * r * 1.1,
      z = -Math.cos(a) * r * 1.1
    const middle = Math.exp(-((off * 2.6) ** 2)),
      high = (12 + rand(i, 8, seed) * 26 + middle * rand(i, 9, seed) ** 1.6 * 130 * tall) * (neon ? 1.2 : 1)
    const w = 13 + rand(i, 10, seed) * 17,
      d = 13 + rand(i, 11, seed) * 17
    t.makeScale(w, high + 8, d).setPosition(x, beyond(realm, x, z, edge) - 6, z)
    mesh.setMatrixAt(i, t)
    shade[i] = rand(i, 12, seed)
  }
  g.setAttribute('shade', new THREE.InstancedBufferAttribute(shade, 1))
  mesh.frustumCulled = false
  return mesh
}
