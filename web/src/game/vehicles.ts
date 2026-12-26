/** Everyday cars, shaped in code: a side profile swept into a body, then lamps, mirrors and trim. */

import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js'
import * as THREE from 'three/webgpu'

export interface Shape {
  /** Front and back of the body, metres from the middle. */
  front: number
  back: number
  half: number
  /** Bonnet, waist and boot heights, and the roof. */
  nose: number
  waist: number
  tail: number
  roof: number
  /** Where the windscreen starts and ends, then the rear window. */
  screen: [number, number]
  rear: [number, number]
  /** Side windows stop here (a van has none behind the driver). */
  windows: number
  axles: [number, number]
  wheel: number
}
export const shapesOf: Record<string, Shape> = {
  sedan: {
    front: -2.28,
    back: 2.28,
    half: 0.91,
    nose: 0.82,
    waist: 0.95,
    tail: 0.98,
    roof: 1.45,
    screen: [-0.92, -0.2],
    rear: [1.0, 1.68],
    windows: 1.2,
    axles: [-1.42, 1.38],
    wheel: 0.335,
  },
  suv: {
    front: -2.25,
    back: 2.25,
    half: 0.95,
    nose: 1.0,
    waist: 1.1,
    tail: 1.12,
    roof: 1.72,
    screen: [-0.98, -0.38],
    rear: [1.78, 2.14],
    windows: 1.75,
    axles: [-1.4, 1.36],
    wheel: 0.375,
  },
  van: {
    front: -2.45,
    back: 2.5,
    half: 0.98,
    nose: 1.12,
    waist: 1.2,
    tail: 1.22,
    roof: 2.25,
    screen: [-1.75, -1.0],
    rear: [2.44, 2.49],
    windows: -0.1,
    axles: [-1.55, 1.5],
    wheel: 0.355,
  },
}
shapesOf.taxi = shapesOf.sedan

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
type Paint = { c: [number, number, number]; rough: number; metal: number; paint?: number; glow?: number }
const PAINT: Paint = { c: [1, 1, 1], rough: 0.24, metal: 0.3, paint: 1 }
const GLASS: Paint = { c: [0.012, 0.016, 0.02], rough: 0.04, metal: 0.2 }
const BLACK: Paint = { c: [0.018, 0.018, 0.02], rough: 0.6, metal: 0 }
const CHROME: Paint = { c: [0.75, 0.76, 0.78], rough: 0.2, metal: 0.95 }
const HEAD: Paint = { c: [1, 0.96, 0.88], rough: 0.1, metal: 0, glow: 1 }
const TAIL: Paint = { c: [0.7, 0.02, 0.01], rough: 0.15, metal: 0, glow: 0.5 }

/** Same attributes as the sports car: surface in uv, colour, and paint/glow in uv1. */
function coat(g: THREE.BufferGeometry, p: Paint) {
  const n = g.attributes.position.count
  const col = new Float32Array(n * 3),
    uv = new Float32Array(n * 2),
    own = new Float32Array(n * 2)
  for (let i = 0; i < n; i++) {
    col.set(p.c, i * 3)
    uv.set([p.rough, p.metal], i * 2)
    own.set([p.paint ?? 0, p.glow ?? 0], i * 2)
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  g.setAttribute('uv1', new THREE.BufferAttribute(own, 2))
  return g
}
const block = (p: Paint, w: number, h: number, d: number, x: number, y: number, z: number, turn = 0) =>
  coat(new THREE.BoxGeometry(w, h, d).toNonIndexed().rotateY(turn).translate(x, y, z), p)

export function bodyOf(style: string): THREE.BufferGeometry {
  const s = shapesOf[style] ?? shapesOf.sedan
  const zs = new Set<number>([
    s.front,
    s.back,
    s.front + 0.06,
    s.front + 0.16,
    s.front + 0.32,
    s.back - 0.05,
    s.back - 0.14,
    s.back - 0.3,
    ...s.screen,
    ...s.rear,
    s.windows,
  ])
  const arch = s.wheel + 0.07
  for (const a of s.axles) for (let k = -6; k <= 6; k++) zs.add(a + arch * Math.sin(((k / 6) * Math.PI) / 2))
  for (let z = s.front + 0.5; z < s.back - 0.4; z += 0.3) zs.add(z)
  // Pillars between the side windows.
  const pillars = [s.screen[1] + 0.02, style === 'van' ? s.windows - 0.05 : 0.42, s.windows].map(z => [
    z - 0.05,
    z + 0.05,
  ])
  for (const p of pillars) zs.add(p[0]).add(p[1])
  const z = [...zs]
    .filter(v => v >= s.front && v <= s.back)
    .sort((a, b) => a - b)
    .filter((v, i, l) => !i || v - l[i - 1] > 0.004)

  const section = (z: number): [number, number][] => {
    const near = Math.min(z - s.front, s.back - z)
    // Rounded corners seen from above, and a nose that leans in.
    const w = s.half * (0.8 + 0.2 * Math.sqrt(Math.min(1, near / 0.42))) - 0.02
    const drop = (1 - smooth(0, 0.3, near)) * 0.13
    let waist =
      z < s.screen[0]
        ? THREE.MathUtils.lerp(s.nose - 0.08, s.waist, smooth(s.front, s.screen[0], z))
        : THREE.MathUtils.lerp(s.waist, s.tail, smooth(s.screen[0], s.rear[1], z))
    waist -= drop
    const cabin = Math.min(smooth(...s.screen, z) ** 0.8, 1 - smooth(...s.rear, z) ** 1.25)
    const roof = waist + (s.roof - s.waist) * Math.max(0, cabin) + 0.02
    let sill = 0.2 + (1 - smooth(0, 0.25, near)) * 0.1
    for (const a of s.axles) {
      const d = Math.abs(z - a)
      if (d < arch) sill = Math.max(sill, s.wheel + Math.sqrt(arch * arch - d * d))
    }
    const mid = Math.max(sill + 0.02, waist * 0.62)
    const lean = Math.max(0, cabin) * (style === 'van' ? 0.08 : 0.2)
    return [
      [w * 0.93, sill],
      [w, Math.max(sill + 0.01, mid - 0.16)],
      [w * 1.0, mid],
      [w * 0.985, waist - 0.05],
      [w * 0.95, waist],
      [w * 0.95 - lean * 0.86, waist + (roof - waist) * 0.86],
      [w * 0.95 - lean - 0.07, roof - 0.01],
      [w * 0.4, roof + 0.025],
      [0, roof + 0.035],
    ]
  }
  const rings = z.map(section)
  const byPaint = new Map<Paint, number[]>()
  const tri = (p: Paint, ...v: number[]) => {
    if (!byPaint.has(p)) byPaint.set(p, [])
    byPaint.get(p)!.push(...v)
  }
  const quad = (p: Paint, a: number[], b: number[], c: number[], d: number[]) => {
    tri(p, ...a, ...b, ...c, ...a, ...c, ...d)
    const m = (v: number[]) => [-v[0], v[1], v[2]]
    tri(p, ...m(a), ...m(c), ...m(b), ...m(a), ...m(d), ...m(c))
  }
  for (let i = 0; i + 1 < z.length; i++) {
    const mid = (z[i] + z[i + 1]) / 2
    const pillar = pillars.some(p => mid > p[0] && mid < p[1])
    const screen = mid > s.screen[0] && mid < s.screen[1],
      rear = mid > s.rear[0] && mid < s.rear[1] && style !== 'van'
    for (let k = 0; k + 1 < rings[i].length; k++) {
      let p = PAINT
      if (k === 0) p = style === 'suv' ? BLACK : PAINT
      if (k === 4 && mid > s.screen[0] + 0.12 && mid < s.windows && !pillar) p = GLASS
      if (k >= 6 && (screen || rear)) p = GLASS
      const [a, b] = [rings[i][k], rings[i + 1][k]],
        [c, d] = [rings[i + 1][k + 1], rings[i][k + 1]]
      quad(p, [...a, z[i]], [...d, z[i]], [...c, z[i + 1]], [...b, z[i + 1]])
    }
    // Floor, dark, so you cannot see through from below.
    quad(
      BLACK,
      [0, 0.24, z[i]],
      [rings[i][0][0], Math.max(0.24, rings[i][0][1]), z[i]],
      [rings[i + 1][0][0], Math.max(0.24, rings[i + 1][0][1]), z[i + 1]],
      [0, 0.24, z[i + 1]],
    )
  }
  for (const [i, dir] of [
    [0, -1],
    [z.length - 1, 1],
  ] as const) {
    const r = rings[i]
    for (let k = 0; k + 1 < r.length; k++) {
      const a = [0, r[0][1], z[i]],
        b = [...r[k], z[i]],
        c = [...r[k + 1], z[i]]
      const m = (v: number[]) => [-v[0], v[1], v[2]]
      if (dir > 0) {
        tri(PAINT, ...a, ...b, ...c)
        tri(PAINT, ...m(a), ...m(c), ...m(b))
      } else {
        tri(PAINT, ...a, ...c, ...b)
        tri(PAINT, ...m(a), ...m(b), ...m(c))
      }
    }
  }
  const parts: THREE.BufferGeometry[] = []
  for (const [p, v] of byPaint) {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3))
    parts.push(coat(toCreasedNormals(g, 0.62), p))
  }
  const F = s.front,
    B = s.back,
    w = s.half,
    lampY = s.nose - 0.2,
    tailY = s.tail - 0.22
  for (const k of [-1, 1]) {
    parts.push(
      block(HEAD, 0.36, 0.13, 0.12, k * (w * 0.66), lampY, F + 0.07, k * -0.3),
      block(BLACK, 0.42, 0.18, 0.1, k * (w * 0.66), lampY, F + 0.09, k * -0.3),
      style === 'van' || style === 'suv'
        ? block(TAIL, 0.13, 0.44, 0.1, k * (w * 0.82), tailY + 0.02, B - 0.03)
        : block(TAIL, 0.42, 0.13, 0.1, k * (w * 0.62), tailY, B - 0.035, k * 0.2),
      block(PAINT, 0.2, 0.13, 0.1, k * (w + 0.09), s.waist + 0.1, s.screen[1] - 0.32),
      block(BLACK, 0.16, 0.02, 0.13, k * (w + 0.02), s.waist + 0.03, s.screen[1] - 0.32),
      block(CHROME, 0.02, 0.025, 0.16, k * (w - 0.005), s.waist - 0.14, 0.32),
    )
    // Dark wells behind the wheels.
    for (const a of s.axles) parts.push(block(BLACK, 0.03, s.wheel * 1.5, s.wheel * 2, k * (w - 0.34), s.wheel, a))
  }
  parts.push(
    block(BLACK, w * 1.0, 0.16, 0.06, 0, lampY - 0.02, F + 0.0),
    block(BLACK, w * 1.5, 0.13, 0.1, 0, 0.34, F + 0.03),
    block(BLACK, w * 1.5, 0.12, 0.08, 0, 0.36, B - 0.02),
    block(CHROME, 0.5, 0.11, 0.02, 0, 0.5, F - 0.02),
    block(CHROME, 0.5, 0.11, 0.03, 0, tailY - 0.02, B + 0.0),
  )
  if (style === 'taxi')
    parts.push(
      block(HEAD, 0.62, 0.16, 0.2, 0, s.roof + 0.11, 0.1),
      block(BLACK, 0.68, 0.04, 0.24, 0, s.roof + 0.03, 0.1),
    )
  if (style === 'suv') for (const k of [-1, 1]) parts.push(block(BLACK, 0.04, 0.05, 1.9, k * 0.62, s.roof + 0.05, 0.7))
  return mergeGeometries(parts)
}

const TRIM: Paint = { c: [0.05, 0.052, 0.058], rough: 0.75, metal: 0 }
const CLOTH: Paint = { c: [0.32, 0.31, 0.29], rough: 0.95, metal: 0 }
/** How high the driver's eyes are. */
export const eyesOf = (style: string) => {
  const s = shapesOf[style]
  return s && THREE.MathUtils.lerp(s.waist, s.roof, 0.55)
}

/** The inside, drawn only for whoever looks out from a seat: `x` is where the driver sits. */
export function cabinOf(style: string, x: number, z: number): THREE.BufferGeometry {
  const s = shapesOf[style] ?? shapesOf.sedan
  const w = s.half * 0.95,
    top = w - (style === 'van' ? 0.12 : 0.24),
    roof = s.roof - 0.02
  /** A bar from one point to another. */
  const bar = (p: Paint, a: number[], b: number[], thick: number, deep = thick) => {
    const from = new THREE.Vector3(...a),
      to = new THREE.Vector3(...b),
      len = from.distanceTo(to)
    return coat(
      new THREE.BoxGeometry(thick, deep, len)
        .toNonIndexed()
        .applyMatrix4(new THREE.Matrix4().lookAt(to, from, THREE.Object3D.DEFAULT_UP))
        .translate(...from.lerp(to, 0.5).toArray()),
      p,
    )
  }
  const dash = s.waist - 0.12,
    end = s.rear[0]
  const wheel = coat(
    new THREE.TorusGeometry(0.185, 0.017, 8, 28)
      .toNonIndexed()
      .rotateX(-0.45)
      .translate(x, dash + 0.02, z - 0.5),
    BLACK,
  )
  const parts = [
    // Between the engine and your knees, up to the foot of the windscreen.
    block(TRIM, w * 1.94, s.waist - 0.19, 0.12, 0, (s.waist + 0.27) / 2, s.screen[0] + 0.08),
    wheel,
    bar(BLACK, [x - 0.18, dash + 0.02, z - 0.5], [x + 0.18, dash + 0.02, z - 0.5], 0.03, 0.05),
    bar(BLACK, [x, dash + 0.02, z - 0.5], [x, dash - 0.12, z - 0.8], 0.05),
    block(TRIM, w * 1.94, 0.24, 0.5, 0, dash - 0.06, s.screen[0] + 0.32),
    block(TRIM, 0.42, 0.09, 0.2, x, dash + 0.09, s.screen[0] + 0.42),
    block(HEAD, 0.22, 0.004, 0.004, x, dash + 0.1, s.screen[0] + 0.53),
    block(BLACK, 0.3, 0.17, 0.02, 0, dash + 0.06, s.screen[0] + 0.56),
    block(CLOTH, top * 2, 0.03, end - s.screen[1], 0, roof - 0.02, (end + s.screen[1]) / 2),
    block(BLACK, 0.26, 0.07, 0.02, 0, roof - 0.13, s.screen[1] - 0.02),
    block(TRIM, w * 2, 0.03, end - s.screen[0], 0, 0.27, (end + s.screen[0]) / 2),
    block(TRIM, w * 2, style === 'van' ? roof : s.waist, 0.04, 0, (style === 'van' ? roof : s.waist) / 2, end),
  ]
  for (const k of [-1, 1]) {
    parts.push(
      bar(TRIM, [k * w, s.waist - 0.03, s.screen[0]], [k * top, roof, s.screen[1]], 0.07),
      bar(CLOTH, [k * top, roof - 0.02, s.screen[1] - 0.02], [k * top, roof - 0.02, end], 0.09),
      block(
        TRIM,
        0.05,
        s.waist - 0.24,
        end - s.screen[0],
        k * (w - 0.03),
        (s.waist + 0.24) / 2,
        (end + s.screen[0]) / 2,
      ),
      bar(TRIM, [k * (w - 0.02), s.waist, z + 0.42], [k * top, roof, z + 0.42], 0.09),
      bar(TRIM, [k * (w - 0.02), s.waist, s.rear[1] - 0.1], [k * top, roof, end], 0.1),
    )
  }
  return mergeGeometries(parts)
}
