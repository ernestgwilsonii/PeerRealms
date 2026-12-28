/**
 * Everything placed in a realm. Identical shapes are drawn together
 * (instancing), so a town of thousands of blocks costs a handful of draw calls.
 */
import * as THREE from 'three/webgpu'
import { Batch, type Item } from './batch.ts'
import { Buildings } from './buildings.ts'
import { Car, Fleet } from './cars.ts'
import { erase } from './drop.ts'
import { loadModel } from './gltf.ts'
import type { Spot } from './horizon.ts'
import { inkOn, lettering } from './label.ts'
import { defaults, isPhoto, material, surfaceOf } from './materials.ts'
import { PeerGate } from './peergate.ts'
import type { Quality } from './quality.ts'
import { type ShapeName, shape } from './shapes.ts'
import { type Species, Trees } from './trees.ts'
import type { Thing } from './types.ts'

const D = Math.PI / 180

/** Your own way home, which only you see. Whatever a realm calls "back" goes under another name. */
const BACK = 'back'
const gateKey = (id: string) => (id === BACK ? 'back (theirs)' : id)

const rnd = (i: number) => {
  const s = Math.sin(i * 127.1 + 11.7) * 43758.5453
  return s - Math.floor(s)
}

export class Objects {
  group = new THREE.Group()
  things = new Map<string, Thing>()
  /** What you have taken or opened, and what only comes back later. For the simulation it is still there. */
  readonly hidden = new Set<string>()
  gates = new Map<string, PeerGate>()
  cars = new Map<string, Car>()
  /** The car you are in: it lights the road at night. */
  mine?: Car
  private trees: Trees
  private fleet: Fleet
  private buildings: Buildings
  private batches = new Map<string, Batch>()
  /** Where the copies of each thing are. */
  private where = new Map<string, { batch: Batch; item: Item }[]>()
  /** The writing on signs. */
  private words = new Map<string, THREE.Group>()
  /** Which thing the host means by a slot number. */
  private slots = new Map<number, string>()
  private bulbs = new Map<string, THREE.Vector3>()
  /** In no scene any more, but kept, and so are their shaders: see `samples`. */
  private spare: THREE.Object3D[] = []
  private lamps: THREE.PointLight[] = []
  private biome: string
  private night: number
  private quality: Quality
  private gone = false
  // Used again every frame.
  private ray = new THREE.Raycaster()
  private pos = new THREE.Vector3()
  private rot = new THREE.Quaternion()
  private scl = new THREE.Vector3()
  private sight = new THREE.Frustum()
  private look = new THREE.Matrix4()

  constructor(scene: THREE.Scene, biome: string, night: number, q: Quality) {
    this.biome = biome
    this.night = night
    this.quality = q
    this.trees = new Trees(q)
    this.group.add(this.trees.group)
    this.fleet = new Fleet(this.group, night)
    this.buildings = new Buildings(this.group, q, night)
    // A fixed pool of lights: changing the number would recompile every shader.
    for (let i = 0; i < q.lamps; i++) {
      const l = new THREE.PointLight(0xffc98a, 0, biome === 'city' ? 22 : 14, 1.6)
      l.userData.power = (10 + night * 26) * (biome === 'city' ? 2.6 : 1)
      this.lamps.push(l)
      this.group.add(l)
    }
    scene.add(this.group)
  }

  /**
   * One of each piece that people can build here, while the screen is still covered: the first of its kind needs a shader,
   * and to make that would stop the picture of everybody who is there. Call what you get when the shaders are ready.
   */
  samples(pieces: Pick<Thing, 'kind' | 'size' | 'material'>[]) {
    // Trees are models, and a realm without any does not need to load them.
    const all = pieces.filter(({ kind }) => kind !== 'tree').map((piece, i) => ({ ...piece, id: `sample ${i}` }))
    for (const piece of all) this.add({ ...piece, pos: [0, 0, 0], text: 'Sample' })
    return () => {
      for (const { id } of all) {
        // What is drawn together with others of its kind leaves an empty place behind. These have shaders of their own.
        for (const own of [this.gates.get(id)?.group, this.words.get(id)])
          if (own) this.spare.push(own.removeFromParent())
        this.gates.delete(id)
        this.words.delete(id)
        this.remove(id)
      }
    }
  }

  add(t: Thing) {
    this.remove(t.id)
    this.things.set(t.id, t)
    if (t.net !== undefined) this.slots.set(t.net, t.id)
    const size = new THREE.Vector3(...(t.size ?? (t.kind === 'model' ? [0, 0, 0] : [1, 1, 1])))
    const at = new THREE.Vector3(...t.pos)
    const rot = new THREE.Quaternion().setFromEuler(
      new THREE.Euler((t.rot?.[0] ?? 0) * D, (t.rot?.[1] ?? 0) * D, (t.rot?.[2] ?? 0) * D, 'YXZ'),
    )
    const m = new THREE.Matrix4().compose(at, rot, size)
    const surface = surfaceOf(t.material)
    const tint = t.color || (isPhoto(surface) ? '#ffffff' : defaults[t.kind]) || '#cccccc'
    switch (t.kind) {
      case 'box':
      case 'sphere':
      case 'cylinder':
      case 'ramp':
        this.put(t.id, t.kind, surface, m, tint)
        break
      case 'crate':
        this.put(t.id, 'crate', 'crate', m, tint)
        break
      case 'ball':
        this.put(t.id, 'ball', 'ball', m, tint)
        break
      case 'rock':
        this.put(t.id, 'rock', 'stone', m, tint)
        break
      case 'bounce':
        this.put(t.id, 'bounce', 'pad', m, tint)
        break
      case 'orb':
        this.put(t.id, 'orb', 'orb', m, tint, false)
        break
      case 'tree':
        this.tree(t, at, rot, size.y)
        break
      case 'lamp':
        this.lamp(t, at, rot, size.y, tint)
        break
      case 'sign':
        this.put(t.id, 'box', 'plaster', m, tint)
        if (t.text) this.write(t.id, lettering(t.text, { color: inkOn(tint) }), at, rot, size)
        break
      case 'peergate': {
        const p = new PeerGate(t)
        this.gates.set(gateKey(t.id), p)
        this.group.add(p.group)
        break
      }
      case 'car': {
        const c = new Car(t)
        this.cars.set(t.id, c)
        this.group.add(c.group)
        break
      }
      case 'building':
        this.buildings.add(t)
        break
      case 'model':
        this.model(t, at, rot, size.y)
        break
    }
  }

  /** A PeerGate that is not part of the realm and leads you back to where you came from. */
  addWayBack(t: Omit<Thing, 'id' | 'kind'>) {
    const p = new PeerGate({ ...t, id: BACK, kind: 'peergate' })
    this.gates.set(BACK, p)
    this.group.add(p.group)
  }

  private tree(t: Thing, at: THREE.Vector3, rot: THREE.Quaternion, height: number) {
    const m = new THREE.Matrix4().compose(at, rot, new THREE.Vector3(height, height, height))
    const seed = Math.abs(t.pos[0] * 7.3 + t.pos[2] * 3.1)
    if (this.biome === 'desert' && !t.color) return this.put(t.id, 'cactus', 'leaves', m, '#5f8a4a')
    if (this.biome === 'neon') {
      this.put(t.id, 'trunk', 'wood', m, '#6b4a32')
      const glow = t.color || ['#ff4fd8', '#4fd8ff', '#8f5cff'][Math.floor(seed) % 3]
      return this.put(t.id, 'leaves', 'glow', m, glow)
    }
    const pick = rnd(seed + 2)
    const kind: Species =
      this.biome === 'snow' ? 'pine' : pick < 0.5 ? 'oak' : pick < 0.93 || this.biome === 'island' ? 'ash' : 'aspen'
    // A chosen colour tints the leaves; otherwise each tree differs a little.
    const tint = t.color
      ? new THREE.Color(t.color).multiplyScalar(2.2)
      : new THREE.Color().setScalar(0.85 + rnd(seed + 1) * 0.3)
    this.trees.add({ id: t.id, kind, x: at.x, y: at.y - 0.05, z: at.z, turn: rnd(seed + 3) * 6.28, height, tint })
  }

  private lamp(t: Thing, at: THREE.Vector3, rot: THREE.Quaternion, height: number, tint: string) {
    const plain = () => {
      const m = new THREE.Matrix4().compose(at, rot, new THREE.Vector3(height, height, height))
      this.put(t.id, 'pole', 'metal', m, '#3a3d45')
      this.put(t.id, 'bulb', 'glow', m, tint, false)
    }
    if (t.url) this.model(t, at, rot, height, plain)
    else plain()
    this.bulbs.set(t.id, new THREE.Vector3(at.x, at.y + height * 0.94, at.z))
  }

  /** Words on both sides of a sign. */
  private write(id: string, map: THREE.CanvasTexture, at: THREE.Vector3, rot: THREE.Quaternion, size: THREE.Vector3) {
    const w = Math.min(size.x * 0.92, (size.y * 0.8 * map.image.width) / map.image.height)
    const sheet = new THREE.PlaneGeometry(w, (w * map.image.height) / map.image.width)
    const ink = new THREE.MeshBasicNodeMaterial({ map, transparent: true })
    const front = new THREE.Mesh(sheet, ink)
    front.position.z = size.z / 2 + 0.01
    const back = new THREE.Mesh(sheet, ink)
    back.position.z = -front.position.z
    back.rotation.y = Math.PI
    const both = new THREE.Group().add(front, back)
    both.position.copy(at)
    both.quaternion.copy(rot)
    this.words.set(id, both)
    this.group.add(both)
  }

  /**
   * Repeated models are drawn together too, one draw call per part. If the file does not come, `instead` puts something
   * else there.
   */
  private model(t: Thing, at: THREE.Vector3, rot: THREE.Quaternion, height: number, instead?: () => void) {
    const url = t.url!
    loadModel(url)
      .then(({ parts, box }) => {
        if (this.things.get(t.id) !== t || this.gone) return
        const own = box.max.y - box.min.y
        const tall = Math.max(own, height)
        const c = box.getCenter(new THREE.Vector3())
        const k = height > 0.05 ? height / Math.max(own, 1e-3) : 1
        // Stand it on its base, centred on its position.
        const place = new THREE.Matrix4()
          .compose(at, rot, new THREE.Vector3(k, k, k))
          .multiply(new THREE.Matrix4().makeTranslation(-c.x, -box.min.y, -c.z))
        const shadow = tall > 1.5 || this.quality.name === 'high'
        const [small, large] = { low: [45, 90], medium: [60, 130], high: [110, 190] }[this.quality.name]
        const reach = tall > 3 ? large : small
        parts.forEach(({ geometry, material, matrices }, i) => {
          const make = () => new Batch(this.group, geometry, material, shadow, reach, matrices.length)
          for (const m of matrices) {
            const item = { id: t.id, matrix: place.clone().multiply(m), color: new THREE.Color(1, 1, 1) }
            this.insert(`${url}|${i}`, item, make)
          }
        })
      })
      .catch(() => {
        console.warn('model did not load:', url)
        if (this.things.get(t.id) !== t || this.gone) return
        if (instead) return instead()
        // With a full size it is solid all the same, and nobody should bump into something they cannot see.
        if (!t.size?.every(Boolean)) return
        const m = new THREE.Matrix4().compose(at, rot, new THREE.Vector3(...t.size))
        this.put(t.id, 'box', 'plaster', m.multiply(new THREE.Matrix4().makeTranslation(0, 0.5, 0)), defaults.box)
      })
  }

  private put(id: string, geo: ShapeName, mat: string, matrix: THREE.Matrix4, tint: string, shadow = true) {
    const item = { id, matrix: matrix.clone(), color: new THREE.Color(tint) }
    this.insert(
      `${geo}|${mat}`,
      item,
      () => new Batch(this.group, shape(geo), material(mat, this.quality.detail), shadow && mat !== 'glass'),
    )
  }

  private insert(key: string, item: Item, make: () => Batch) {
    let batch = this.batches.get(key)
    if (!batch) {
      batch = make()
      this.batches.set(key, batch)
    }
    batch.add(item)
    const copies = this.where.get(item.id) ?? []
    copies.push({ batch, item })
    this.where.set(item.id, copies)
  }

  remove(id: string) {
    const t = this.things.get(id)
    if (!t) return
    this.things.delete(id)
    if (t.net !== undefined) this.slots.delete(t.net)
    for (const { batch, item } of this.where.get(id) ?? []) batch.remove(item)
    this.where.delete(id)
    this.hidden.delete(id)
    this.trees.remove(id)
    this.buildings.remove(id)
    this.bulbs.delete(id)
    const gate = this.gates.get(gateKey(id))
    if (gate) erase(gate.group)
    this.gates.delete(gateKey(id))
    this.cars.get(id)?.dispose()
    this.cars.delete(id)
    const words = this.words.get(id)
    if (words) erase(words)
    this.words.delete(id)
  }

  /** Woods outside the playable land. */
  scatter(spots: Spot[]) {
    for (const s of spots)
      this.trees.add({ id: '', ...s, turn: 0, tint: new THREE.Color().setScalar(0.72 + rnd(s.x + s.z) * 0.36) })
  }

  hide(id: string, hidden: boolean) {
    for (const { batch, item } of this.where.get(id) ?? []) {
      item.hidden = hidden
      batch.dirty = true
      this.hidden[hidden ? 'add' : 'delete'](id)
    }
  }

  /** Whether this thing is in the realm and can be seen. */
  shows(id: string) {
    return this.things.has(id) && !this.hidden.has(id)
  }

  /** Position of a crate, ball or car from the network. */
  move(slot: number, x: number, y: number, z: number, qx: number, qy: number, qz: number, qw: number) {
    const id = this.slots.get(slot)
    if (id === undefined) return
    const car = this.cars.get(id)
    if (car) {
      car.group.position.set(x, y, z)
      car.group.quaternion.set(qx, qy, qz, qw)
      return
    }
    const copy = this.where.get(id)?.[0]
    if (!copy) return
    const { matrix } = copy.item
    const e = matrix.elements
    if (e[12] === x && e[13] === y && e[14] === z) return
    this.scl.set(...(this.things.get(id)!.size ?? [1, 1, 1]))
    matrix.compose(this.pos.set(x, y, z), this.rot.set(qx, qy, qz, qw), this.scl)
    copy.batch.dirty = true
  }

  /** The car that the host means by this slot. */
  carIn(slot: number) {
    return this.cars.get(this.slots.get(slot) ?? '')
  }

  /** The car standing at this spot: the one a passenger is sitting in. */
  carAt(x: number, y: number, z: number) {
    let best: Car | undefined,
      near = 9
    for (const c of this.cars.values()) {
      const d = c.group.position.distanceToSquared(this.pos.set(x, y, z))
      if (d < near) {
        near = d
        best = c
      }
    }
    return best
  }

  update(t: number, eye: THREE.Vector3, dt: number, view: THREE.Camera, inside = false) {
    const camera = view.position
    this.sight.setFromProjectionMatrix(
      this.look.multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse),
      view.coordinateSystem,
    )
    this.fleet.update(dt, this.cars.values(), camera, this.sight, inside ? this.mine : undefined)
    this.buildings.sync(camera, this.sight)
    this.trees.update(camera)
    const orbs = this.batches.get('orb|orb')
    if (orbs) {
      for (const it of orbs.items) {
        const o = this.things.get(it.id)!
        it.matrix.compose(
          this.pos.set(o.pos[0], o.pos[1] + Math.sin(t * 2 + o.pos[0]) * 0.12, o.pos[2]),
          this.rot.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, t * 1.6 + o.pos[2]),
          this.scl.set(...(o.size ?? [0.6, 0.6, 0.6])),
        )
      }
      orbs.dirty = true
    }
    for (const b of this.batches.values()) b.sync(camera)
    this.light(eye)
  }

  /** The few real lights go to the lamps nearest to you, and one to the road ahead of your car. */
  private light(eye: THREE.Vector3) {
    const near = [...this.bulbs.values()]
      .map(p => ({ p, d: p.distanceToSquared(eye) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, this.lamps.length)
    this.lamps.forEach((l, i) => {
      l.intensity = near[i] ? l.userData.power * THREE.MathUtils.clamp(1.4 - near[i].d / 1600, 0, 1) : 0
      if (near[i]) l.position.copy(near[i].p)
    })
    const beam = this.lamps.at(-1)
    if (this.mine && this.night > 0.3 && beam) {
      beam.position.set(0, 1.3, -7).applyMatrix4(this.mine.group.matrixWorld)
      beam.intensity = beam.userData.power * 1.3
    }
  }

  /** Which object is under this ray? Used by the build tool. Your own way back has an empty id. */
  pick(origin: THREE.Vector3, dir: THREE.Vector3, max: number) {
    this.ray.set(origin, dir)
    this.ray.far = max
    let best: { id: string; distance: number } | undefined
    const take = (id: string | undefined, distance: number) => {
      if (id !== undefined && (!best || distance < best.distance)) best = { id, distance }
    }
    for (const b of this.batches.values()) {
      if (!b.mesh) continue
      for (const h of this.ray.intersectObject(b.mesh, false)) take(b.shown[h.instanceId!]?.id, h.distance)
    }
    const tree = this.trees.pick(this.ray.ray, max)
    take(tree?.id, tree?.distance ?? 0)
    for (const [key, p] of this.gates)
      for (const h of this.ray.intersectObjects(
        p.group.children.filter(c => !(c as any).isSprite),
        false,
      ))
        take(key === BACK ? '' : p.thing.id, h.distance)
    const house = this.buildings.pick(this.ray.ray, max)
    take(house?.id, house?.distance ?? 0)
    const ball = new THREE.Sphere(new THREE.Vector3(), 1.3),
      touch = new THREE.Vector3()
    for (const [id, c] of this.cars) {
      ball.center.copy(c.group.position).y += 0.6
      if (this.ray.ray.intersectSphere(ball, touch) && touch.distanceTo(origin) < max)
        take(id, touch.distanceTo(origin))
    }
    for (const [id, s] of this.words) for (const h of this.ray.intersectObject(s, true)) take(id, h.distance)
    return best
  }

  dispose() {
    this.gone = true
    for (const b of this.batches.values()) b.drop()
    this.trees.dispose()
    for (const g of this.gates.values()) erase(g.group)
    for (const w of this.words.values()) erase(w)
    for (const c of this.cars.values()) c.dispose()
    for (const thing of this.spare) erase(thing)
    this.fleet.dispose()
    this.buildings.dispose()
  }
}
