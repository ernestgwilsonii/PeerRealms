/** Grass that grows around you, wherever the ground is level, dry and free. */
import {
  attribute,
  color,
  Fn,
  hash,
  instanceIndex,
  mix,
  mod,
  mx_noise_float,
  positionLocal,
  rotateUV,
  sin,
  texture,
  time,
  transformNormalToView,
  uniform,
  varying,
  vec2,
  vec3,
} from 'three/tsl'
import * as THREE from 'three/webgpu'
import type { Biome } from './biomes.ts'
import { matte } from './matte.ts'
import type { Quality } from './quality.ts'
import type { RealmFile, Thing } from './types.ts'

/** One tuft: a few blades in a fan, each a tapering strip. */
function tuft(blades: number) {
  const pos: number[] = [],
    up: number[] = [],
    idx: number[] = []
  for (let b = 0; b < blades; b++) {
    const a = (b / blades) * Math.PI * 2 + 0.4,
      lean = 0.16
    const cx = Math.cos(a) * 0.09,
      cz = Math.sin(a) * 0.09
    const dx = -Math.sin(a) * 0.024,
      dz = Math.cos(a) * 0.024
    const base = pos.length / 3
    for (const [t, w] of [
      [0, 1],
      [0.55, 0.75],
    ] as const) {
      const ox = cx + Math.cos(a) * lean * t * t,
        oz = cz + Math.sin(a) * lean * t * t
      pos.push(ox - dx * w, t, oz - dz * w, ox + dx * w, t, oz + dz * w)
      up.push(t, t)
    }
    pos.push(cx + Math.cos(a) * lean, 1, cz + Math.sin(a) * lean)
    up.push(1)
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2, base + 2, base + 3, base + 4)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('up', new THREE.Float32BufferAttribute(up, 1))
  g.setIndex(idx)
  return g
}

export class Grass {
  mesh: THREE.Mesh
  private size: number
  /** Seen from above, white where nothing grows. */
  private bare: THREE.CanvasTexture<HTMLCanvasElement>
  private center = uniform(new THREE.Vector3())

  /** `map` holds the heights of the ground. */
  constructor(realm: RealmFile, map: THREE.DataTexture, q: Quality, biome: Biome) {
    this.size = realm.terrain.size
    const c = document.createElement('canvas')
    c.width = c.height = q.name === 'high' ? 1024 : 512
    this.bare = new THREE.CanvasTexture(c)
    this.bare.flipY = false
    this.mesh = new THREE.Mesh(tuft(q.name === 'high' ? 4 : 3), this.material(realm, map, q, biome))
    this.mesh.count = q.grass
    this.mesh.frustumCulled = false
    this.mesh.receiveShadow = q.detail
  }

  private material(realm: RealmFile, map: THREE.DataTexture, q: Quality, biome: Biome) {
    const n = map.image.width
    const size = this.size
    const R = q.grassRadius
    const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.85, metalness: 0 })
    const tip = attribute('up', 'float')
    const seed = instanceIndex.toFloat()
    const place = vec2(hash(seed), hash(seed.add(9173))).mul(2 * R)
    // Tufts live on an endless grid that slides with the player.
    const xz = mod(place.sub(this.center.xz), 2 * R)
      .add(this.center.xz)
      .sub(R)
    const uvAt = (q: any) =>
      q
        .div(size)
        .add(0.5)
        .mul((n - 1) / n)
        .add(0.5 / n)
    const heightAt = (q: any) => (texture(map, uvAt(q)) as any).level(0).r
    const y = heightAt(xz)
    const slope = heightAt(xz.add(vec2(1, 0)))
      .sub(y)
      .abs()
      .add(
        heightAt(xz.add(vec2(0, 1)))
          .sub(y)
          .abs(),
      )
    const dist = xz.sub(this.center.xz).length()
    const clumps: any = mx_noise_float(xz.div(7)).mul(0.5).add(0.5)
    const inside = xz.x
      .abs()
      .max(xz.y.abs())
      .step(size / 2 - 1)
      .oneMinus()
    const grow = dist
      .smoothstep(R * 0.6, R)
      .oneMinus()
      .mul(slope.smoothstep(0.45, 0.8).oneMinus())
      .mul(y.smoothstep(realm.terrain.water + 1.3, realm.terrain.water + 2.1))
      .mul(clumps.smoothstep(0.2, 0.6).mul(0.75).add(0.25))
      .mul(inside)
      .mul((texture(this.bare, xz.div(size).add(0.5)) as any).level(0).r.oneMinus())
    const tall = hash(seed.add(77)).mul(0.32).add(0.2).mul(grow)
    m.positionNode = Fn(() => {
      const turn = hash(seed.add(31)).mul(6.283)
      const wind = (mx_noise_float((vec3 as any)(xz.div(9), time.mul(0.6))) as any)
        .mul(0.5)
        .add(sin(time.mul(2.4).add(seed)).mul(0.06))
      const local = rotateUV(positionLocal.xz, turn, vec2(0)).mul(grow.sqrt().mul(1.5))
      const bend = tip.mul(tip).mul(tall).mul(wind)
      return (vec3 as any)(
        xz.x.add(local.x).add(bend),
        y.add(tip.mul(tall)).sub(0.02),
        xz.y.add(local.y).add(bend.mul(0.6)),
      )
    })()
    // Lit like the ground beneath it, which hides each blade's own shading.
    m.normalNode = transformNormalToView(vec3(0, 1, 0))
    const [dark, light] = biome.grass!
    const shade = varying(clumps)
    m.colorNode = mix(color(dark), mix(color(light), color(biome.tint2).mul(0.62), shade as any), tip.pow(1.3)).mul(
      tip.mul(0.6).add(0.4),
    )
    matte(m)
    return m
  }

  follow(p: THREE.Vector3) {
    this.center.value.copy(p)
  }

  /** Keeps grass off the footprint of every floor, wall and path. */
  clear(things: Iterable<Thing>, groundAt: (x: number, z: number) => number) {
    const c = this.bare.image
    const g = c.getContext('2d')!
    const k = c.width / this.size
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.fillStyle = '#000'
    g.fillRect(0, 0, c.width, c.height)
    g.fillStyle = '#fff'
    for (const t of things) {
      if (!['box', 'cylinder', 'ramp', 'bounce', 'peergate', 'rock', 'sphere'].includes(t.kind)) continue
      const [w, h, d] = t.size ?? [1, 1, 1]
      const foot = t.pos[1] - (t.kind === 'peergate' ? 0 : h / 2)
      if (foot > groundAt(t.pos[0], t.pos[2]) + 0.4) continue
      g.setTransform(k, 0, 0, k, c.width / 2 + t.pos[0] * k, c.height / 2 + t.pos[2] * k)
      g.rotate((-(t.rot?.[1] ?? 0) * Math.PI) / 180)
      if (t.kind === 'peergate') {
        g.beginPath()
        g.arc(0, 0, w * 0.6, 0, 7)
        g.fill()
      } else if (['cylinder', 'bounce', 'rock', 'sphere'].includes(t.kind)) {
        g.beginPath()
        g.ellipse(0, 0, w / 2, (t.kind === 'rock' ? d : w) / 2, 0, 0, 7)
        g.fill()
      } else g.fillRect(-w / 2, -d / 2, w, d)
    }
    this.bare.needsUpdate = true
  }

  dispose() {
    this.bare.dispose()
  }
}
