/**
 * Trees at three levels of detail: every leaf card near you, a tenth of them
 * further off, and one picture in the distance. Made by tools/trees.mjs.
 */

import {
  attribute,
  cameraPosition,
  mix,
  normalGeometry,
  positionGeometry,
  positionLocal,
  sin,
  texture,
  time,
  transformNormalToView,
  uv,
  varying,
  vec3,
} from 'three/tsl'
import * as THREE from 'three/webgpu'
import { roomFor } from './batch.ts'
import { drop } from './drop.ts'
import { gltf } from './gltf.ts'
import { matte } from './matte.ts'
import type { Quality } from './quality.ts'
import { air } from './weather.ts'

export type Species = 'oak' | 'ash' | 'aspen' | 'pine'
export interface Tree {
  id: string
  kind: Species
  x: number
  y: number
  z: number
  turn: number
  height: number
  tint: THREE.Color
}

let shapes: Promise<Map<string, THREE.BufferGeometry>> | undefined
const load = () =>
  (shapes ??= gltf
    .loadAsync('models/trees.glb')
    .then(g => {
      const out = new Map<string, THREE.BufferGeometry>()
      g.scene.updateMatrixWorld(true)
      g.scene.traverse(o => {
        const m = o as THREE.Mesh
        if (!m.isMesh) return
        // Undo the packing, so sizes are plain 0 to 1.
        const geo = m.geometry.clone()
        const p = geo.attributes.position,
          v = new THREE.Vector3(),
          flat = new Float32Array(p.count * 3)
        for (let i = 0; i < p.count; i++)
          v.fromBufferAttribute(p, i)
            .applyMatrix4(m.matrixWorld)
            .toArray(flat, i * 3)
        geo.setAttribute('position', new THREE.BufferAttribute(flat, 3))
        out.set(m.name, geo)
      })
      return out
    })
    .catch(e => {
      shapes = undefined // the next tree tries again
      throw e
    }))

const images = new THREE.TextureLoader()
const picture = (name: string) => {
  const t = images.load(`textures/tree_${name}.webp`)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

const cache = new Map<string, THREE.MeshStandardNodeMaterial>()
function material(kind: Species, part: 'bark' | 'leaf' | 'card') {
  const key = `${kind}|${part}`
  let m = cache.get(key)
  if (m) return m
  m = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 })
  const map = picture(`${kind}_${part}`)
  if (part === 'bark') {
    map.wrapS = map.wrapT = THREE.RepeatWrapping
    m.colorNode = texture(map).rgb.mul(air.wet.mul(0.4).oneMinus())
  } else if (part === 'leaf') {
    const t = texture(map)
    m.side = THREE.DoubleSide
    m.alphaTest = 0.4
    m.opacityNode = t.a
    ;(m as any).maskShadowNode = t.a.greaterThan(0.4)
    const snowy: any = normalGeometry.y.smoothstep(0.1, 0.8).mul(air.white).mul(0.85)
    m.colorNode = mix((t.rgb as any).mul(attribute('color', 'vec3')).mul(1.05), vec3(0.8), snowy)
    m.normalNode = transformNormalToView(normalGeometry)
    // The whole crown leans with the wind and every twig trembles.
    const p: any = positionLocal,
      up: any = positionGeometry.y
    const lean: any = sin(time.mul(1.1).add(p.x.mul(0.21)).add(p.z.mul(0.17)))
      .mul(0.5)
      .add(0.6)
      .mul(air.wind)
      .mul(up)
      .mul(0.28)
    const shake: any = sin(time.mul(5.5).add(p.x.mul(3.1)).add(p.y.mul(4.3)).add(p.z.mul(2.7))).mul(
      air.wind.mul(0.05).add(0.008),
    )
    m.positionNode = p.add((vec3 as any)(lean.add(shake), shake.mul(0.6), lean.mul(0.5).sub(shake)))
  } else {
    const at: any = attribute('place', 'vec4')
    const to = vec3(cameraPosition.x.sub(at.x), 0, cameraPosition.z.sub(at.z)).normalize()
    const right = (vec3 as any)(to.z, 0, to.x.negate())
    const p = positionGeometry
    m.positionNode = (at.xyz as any).add(right.mul(p.x.mul(at.w))).add((vec3 as any)(0, p.y.mul(at.w), 0))
    const t = texture(map)
    m.alphaTest = 0.35
    m.opacityNode = t.a
    const snowy: any = uv().y.smoothstep(0.2, 1).mul(air.white).mul(0.7)
    m.colorNode = mix((t.rgb as any).mul(attribute('hue', 'vec3')).mul(1.1), vec3(0.8), snowy)
    // Rounded light, as if the picture had depth.
    m.normalNode = transformNormalToView(
      (varying as any)(
        right
          .mul(p.x.mul(1.6))
          .add(to.mul(0.55))
          .add(vec3(0, p.y.sub(0.35), 0)),
      ).normalize(),
    )
  }
  matte(m)
  cache.set(key, m)
  return m
}

const PARTS = [
  ['bark', 'bark'],
  ['leaves', 'leaf'],
] as const

class Kind {
  near: THREE.InstancedMesh[] = []
  mid: THREE.InstancedMesh[] = []
  cards?: THREE.Mesh
  trees: Tree[] = []
  room = 0
}

export class Trees {
  group = new THREE.Group()
  private kinds = new Map<Species, Kind>()
  private byId = new Map<string, Tree>()
  private shapes?: Map<string, THREE.BufferGeometry>
  private loading = false
  private reach: [number, number]
  private last = new THREE.Vector3(1e9, 0, 0)
  private dirty = true
  private gone = false

  constructor(q: Quality) {
    this.reach = q.name === 'high' ? [42, 120] : q.name === 'medium' ? [15, 50] : [0, 24]
  }

  add(t: Tree) {
    let k = this.kinds.get(t.kind)
    if (!k) {
      k = new Kind()
      this.kinds.set(t.kind, k)
    }
    k.trees.push(t)
    if (t.id) this.byId.set(t.id, t)
    this.dirty = true
    if (!this.shapes && !this.loading) void this.fetch()
  }
  private async fetch() {
    this.loading = true
    try {
      this.shapes = await load()
      this.dirty = true
    } catch {
      console.warn('trees did not load')
    }
    this.loading = false
  }
  remove(id: string) {
    const t = this.byId.get(id)
    if (!t) return
    this.byId.delete(id)
    const list = this.kinds.get(t.kind)!.trees
    list.splice(list.indexOf(t), 1)
    this.dirty = true
  }

  private build(name: Species, k: Kind) {
    this.drop(k)
    k.room = roomFor(k.trees.length)
    const make = (part: string, mat: 'bark' | 'leaf') => {
      const m = new THREE.InstancedMesh(
        this.shapes!.get(`${name}_${part}`)!,
        material(name, mat),
        Math.min(k.room, 400),
      )
      m.setColorAt(0, new THREE.Color())
      m.frustumCulled = false
      m.castShadow = m.receiveShadow = true
      m.count = 0
      this.group.add(m)
      return m
    }
    k.near = PARTS.map(([p, m]) => make(p, m))
    k.mid = PARTS.map(([p, m]) => make(`${p}_mid`, m))
    const g = new THREE.InstancedBufferGeometry()
    const quad = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0)
    g.setIndex(quad.index)
    for (const n of ['position', 'normal', 'uv']) g.setAttribute(n, quad.attributes[n])
    g.setAttribute('place', new THREE.InstancedBufferAttribute(new Float32Array(k.room * 4), 4))
    g.setAttribute('hue', new THREE.InstancedBufferAttribute(new Float32Array(k.room * 3), 3))
    g.instanceCount = 0
    k.cards = new THREE.Mesh(g, material(name, 'card'))
    k.cards.frustumCulled = false
    this.group.add(k.cards)
  }
  private drop(k: Kind) {
    for (const m of [...k.near, ...k.mid]) drop(m)
    if (k.cards) {
      drop(k.cards)
      k.cards.geometry.dispose()
    }
  }

  private m = new THREE.Matrix4()
  private q = new THREE.Quaternion()
  private p = new THREE.Vector3()
  private s = new THREE.Vector3()
  /** Sort trees into near, middle and far whenever you have moved a little. */
  update(eye: THREE.Vector3) {
    if (!this.shapes || this.gone || (!this.dirty && this.last.distanceToSquared(eye) < 4)) return
    const fresh = this.dirty
    this.dirty = false
    this.last.copy(eye)
    const [a, b] = this.reach.map(r => r * r)
    for (const [name, k] of this.kinds) {
      if (fresh && k.trees.length > k.room) this.build(name, k)
      if (!k.cards) continue
      const g = k.cards.geometry as THREE.InstancedBufferGeometry
      const place = g.attributes.place as THREE.BufferAttribute,
        hue = g.attributes.hue as THREE.BufferAttribute
      let n = 0,
        mid = 0,
        far = 0
      for (const t of k.trees) {
        const d = (t.x - eye.x) ** 2 + (t.z - eye.z) ** 2
        const set = d < a && n < 400 ? k.near : d < b && mid < 400 ? k.mid : undefined
        if (!set) {
          place.setXYZW(far, t.x, t.y, t.z, t.height)
          hue.setXYZ(far++, t.tint.r, t.tint.g, t.tint.b)
          continue
        }
        const i = set === k.near ? n++ : mid++
        this.m.compose(
          this.p.set(t.x, t.y, t.z),
          this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, t.turn),
          this.s.setScalar(t.height),
        )
        for (const m of set) {
          m.setMatrixAt(i, this.m)
          m.setColorAt(i, t.tint)
        }
      }
      for (const [set, c] of [
        [k.near, n],
        [k.mid, mid],
      ] as const)
        for (const m of set) {
          m.count = c
          m.visible = c > 0
          m.instanceMatrix.needsUpdate = true
          m.instanceColor!.needsUpdate = true
        }
      g.instanceCount = far
      k.cards.visible = far > 0
      place.needsUpdate = hue.needsUpdate = true
    }
  }

  /** For the build tool: which tree does this ray hit? */
  pick(ray: THREE.Ray, max: number) {
    const box = new THREE.Box3(),
      hit = new THREE.Vector3()
    let best: { id: string; distance: number } | undefined
    for (const t of this.byId.values()) {
      for (const [w, lo, hi] of [
        [0.05, 0, 0.5],
        [0.24, 0.35, 0.95],
      ]) {
        box.min.set(t.x - w * t.height, t.y + lo * t.height, t.z - w * t.height)
        box.max.set(t.x + w * t.height, t.y + hi * t.height, t.z + w * t.height)
        const d = ray.intersectBox(box, hit)?.distanceTo(ray.origin)
        if (d !== undefined && d < max && (!best || d < best.distance)) best = { id: t.id, distance: d }
      }
    }
    return best
  }

  dispose() {
    this.gone = true
    for (const k of this.kinds.values()) this.drop(k)
  }
}
