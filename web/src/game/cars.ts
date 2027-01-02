/** Every car, drawn together: one draw call per part, however many there are. */

import { attribute, mix, uniform, uv, vec3 } from 'three/tsl'
import * as THREE from 'three/webgpu'
import { roomFor } from './batch.ts'
import { drop } from './drop.ts'
import { gltf } from './gltf.ts'
import { SHADOW_REACH, shadowOfFirst } from './shadows.ts'
import type { Thing } from './types.ts'
import { bodyOf, cabinOf, eyesOf, shapesOf } from './vehicles.ts'

const RADIUS = 0.384
type Spot3 = [number, number, number]
const SPORT: Spot3[] = [
  [-0.98, RADIUS, -1.486],
  [0.98, RADIUS, -1.486],
  [-0.98, RADIUS, 1.314],
  [0.98, RADIUS, 1.314],
]
/**
 * Where the hips go: driver first. The sports car seats its driver in the middle. The second one gets out on the
 * right and the others on the left, see car.rs, so nobody has to climb over anybody.
 */
const seats: Record<string, Spot3[]> = {
  sport: [
    [0, 0.27, -0.45],
    [0.5, 0.27, 0.12],
    [-0.5, 0.27, 0.12],
  ],
  sedan: [
    [-0.38, 0.36, 0],
    [0.38, 0.36, 0],
    [0, 0.38, 0.85],
  ],
  suv: [
    [-0.4, 0.55, -0.1],
    [0.4, 0.55, -0.1],
    [0, 0.57, 0.8],
  ],
  van: [
    [-0.42, 0.75, -0.75],
    [0.42, 0.75, -0.75],
    [0, 0.75, 0.2],
  ],
}
seats.taxi = seats.sedan
const names: Record<string, string> = { sport: 'Sports car', sedan: 'Sedan', suv: 'SUV', taxi: 'Taxi', van: 'Van' }
const paints = ['#b3121d', '#0f4c9c', '#d8dade', '#15181d', '#d99a0b', '#0d6b4f']
/** Slower than this, in metres per second, a car stands. */
const STANDS = 0.5
/** A picture that took longer than this, in seconds, is the first one after the page was hidden. */
const HIDDEN = 1
export const bodies = ['sport', 'sedan', 'suv', 'taxi', 'van']

/** Where a car is and what it is doing. */
export class Car {
  group = new THREE.Group()
  style: string
  paint: THREE.Color
  speed = 0
  /** For so many seconds it has not moved. */
  stood = 0
  braking = 0
  steer = 0
  roll = 0
  /** Radius, and where the wheels are. */
  wheel: number
  hubs: Spot3[]
  private yaw = 0
  private last = new THREE.Vector3()
  private front = new THREE.Vector3()

  constructor(t: Thing) {
    const hash = [...t.id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7)
    this.style = bodies.includes(t.text ?? '') ? t.text! : 'sport'
    this.paint = new THREE.Color(t.color || paints[Math.abs(hash) % paints.length])
    const s = shapesOf[this.style]
    this.wheel = s?.wheel ?? RADIUS
    this.hubs = s ? s.axles.flatMap(z => [-1, 1].map(k => [k * (s.half - 0.09), s.wheel, z] as Spot3)) : SPORT
    this.group.position.set(...t.pos)
    this.group.rotation.set(
      ((t.rot?.[0] ?? 0) * Math.PI) / 180,
      ((t.rot?.[1] ?? 0) * Math.PI) / 180,
      ((t.rot?.[2] ?? 0) * Math.PI) / 180,
      'YXZ',
    )
    this.last.copy(this.group.position)
    this.yaw = this.heading()
  }

  get name() {
    return names[this.style]
  }

  /** What people call each seat. The one who drives has the first. */
  get seatNames() {
    return ['driver seat', ...(this.style === 'sport' ? ['right seat', 'left seat'] : ['passenger seat', 'back seat'])]
  }

  seat(n: number) {
    const s = seats[this.style]
    return s[n] ?? s[0]
  }

  /** Where somebody in this seat looks out from. */
  eyes(n: number): Spot3 {
    const [x, y, z] = this.seat(n)
    return [x, eyesOf(this.style) ?? y + 0.66, z - 0.1]
  }

  heading() {
    this.front.set(0, 0, -1).applyQuaternion(this.group.quaternion)
    return Math.atan2(-this.front.x, -this.front.z)
  }

  update(dt: number) {
    if (dt <= 0) return
    const yaw = this.heading()
    const v = this.last.subVectors(this.group.position, this.last).dot(this.front) / dt
    this.last.copy(this.group.position)
    const before = this.speed
    this.speed += (Math.max(-40, Math.min(40, v)) - this.speed) * Math.min(1, dt * 12)
    // Nobody knows what it has done while the page was hidden.
    this.stood = Math.abs(this.speed) < STANDS && dt < HIDDEN ? this.stood + dt : 0
    const slowing = (Math.abs(before) - Math.abs(this.speed)) / dt
    this.braking +=
      ((slowing > 1.2 || (Math.abs(this.speed) < 0.2 && this.braking > 0.5) ? 1 : 0) - this.braking) *
      Math.min(1, dt * 8)
    const turn = (THREE.MathUtils.euclideanModulo(yaw - this.yaw + Math.PI, Math.PI * 2) - Math.PI) / dt
    this.yaw = yaw
    const goal =
      Math.abs(this.speed) > 0.8 ? THREE.MathUtils.clamp(Math.atan((2.8 * turn) / this.speed), -0.55, 0.55) : 0
    this.steer += (goal - this.steer) * Math.min(1, dt * 9)
    this.roll = (this.roll - (this.speed / this.wheel) * dt) % (Math.PI * 2)
  }

  dispose() {
    this.group.removeFromParent()
  }
}

let model: Promise<Record<string, THREE.BufferGeometry>> | undefined
const load = () =>
  (model ??= gltf
    .loadAsync('models/car.glb')
    .then(g => {
      const parts: Record<string, THREE.BufferGeometry> = {}
      g.scene.updateMatrixWorld(true)
      for (const name of ['body', 'glass', 'wheel', 'bodyFar', 'wheelFar']) {
        const m = g.scene.getObjectByName(name) as THREE.Mesh
        // Plain numbers, with the file's own scale baked in.
        const flat = new THREE.BufferGeometry()
        for (const [key, a] of Object.entries(m.geometry.attributes)) {
          const out = new Float32Array(a.count * a.itemSize)
          for (let i = 0; i < a.count; i++)
            for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a.getComponent(i, k)
          flat.setAttribute(key, new THREE.BufferAttribute(out, a.itemSize))
        }
        flat.setIndex(m.geometry.index)
        parts[name] = flat.applyMatrix4(m.matrixWorld)
      }
      return parts
    })
    .catch(e => {
      model = undefined
      throw e
    }))

/** All that is ever drawn of a car of this style. */
const shapesFor = (style: string) =>
  style === 'sport'
    ? ['body', 'wheel', 'bodyFar', 'wheelFar', 'glass']
    : [style, 'wheel', 'wheelFar', `${style} inside`]

interface Part {
  mesh: THREE.InstancedMesh
  coat: THREE.InstancedBufferAttribute
  /** How many are drawn, and how many of them are near enough for their shadow to be seen. */
  n: number
  near: number
}

export class Fleet {
  private parts = new Map<string, Part>()
  private shapes = new Map<string, THREE.BufferGeometry>()
  private parent: THREE.Group
  private body = new THREE.MeshStandardNodeMaterial()
  private glass = new THREE.MeshStandardNodeMaterial({
    color: 0x0a0d12,
    roughness: 0.04,
    metalness: 0.2,
    transparent: true,
    opacity: 0.38,
    depthWrite: false,
  })
  private gone = false

  constructor(parent: THREE.Group, night: number) {
    this.parent = parent
    // xyz paint, w brake lights
    const coat = attribute('coat', 'vec4') as any,
      own = attribute('uv1', 'vec2') as any,
      base = attribute('color', 'vec3') as any
    this.body.colorNode = base.mul(mix(vec3(1), coat.xyz, own.x))
    this.body.roughnessNode = uv().x
    this.body.metalnessNode = uv().y
    const dark = uniform(night)
    const tail = own.y.mul(own.y.oneMinus()).mul(4) // 1 for tail lights, 0 for the rest
    this.body.emissiveNode = base.mul(
      own.y.mul(dark.mul(5).add(0.25)).mul(tail.mul(0.5).oneMinus()).add(tail.mul(coat.w).mul(2.2)),
    )
    load()
      .then(p => {
        if (!this.gone) for (const k in p) this.shapes.set(k, p[k])
      })
      .catch(() => console.warn('car model did not load'))
  }

  private part(shape: string, room: number): Part | undefined {
    const p = this.parts.get(shape)
    if (p && p.mesh.instanceMatrix.count >= room) return p
    let g = this.shapes.get(shape)
    if (!g) {
      const [style, inside] = shape.split(' ')
      if (!(style in shapesOf)) return
      const [x, , z] = seats[style][0]
      g = inside ? cabinOf(style, x, z) : bodyOf(style)
      this.shapes.set(shape, g)
    }
    if (p) this.drop(shape)
    const count = roomFor(room)
    const own = g.clone()
    const coat = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4)
    coat.setUsage(THREE.DynamicDrawUsage)
    own.setAttribute('coat', coat)
    const mesh = new THREE.InstancedMesh(own, shape === 'glass' ? this.glass : this.body, count)
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    mesh.castShadow = mesh.receiveShadow = shape !== 'glass'
    mesh.frustumCulled = false
    this.parent.add(mesh)
    const part = { mesh, coat, n: 0, near: 0 }
    shadowOfFirst(mesh, () => part.near)
    this.parts.set(shape, part)
    return part
  }

  private m = new THREE.Matrix4()
  private spin = new THREE.Matrix4()
  private q = new THREE.Quaternion()
  private e = new THREE.Euler()
  private v = new THREE.Vector3()
  private s = new THREE.Vector3()
  update(dt: number, cars: Iterable<Car>, eye: THREE.Vector3, sight: THREE.Frustum, inside?: Car) {
    const all = [...cars]
    const away = new Map<Car, number>()
    for (const c of all) {
      c.update(dt)
      c.group.updateMatrixWorld()
      away.set(c, c.group.position.distanceTo(eye))
    }
    // The nearest first: only those throw a shadow.
    all.sort((a, b) => away.get(a)! - away.get(b)!)
    // Also what nobody sees yet, so that it is ready when you turn round, or get in.
    for (const style of new Set(all.map(c => c.style)))
      for (const shape of shapesFor(style)) this.part(shape, shape.startsWith('wheel') ? all.length * 4 : all.length)
    for (const p of this.parts.values()) p.n = p.near = 0
    const ball = new THREE.Sphere(new THREE.Vector3(), 9) // room for its shadow
    const put = (shape: string, matrix: THREE.Matrix4, c: Car, room: number) => {
      const p = this.part(shape, room)
      if (!p) return
      p.mesh.setMatrixAt(p.n, matrix)
      p.coat.setXYZW(p.n, c.paint.r, c.paint.g, c.paint.b, c.braking)
      p.n++
      if (away.get(c)! < SHADOW_REACH) p.near = p.n
    }
    for (const c of all) {
      const d = away.get(c)!
      ball.center.copy(c.group.position)
      if (d > 450 || !sight.intersectsSphere(ball)) continue
      const far = d > 35,
        sport = c.style === 'sport'
      put(sport ? (far ? 'bodyFar' : 'body') : c.style, c.group.matrixWorld, c, all.length)
      if (c === inside && !sport) put(`${c.style} inside`, c.group.matrixWorld, c, 1)
      if (sport && !far) put('glass', c.group.matrixWorld, c, all.length)
      if (d > 160) continue
      const size = c.wheel / RADIUS
      c.hubs.forEach((at, i) => {
        // The same wheel, turned to face outwards on the right.
        const right = at[0] > 0
        this.q.setFromEuler(this.e.set(0, i < 2 ? c.steer : 0, 0))
        this.m.compose(this.v.set(...at), this.q, this.s.setScalar(size))
        this.spin.makeRotationX(c.roll)
        this.m.multiply(this.spin)
        if (right) this.m.multiply(this.spin.makeRotationY(Math.PI))
        this.m.premultiply(c.group.matrixWorld)
        put(far ? 'wheelFar' : 'wheel', this.m, c, all.length * 4)
      })
    }
    for (const p of this.parts.values()) {
      p.mesh.count = p.n
      p.mesh.visible = p.n > 0
      p.mesh.instanceMatrix.needsUpdate = true
      p.coat.needsUpdate = true
    }
  }

  private drop(shape: string) {
    const p = this.parts.get(shape)!
    drop(p.mesh)
    p.mesh.geometry.dispose()
    this.parts.delete(shape)
  }
  dispose() {
    this.gone = true
    for (const k of [...this.parts.keys()]) this.drop(k)
    this.body.dispose()
    this.glass.dispose()
  }
}
