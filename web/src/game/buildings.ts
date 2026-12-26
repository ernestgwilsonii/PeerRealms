/**
 * Every building of a city in one draw call. The walls are plain boxes; windows,
 * rooms behind the glass, shops and their signs are worked out in the shader.
 */

import * as tsl from 'three/tsl'
import * as THREE from 'three/webgpu'
import { drop } from './drop.ts'
import { lookup } from './lookup.ts'
import type { Quality } from './quality.ts'
import { tiled } from './textures.ts'
import type { Thing } from './types.ts'
import { air } from './weather.ts'

// The shader below mixes numbers and vectors freely; its types would only be in the way.
const {
  attribute,
  cameraPosition,
  color,
  float,
  fwidth,
  hash,
  mix,
  positionWorld,
  step,
  texture,
  transformNormalToView,
  uniform,
  varying,
  vec2,
  vec3,
} = tsl as any

const STREET = 4.6 // height of the shop floor
const FLOOR = 3.4
/** The first seven have shelves full of things to sell. */
const NAMES = [
  'BAKERY',
  'BOOKS',
  'PHARMACY',
  'DELI',
  'MARKET',
  'RECORDS',
  'FLOWERS',
  'CAFÉ',
  'PIZZA',
  'BANK',
  'TAILOR',
  'NOODLES',
  'CINEMA',
  'BARBER',
  'HOTEL',
  'GALLERY',
]
const styles: Record<string, number> = { brick: 0, concrete: 1, stone: 1, plaster: 1, glass: 2 }

/** Corners are fractions of the building's size; `off` is added in metres. */
function shell() {
  const pos: number[] = [],
    off: number[] = [],
    nor: number[] = [],
    part: number[] = []
  type V = [number, number, number]
  const quad = (kind: number, n: V, ...c: [V, V][]) => {
    for (const i of [0, 1, 2, 0, 2, 3]) {
      pos.push(...c[i][0])
      off.push(...c[i][1])
      nor.push(...n)
      part.push(kind)
    }
  }
  /** Four sides around the building between two heights, pushed out by a and b. */
  const ring = (kind: number, y0: number, o0: number, a: number, y1: number, o1: number, b: number, inward = false) => {
    for (let k = 0; k < 4; k++) {
      const t = (k * Math.PI) / 2,
        s = Math.round(Math.sin(t)),
        c = Math.round(Math.cos(t))
      const at = (u: number, y: number, oy: number, out: number): [V, V] => [
        [(c * u + s) / 2, y, (-s * u + c) / 2],
        [(c * u + s) * out, oy, (-s * u + c) * out],
      ]
      const flat = y0 === y1 && o0 === o1
      const up = flat ? (a > b ? 1 : -1) * (inward ? -1 : 1) : 0
      const n: V = flat ? [0, up, 0] : inward ? [-s, 0, -c] : [s, 0, c]
      const q: [V, V][] = [at(-1, y0, o0, a), at(1, y0, o0, a), at(1, y1, o1, b), at(-1, y1, o1, b)]
      quad(kind, n, ...(inward ? q.reverse() : q))
    }
  }
  ring(0, 0, 0, 0, 1, 0, 0)
  // Ledge above the shops.
  ring(5, 0, STREET - 0.45, 0, 0, STREET - 0.4, 0.32)
  ring(5, 0, STREET - 0.4, 0.32, 0, STREET - 0.12, 0.32)
  ring(5, 0, STREET - 0.12, 0.32, 0, STREET - 0.12, 0)
  // Cornice and the low wall around the roof.
  ring(1, 1, -0.6, 0, 1, -0.45, 0.3)
  ring(1, 1, -0.45, 0.3, 1, 0.8, 0.3)
  ring(1, 1, 0.8, 0.3, 1, 0.8, -0.1)
  ring(1, 1, 0, -0.1, 1, 0.8, -0.1, true)
  quad(
    2,
    [0, 1, 0],
    [
      [-0.5, 1, 0.5],
      [0, 0, 0],
    ],
    [
      [0.5, 1, 0.5],
      [0, 0, 0],
    ],
    [
      [0.5, 1, -0.5],
      [0, 0, 0],
    ],
    [
      [-0.5, 1, -0.5],
      [0, 0, 0],
    ],
  )
  // Lift house, and a water tank for some.
  const solid = (g: THREE.BufferGeometry, kind: number, x: number, z: number) => {
    const flat = g.toNonIndexed(),
      p = flat.attributes.position,
      n = flat.attributes.normal
    for (let i = 0; i < p.count; i++) {
      pos.push(x, 1, z)
      off.push(p.getX(i), p.getY(i), p.getZ(i))
      nor.push(n.getX(i), n.getY(i), n.getZ(i))
      part.push(kind)
    }
  }
  solid(new THREE.BoxGeometry(4.2, 2.8, 3.4).translate(0, 1.4, 0), 3, 0.16, -0.12)
  solid(new THREE.BoxGeometry(2.2, 1.3, 1.8).translate(0, 0.65, 0), 3, -0.2, 0.22)
  solid(new THREE.CylinderGeometry(1.35, 1.35, 2.6, 12).translate(0, 3.5, 0), 4, -0.18, -0.2)
  solid(new THREE.ConeGeometry(1.5, 0.9, 12).translate(0, 5.2, 0), 4, -0.18, -0.2)
  for (const [x, z] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ])
    solid(new THREE.BoxGeometry(0.16, 2.3, 0.16).translate(x * 0.85, 1.15, z * 0.85), 4, -0.18, -0.2)
  const g = new THREE.InstancedBufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('off', new THREE.Float32BufferAttribute(off, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute('part', new THREE.Float32BufferAttribute(part, 1))
  return g
}

let signs: THREE.CanvasTexture | undefined
function names() {
  if (signs) return signs
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 64 * NAMES.length
  const g = c.getContext('2d', { willReadFrequently: true })! // see lettering()
  g.fillStyle = '#000'
  g.fillRect(0, 0, c.width, c.height)
  g.fillStyle = '#fff'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  NAMES.forEach((n, i) => {
    g.font = `${i % 3 === 1 ? 'italic ' : ''}700 46px ${['Georgia, serif', 'system-ui, sans-serif', 'Georgia, serif', '"Trebuchet MS", sans-serif'][i % 4]}`
    g.fillText(n, 256, i * 64 + 34, 480)
  })
  signs = new THREE.CanvasTexture(c)
  signs.flipY = false
  signs.anisotropy = 8
  return signs
}

function facade(q: Quality, night: number) {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 })
  const at: any = attribute('at', 'vec4'),
    size: any = attribute('size', 'vec3'),
    look: any = attribute('look', 'vec4')
  const part: any = attribute('part', 'float'),
    n: any = attribute('normal', 'vec3')
  const [style, seed, street] = [look.x, look.y, look.z]
  // ---- shape
  const roofOnly = part.greaterThan(2.5).and(part.lessThan(4.5)).select(1, 0) as any
  const tank = part.greaterThan(3.5).and(part.lessThan(4.5))
  const shown: any = tank.select(
    step(0.45, seed.mul(7.31).fract()).mul(step(style, 0.5)),
    part.greaterThan(4.5).select(street, float(1)),
  )
  const room = size.x.min(size.z).sub(6).clamp(0, 1) // no lift house on a tiny roof
  const local: any = (attribute('position', 'vec3') as any)
    .mul(size)
    .add((attribute('off', 'vec3') as any).mul(shown).mul(mix(float(1), room, roofOnly)))
  const spin = (v: any) =>
    vec3(v.x.mul(at.w.cos()).add(v.z.mul(at.w.sin())), v.y, v.z.mul(at.w.cos()).sub(v.x.mul(at.w.sin())))
  m.positionNode = spin(local).add(at.xyz)
  const normal: any = varying(spin(n))
  m.normalNode = transformNormalToView(normal)

  // ---- where on which wall
  const p: any = varying(local),
    face: any = varying(n),
    box: any = varying(size),
    kind: any = varying(part),
    id: any = varying(seed),
    st: any = varying(style),
    shop: any = varying(street)
  const tint: any = varying(attribute('tint', 'vec3') as any)
  const sideways: any = step(0.5, face.x.abs())
  const width = mix(box.x, box.z, sideways)
  const along: any = mix(p.x.mul(face.z.sign()), p.z.mul(face.x.sign()).negate(), sideways).add(width.div(2))
  const which: any = face.x.mul(3).add(face.z.mul(5)).add(9) // a number per side
  const wall: any = step(kind, 0.5)
  const brick: any = step(st, 0.5),
    glassy: any = step(1.5, st)
  const lift = shop.mul(STREET)
  const upper: any = step(lift, p.y)

  // Upper floors
  const every = mix(mix(float(3.3), float(2.65), brick), float(1.7), glassy)
  const across = width.div(every).floor().max(1),
    cellW = width.div(across)
  const high = p.y.sub(lift).div(FLOOR)
  const cell: any = vec2(along.div(cellW).floor(), high.floor())
  const f: any = vec2(along.div(cellW).fract(), high.fract())
  const holeW = mix(mix(float(0.74), float(0.46), brick), float(0.95), glassy)
    .mul(id.mul(5.7).fract().mul(0.14).add(0.93))
    .min(0.96)
  const lo: any = vec2(holeW.oneMinus().mul(0.5), mix(float(0.24), float(0.1), glassy))
  const hi: any = vec2(holeW.add(1).mul(0.5), mix(float(0.84), float(0.96), glassy))
  // Shop windows
  const shops = width.div(5.2).floor().max(1),
    shopW = width.div(shops)
  const shopCell: any = along.div(shopW).floor(),
    sf: any = vec2(along.div(shopW).fract(), p.y.div(STREET))
  const sLo = vec2(0.07, 0.1),
    sHi = vec2(0.93, 0.66)
  const m2: any = mix(vec2(shopW, STREET), vec2(cellW, FLOOR), upper) // cell size in metres
  const uvc: any = mix(sf, f, upper),
    low: any = mix(sLo, lo, upper),
    top: any = mix(sHi, hi, upper)

  // Blurs into an average when a window is smaller than a pixel.
  const px: any = fwidth(p).length().div(m2).max(0.002)
  const soft = px.x.max(px.y)
  const sharp: any = soft.smoothstep(0.25, 0.8).oneMinus()
  const inside = (v: any) => {
    const e = px.mul(0.8)
    const a: any = v.sub(low).div(e).add(0.5).clamp(0, 1).mul(top.sub(v).div(e).add(0.5).clamp(0, 1))
    return a.x.mul(a.y)
  }
  const average: any = top.x.sub(low.x).mul(top.y.sub(low.y))
  const see: any = cameraPosition.sub(positionWorld)
  // The way you look, in the wall's own directions.
  const right: any = vec3(normal.z, 0, normal.x.negate())
  const look3: any = vec3(see.dot(right), see.y, see.dot(normal).max(0.02))
  const slope: any = look3.xy.div(look3.z).clamp(-6, 6)
  const deep = mix(float(0.22), float(0.05), glassy.mul(upper))
  const behind: any = uvc.sub(slope.mul(deep).div(m2)) // where the line of sight meets the glass
  const hole: any = inside(uvc),
    pane: any = q.detail ? hole.mul(inside(behind)) : hole
  const glass: any = mix(average, pane, sharp).mul(wall)
  const reveal: any = hole.sub(pane).max(0).mul(sharp).mul(wall)

  // Rooms: follow the line of sight to the back wall, a side, the ceiling or the floor.
  const dice: any = hash(cell.x.add(cell.y.mul(57)).add(which.mul(331)).add(id.mul(4096).floor().mul(7)).add(9000))
  const shopDice: any = hash(shopCell.add(which.mul(17)).add(id.mul(4096).floor()).add(500))
  const luck: any = mix(shopDice, dice, upper)
  const row = shopDice
    .mul(NAMES.length * 7.3)
    .floor()
    .mod(NAMES.length)
  let inner: any = mix(color(0xcbb79a), color(0x9fb0c0), luck.mul(13.7).fract()).mul(0.55)
  if (q.detail) {
    const depth = 4.5
    const dir: any = slope.negate().div(m2) // cells per metre inwards
    const reach: any = mix(behind, behind.oneMinus(), step(0, dir)).div(dir.abs().max(1e-3)) // metres to a side
    const t: any = reach.x.min(reach.y).min(depth)
    const hit: any = behind.add(dir.mul(t))
    const back = step(depth - 0.01, t),
      flat = step(reach.y, reach.x).mul(back.oneMinus())
    const paint = mix(color(0xd9c7a8), color(0xaebfcd), luck.mul(13.7).fract()).mul(
      luck.mul(29.3).fract().mul(0.5).add(0.6),
    )
    const things = step(hash(hit.x.mul(5).floor().add(luck.mul(977)).add(40)).mul(0.55), hit.y)
      .oneMinus()
      .mul(back) // furniture against the back wall
    const ceiling = flat.mul(step(0.5, hit.y))
    inner = mix(paint, color(0x4a3524), flat.mul(step(hit.y, 0.5)).max(things.mul(0.8)))
      .mul(mix(float(0.75), float(1), back))
      .add(ceiling.mul(0.5))
      .mul(t.mul(-0.09).add(1))
    // Shops have full shelves.
    const goods = vec2(hit.x.mul(16).floor(), hit.y.mul(9).floor()),
      pack = hash(goods.x.add(goods.y.mul(19)).add(luck.mul(499).floor()).add(300))
    const stock = mix(
      mix(color(0x9a3b2e), color(0xd8b64a), step(0.4, pack)),
      mix(color(0x3e6f8a), color(0xe6e0d0), step(0.8, pack)),
      step(0.62, pack),
    )
      .mul(step(0.16, hit.y.mul(9).fract()))
      .mul(step(0.1, hit.x.mul(16).fract()).mul(0.4).add(0.6))
    inner = mix(inner, stock, back.mul(step(hit.y, 0.72)).mul(upper.oneMinus()).mul(step(row, 6.5)))
    // Some have their curtains or blinds drawn.
    const drawn = step(0.72, luck.mul(41.7).fract()).mul(upper).mul(glassy.oneMinus()),
      edge = f.x.sub(0.5).abs().mul(2)
    inner = mix(inner, vec3(0.75, 0.7, 0.62), drawn.mul(step(holeW.mul(luck.mul(0.5).add(0.25)), edge)))
  }
  inner = mix(color(0x8a8478).mul(0.6), inner, sharp)

  // ---- colours
  const uvw = vec2(along, p.y)
  const bricks: any = texture(tiled('brick', true), uvw.div(2.4)).rgb,
    slabs: any = texture(tiled('concrete', true), uvw.div(3)).rgb
  const roofing: any = texture(tiled('concrete', true), p.xz.div(4)).rgb
  let body: any = mix(slabs.mul(1.5), bricks.mul(1.15), brick).mul(tint)
  const floorLine = f.y.sub(0.02).abs().smoothstep(0.012, 0.03).oneMinus().mul(sharp).mul(brick.oneMinus()).mul(upper)
  const sill: any = f.x
    .sub(0.5)
    .abs()
    .sub(holeW.mul(0.5))
    .smoothstep(0.02, 0.03)
    .oneMinus()
    .mul(f.y.sub(lo.y.sub(0.035)).abs().smoothstep(0.022, 0.034).oneMinus())
    .mul(sharp)
    .mul(upper)
    .mul(glassy.oneMinus())
  body = mix(body, vec3(0.62, 0.6, 0.56), sill.mul(0.85)).mul(floorLine.mul(-0.25).add(1))
  // Towers of glass have thin metal bars instead of a wall.
  body = mix(body, tint.mul(0.4), glassy.mul(upper))
  // Shop fronts: coloured frame, name above.
  const hues = mix(
    mix(color(0x1f3a34), color(0x5a1f1c), step(0.3, shopDice)),
    mix(color(0x1c2a44), color(0x2a2622), step(0.8, shopDice)),
    step(0.55, shopDice),
  )
  const front: any = wall.mul(upper.oneMinus())
  body = mix(body, hues, front.mul(step(p.y, 4.05)).mul(sf.x.sub(0.5).abs().smoothstep(0.47, 0.48).oneMinus()))
  const line: any = vec2(sf.x.sub(0.5).mul(shopW).div(4.1).add(0.5), float(3.92).sub(p.y).div(0.62))
  const inBand = step(0, line.x).mul(step(line.x, 1)).mul(step(0.02, line.y)).mul(step(line.y, 0.98))
  const word: any = (texture(names(), vec2(line.x, row.add(line.y.clamp(0.02, 0.98)).div(NAMES.length))) as any).r
    .mul(inBand)
    .mul(front)
  const cream = mix(color(0xf4e3c0), color(0xffffff), shopDice.mul(3.3).fract())
  body = mix(body, cream, word)
  body = mix(body, vec3(0.05), reveal.mul(0.55))
  // Everything on or around the roof.
  const trim = tint.mul(slabs).mul(1.25)
  const top3 = face.y.max(0)
  body = mix(body, trim, step(0.5, kind).mul(step(kind, 1.5)).max(step(4.5, kind)))
  body = mix(body, roofing.mul(0.62), step(1.5, kind).mul(step(kind, 2.5)))
  body = mix(body, slabs.mul(0.95), step(2.5, kind).mul(step(kind, 3.5)))
  body = mix(body, color(0x6a4a34), step(3.5, kind).mul(step(kind, 4.5)))
  // Streets are darker at the bottom, and rain runs down the walls.
  body = body.mul(p.y.smoothstep(-2, 14).mul(0.3).add(0.7)).mul(air.wet.mul(0.25).oneMinus())
  body = mix(body, vec3(0.86, 0.9, 0.95), air.white.mul(top3).mul(0.9))
  const pane3: any = mix(vec3(0.03, 0.04, 0.05), tint.mul(0.16), glassy.mul(upper))
  m.colorNode = mix(body, pane3, glass)
  m.roughnessNode = mix(mix(float(0.92), float(0.6), air.wet), mix(float(0.09), float(0.3), sharp.oneMinus()), glass)
  m.metalnessNode = glass.mul(glassy).mul(upper).mul(0.75)

  // ---- light from inside
  const clock = uniform(night)
  const home = step(0.62, luck),
    office = step(0.45, hash(cell.y.add(id.mul(977).floor()).add(70))).mul(step(0.3, luck))
  const lit = mix(step(0.12, luck), mix(home, office, glassy), upper)
  const warmth: any = mix(color(0xffc27d), color(0xeaf1ff), mix(step(0.85, luck.mul(7.7).fract()), float(0.8), glassy))
  const evening = clock.mul(mix(lit, float(0.42), sharp.oneMinus()))
  const day = mix(float(0.07), float(0.2), upper.oneMinus()) // a little shows by day too
  m.emissiveNode = inner
    .mul(warmth)
    .mul(glass)
    .mul(evening.mul(1.5).add(day.mul(clock.oneMinus())))
    .add(
      cream
        .mul(word)
        .mul(clock)
        .mul(1.6)
        .mul(step(0.25, shopDice.mul(5.1).fract())),
    )
  return m
}

interface Entry {
  id: string
  thing: Thing
}

export class Buildings {
  private list: Entry[] = []
  private dirty = false
  private mesh?: THREE.Mesh
  private parent: THREE.Group
  private material: THREE.MeshStandardNodeMaterial
  constructor(parent: THREE.Group, q: Quality, night: number) {
    this.parent = parent
    this.material = facade(q, night)
  }
  add(t: Thing) {
    this.list.push({ id: t.id, thing: t })
    this.dirty = true
  }
  remove(id: string) {
    const i = this.list.findIndex(e => e.id === id)
    if (i >= 0) {
      this.list.splice(i, 1)
      this.dirty = true
    }
  }
  private rows: { ball: THREE.Sphere; data: number[]; d: number; on: boolean }[] = []
  private lanes: THREE.InstancedBufferAttribute[] = []
  private from = new THREE.Vector3(1e9, 0, 0)
  /** Draws what you can see, nearest first, so hidden walls cost nothing. */
  sync(eye: THREE.Vector3, sight: THREE.Frustum) {
    if (this.dirty) this.rebuild()
    if (!this.mesh) return
    let changed = this.from.distanceToSquared(eye) > 36
    for (const r of this.rows) {
      const on = sight.intersectsSphere(r.ball) || r.ball.center.distanceTo(eye) < r.ball.radius + 70 // near ones throw shadows into view
      if (on !== r.on) {
        r.on = on
        changed = true
      }
    }
    if (!changed) return
    this.from.copy(eye)
    for (const r of this.rows) r.d = Math.hypot(r.data[0] - eye.x, r.data[2] - eye.z)
    this.rows.sort((a, b) => a.d - b.d)
    let n = 0
    for (const r of this.rows) {
      if (!r.on) continue
      let k = 0
      for (const l of this.lanes) for (let i = 0; i < l.itemSize; i++) l.array[n * l.itemSize + i] = r.data[k++]
      n++
    }
    for (const l of this.lanes) l.needsUpdate = true
    ;(this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = n
    this.mesh.visible = n > 0
  }
  private rebuild() {
    this.dirty = false
    this.drop()
    const c = new THREE.Color()
    this.rows = this.list.map(({ thing: t }) => {
      const [w, h, d] = t.size ?? [14, 21.6, 12]
      const r = Math.sin(t.pos[0] * 12.9898 + t.pos[2] * 78.233 + t.pos[1]) * 43758.5453
      c.set(t.color || '#ffffff')
      return {
        ball: new THREE.Sphere(new THREE.Vector3(t.pos[0], t.pos[1] + h / 2, t.pos[2]), Math.hypot(w, h + 12, d) / 2),
        d: 0,
        on: false,
        data: [
          ...t.pos,
          ((t.rot?.[1] ?? 0) * Math.PI) / 180,
          w,
          h,
          d,
          c.r,
          c.g,
          c.b,
          lookup(styles, t.material) ?? 0,
          r - Math.floor(r),
          t.pos[1] < 3 ? 1 : 0,
          0,
        ],
      }
    })
    if (!this.rows.length) return
    const g = shell()
    this.lanes = (
      [
        ['at', 4],
        ['size', 3],
        ['tint', 3],
        ['look', 4],
      ] as const
    ).map(([name, k]) => {
      const l = new THREE.InstancedBufferAttribute(new Float32Array(this.rows.length * k), k)
      l.setUsage(THREE.DynamicDrawUsage)
      g.setAttribute(name, l)
      return l
    })
    this.from.set(1e9, 0, 0)
    const mesh = new THREE.Mesh(g, this.material)
    mesh.frustumCulled = false
    mesh.castShadow = mesh.receiveShadow = true
    mesh.renderOrder = -2 // walls first: they hide most of the street behind them
    this.parent.add(mesh)
    this.mesh = mesh
  }
  pick(ray: THREE.Ray, max: number) {
    let best: { id: string; distance: number } | undefined
    const box = new THREE.Box3(),
      hit = new THREE.Vector3(),
      up = new THREE.Vector3(0, 1, 0),
      local = new THREE.Ray()
    for (const { id, thing: t } of this.list) {
      const [w, h, d] = t.size ?? [14, 21.6, 12],
        turn = (-(t.rot?.[1] ?? 0) * Math.PI) / 180
      local.copy(ray)
      local.origin.sub(hit.set(...t.pos)).applyAxisAngle(up, turn)
      local.direction.applyAxisAngle(up, turn)
      box.min.set(-w / 2, 0, -d / 2)
      box.max.set(w / 2, h, d / 2)
      if (!local.intersectBox(box, hit)) continue
      const distance = hit.distanceTo(local.origin)
      if (distance < max && (!best || distance < best.distance)) best = { id, distance }
    }
    return best
  }
  private drop() {
    if (!this.mesh) return
    drop(this.mesh)
    this.mesh.geometry.dispose()
    this.mesh = undefined
  }
  dispose() {
    this.drop()
    this.material.dispose()
  }
}
