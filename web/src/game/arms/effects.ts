/** What leaves a weapon: its flash, the streak of a bullet or an arrow, and what they do where they land. */
import {
  attribute,
  cameraPosition,
  instanceIndex,
  mix,
  mrt,
  positionLocal,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import * as THREE from 'three/webgpu'
import { matte } from '../matte.ts'
import { bumps } from '../noise.ts'
import type { Fires } from './held.ts'
import { ARROW, arrow, material } from './models.ts'

export interface Flight {
  what: Fires
  /** Where it leaves the weapon and where it ends, in the realm, in metres. */
  from: THREE.Vector3
  to: THREE.Vector3
  /** Which way the surface faces that it hits. Without one it flies off into the distance and hits nothing. */
  normal?: THREE.Vector3
  /** What it hits can be pushed or falls over, so a mark would hang in the air later. None stays there. */
  moves?: boolean
  /** Whether the surface is still there. Its mark and its arrow go with it. */
  there?: () => boolean
  /**
   * Whether something is there, from here in this direction and no farther away than that. A mark that is larger than
   * life finds out with it where its surface ends. Without it, it would hang over the edge.
   */
  solid?: (from: THREE.Vector3, way: THREE.Vector3, far: number) => boolean
  /** The colour of the surface there, for the dust, such as '#8d8678'. */
  dust?: string
  /** Called once, when it arrives. */
  land?: () => void
}

/** A shot on its way, or an arrow that has arrived. */
interface Shot extends Flight {
  way: THREE.Vector3
  far: number
  /** Since it was fired, in seconds and in pictures. */
  age: number
  seen: number
  /** How old it was when it arrived. */
  landed?: number
}

/** In metres per second. */
const SPEED: Record<Fires, number> = { pistol: 125, rifle: 145, bow: 45 }
const GRAVITY = 9.81
/** Nothing shoots as far as that, in metres. */
const FARTHEST = 1000
/** The streak of a bullet: how long it is in metres, and how wide at least in CSS pixels. */
const STREAK = 7
const LEAST = 7
/** How wide a flash is, in metres, and how long it lasts, in seconds. */
const FLASH = { pistol: 0.4, rifle: 0.55, bow: 0 }
const BLINK = 0.055
/** How wide a mark is at least, in CSS pixels, and how many times larger than life that can make it. */
const SPOT = 9
const LARGER = 4
/** How far the point of an arrow goes in, in metres. */
const DEEP = 0.08
/** How long the pale streak behind an arrow is, in metres. */
const WAKE = 3
/** How long an arrow falls that cannot stay, in seconds. */
const FALL = 0.6
/** How often it looks whether the surfaces are still there, in seconds. */
const CHECK = 0.25

/** So many of each can be there at once. After that the oldest makes room. */
const BULLETS = 160
const ARROWS = 64
const STUCK = 20
const BITS = 512
const MARKS = 60

const X = new THREE.Vector3(1, 0, 0)
const Y = new THREE.Vector3(0, 1, 0)
const Z = new THREE.Vector3(0, 0, 1)
/** Eight ways from the middle of a mark to its rim. */
const RIM = Array.from({ length: 8 }, (_, i) => X.clone().applyAxisAngle(Z, (i * Math.PI) / 4))
/** Mixed into every dust, because it has to show in front of the surface that it comes from. */
const SAND = new THREE.Color('#b0a084')

const a = new THREE.Vector3()
const b = new THREE.Vector3()
const v = new THREE.Vector3()
const w = new THREE.Vector3()
const along = new THREE.Vector3()
const across = new THREE.Vector3()
const up = new THREE.Vector3()
const size = new THREE.Vector3()
const turn = new THREE.Quaternion()
const more = new THREE.Quaternion()
const tint = new THREE.Color()
const m = new THREE.Matrix4()

const { clamp, lerp } = THREE.MathUtils
const some = (least: number, most: number) => least + Math.random() * (most - least)

/** Where you look from in this picture, and how much a CSS pixel covers one metre away from you. */
const eye = { at: new THREE.Vector3(), turn: new THREE.Quaternion(), ahead: new THREE.Vector3(), pixel: 0 }
/** How far something is ahead of you, but never nothing. */
const depth = (p: THREE.Vector3) => Math.max(0.1, v.subVectors(p, eye.at).dot(eye.ahead))

const gone = (s: Shot) => s.age * SPEED[s.what]
/** Where the streak of a bullet begins. Also from close by it takes three pictures until all of it has arrived. */
const tail = (s: Shot) => Math.min((s.far * (s.seen - 1)) / 3, Math.max(0, gone(s) - STREAK))
const flashes = (s: Shot) => s.age < BLINK || s.seen < 3

const since = (s: Shot) => (s.landed === undefined ? 0 : s.age - s.landed)
const sticks = (s: Shot) => s.landed !== undefined && !!s.normal && !s.moves
const vanished = (s: Shot) => s.landed !== undefined && (!s.normal || (!!s.moves && since(s) > FALL))
const lost = (there: Flight['there']) => !!there && !there()

/**
 * Lays a strip from `a` to `b` into `m`, turned to you. It has a least width on the screen, at both ends. Returns how
 * much of its width that is at either end, and how often its width goes into its length.
 */
function strip(wide: number, least = 0): [number, number, number] {
  const [da, db] = [depth(a), depth(b)]
  const [wa, wb] = [Math.max(wide, least * eye.pixel * da), Math.max(wide, least * eye.pixel * db)]
  const most = Math.max(wa, wb)
  const long = w.subVectors(a, eye.at).divideScalar(da).distanceTo(v.subVectors(b, eye.at).divideScalar(db))
  along.subVectors(b, a)
  w.addVectors(a, b).multiplyScalar(0.5).sub(eye.at)
  across.crossVectors(w, along)
  if (across.lengthSq() < 1e-9) across.copy(X).applyQuaternion(eye.turn)
  up.crossVectors(across.normalize(), w).normalize()
  // What flies straight away from you would be too short to see. It is at least as long as it is wide.
  const missing = Math.max(0, wb / db - long) * Math.max(0.1, w.dot(eye.ahead))
  m.makeBasis(across.multiplyScalar(most), along.addScaledVector(up, missing), w.negate())
  m.setPosition(v.copy(a).addScaledVector(up, -missing / 2))
  return [wa / most, wb / most, Math.max(1, (long * db) / wb)]
}

/** Puts an arrow into `m`. Its point flies in a slight arc, and all of it points where it flies. */
function aim(shot: Shot) {
  const { from, way, far, normal, moves } = shot
  const k = far ? Math.min(1, gone(shot) / far) : 1
  const steep = Math.min((GRAVITY * far) / (2 * SPEED.bow ** 2), 0.12)
  const late = since(shot)
  a.copy(from)
    .addScaledVector(way, far * k)
    .addScaledVector(Y, steep * far * k * (1 - k))
  along
    .copy(way)
    .addScaledVector(Y, steep * (1 - 2 * k))
    .normalize()
  turn.setFromUnitVectors(Z, along)
  let large = 1
  if (normal && !moves) {
    a.addScaledVector(along, DEEP * k)
    turn.multiply(more.setFromAxisAngle(X, 0.07 * Math.exp(-late / 0.12) * Math.sin(late * 80)))
  } else if (normal) {
    a.addScaledVector(normal, 1.5 * late).addScaledVector(Y, (-GRAVITY * late ** 2) / 2)
    turn.multiply(more.setFromAxisAngle(X, -9 * late))
    large = 1 - (late / FALL) ** 3
  }
  a.addScaledVector(v.copy(Z).applyQuaternion(turn), -ARROW * large)
  m.compose(a, turn, size.setScalar(large))
}

/**
 * How many times larger a mark can become with all of its rim on the surface. Beside an edge it has to give way for
 * that, so this moves `at` there. On what is thin it stays as it is. `turn` is how it lies.
 */
function room(at: THREE.Vector3, normal: THREE.Vector3, wide: number, solid: NonNullable<Flight['solid']>) {
  along.copy(normal).negate()
  let large = LARGER
  for (let i = 0; i < 9 && large > 1; i++) {
    const far = 0.4 * wide * large
    let missing = 0
    across.set(0, 0, 0)
    for (const one of RIM) {
      w.copy(one).applyQuaternion(turn)
      a.copy(at).addScaledVector(w, far).addScaledVector(normal, 0.1)
      if (solid(a, along, 0.3)) continue
      across.sub(w)
      missing++
    }
    if (missing < 2) return large
    // Where it ends on both sides, there is nowhere to go. Smaller steps each time, or it would swing to and fro.
    if (across.length() < 1.5) large--
    else at.addScaledVector(across, far / (4 + i))
  }
  return 1
}

/**
 * Room for so many copies of a shape, drawn with a single call. All of it is there from the start: anything new for the
 * graphics card would make the picture stutter.
 */
function copies(shape: THREE.BufferGeometry, look: THREE.Material, room: number, order = 0) {
  const mesh = new THREE.InstancedMesh(shape, look, room)
  mesh.frustumCulled = false
  mesh.renderOrder = order
  // All are too small to see. The first picture, which nobody sees, makes ready only what it draws: so it draws one.
  m.makeScale(0, 0, 0)
  for (let i = 0; i < room; i++) mesh.setMatrixAt(i, m)
  mesh.count = 1
  return mesh
}
/** The same for a flat shape of our own, with four numbers for each copy that its shader reads as `how`. */
function cards(look: THREE.Material, room: number, order: number, dyed = true) {
  const shape = new THREE.PlaneGeometry()
  shape.setAttribute('how', new THREE.InstancedBufferAttribute(new Float32Array(room * 4), 4))
  const mesh = copies(shape, look, room, order)
  if (!dyed) return mesh
  mesh.setColorAt(0, tint)
  mesh.receiveShadow = true
  return mesh
}
/** Puts a copy where `m` says. If its kind is dyed, it gets the colour `tint`. */
function put(mesh: THREE.InstancedMesh, i: number, ...how: number[]) {
  mesh.setMatrixAt(i, m)
  mesh.instanceMatrix.needsUpdate = true
  if (mesh.instanceColor) {
    mesh.setColorAt(i, tint)
    mesh.instanceColor.needsUpdate = true
  }
  if (!how.length) return
  const all = mesh.geometry.attributes.how as THREE.InstancedBufferAttribute
  all.set(how, i * 4)
  all.needsUpdate = true
}

const how: any = attribute('how', 'vec4')
/** From -1 to 1 across a card and along it. */
const p: any = uv().sub(0.5).mul(2)
/** Leaves the shapes behind alone, or the shade in corners would treat dust as solid. */
const thin = (glow: any = vec4(0)) => mrt({ normal: vec4(0), emissive: glow })

/**
 * Flashes and bullets: white hot inside, and orange around that, which also shows in front of a bright sky. Less than
 * nothing in `how.w` is the pale air behind an arrow.
 */
function fireLook() {
  const look = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false })
  const y: any = uv().y
  const far = p.length()
  // A bullet glows at its round head. Its tail is thin, and cooler.
  const wide = mix(how.x, how.y, y).mul(mix(0.2, 1, y))
  const head = y.oneMinus().mul(how.z).mul(2).oneMinus().max(0)
  const bullet = vec2(p.x.div(wide), head).length().oneMinus().max(0)
  // A flash has other rays each time, and a glow around them.
  const ray = bumps(p.add(0.001).normalize().mul(2.4).add(how.x.mul(31)))
  const flash = far.div(ray.mul(0.75).add(0.6).clamp(0.2, 1)).oneMinus().max(0)
  const glow = far.oneMinus().max(0).pow(2).mul(0.5)
  const flies = how.z.greaterThan(0.5).toFloat()
  const heat: any = mix(flash.smoothstep(0, 0.7).pow(2), bullet.smoothstep(0.4, 0.75).mul(y.smoothstep(0, 0.7)), flies)
  const pale = how.w.lessThan(0).toFloat()
  const light = mix(mix(vec3(1.9, 0.18, 0), vec3(9, 6, 2), heat), vec3(1.4), pale)
  // Sharp edges, because the sky is so bright that it shines through anything soft. Only air is soft.
  const streak = mix(bullet.smoothstep(0, 0.2), bullet, pale).mul(y.smoothstep(0, 0.45))
  const seen = mix(flash.smoothstep(0, 0.12).max(glow), streak, flies)
  look.colorNode = light
  look.opacityNode = seen.mul(how.w.abs())
  look.mrtNode = thin(vec4(light, look.opacityNode as any))
  return look
}

/** Dust and chips. The light falls on a puff as on a ball. */
function dustLook() {
  const look = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, roughness: 1 })
  const seed = how.y.mul(31)
  const lumps = bumps(p.mul(1.6).add(seed))
    .mul(0.25)
    .add(bumps(p.mul(4).add(seed)).mul(0.15))
  const edge = p.length().mul(lumps.add(1.4))
  const [puff, chip] = [edge.smoothstep(0.3, 1), edge.smoothstep(0.75, 0.85)]
  look.opacityNode = mix(puff, chip, how.z).oneMinus().mul(how.x)
  look.normalNode = vec3(p.x, p.y.add(0.6), 0.8).normalize()
  look.mrtNode = thin()
  matte(look)
  return look
}

/**
 * A dark hole where the surface has broken off around it, none like the other. It is at least as wide as `least` for
 * each metre that you are away, or nobody would see it. `how.x` is its real width plus how many times larger it can
 * become, and the rest is the place around which it grows.
 */
function markLook(least: any) {
  const look = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, roughness: 1 })
  const wide = how.x.fract()
  const seed = wide.mul(250)
  const far = p.length()
  const torn = bumps(p.div(far.add(0.05)).mul(2.6).add(seed))
  const grain = bumps(p.mul(6).add(seed))
  const edge = far.mul(torn.mul(0.22).add(1.22)).add(grain.mul(0.07))
  const rim = edge.smoothstep(0.4, 0.68)
  look.colorNode = mix(vec3(0.01), grain.mul(0.4).add(0.9), rim)
  // Each is there twice, the second time only its hole. All holes lie on top of all rims, or the newest rim would hide
  // the others beside it.
  const hole = instanceIndex.greaterThanEqual(MARKS).toFloat()
  look.opacityNode = mix(edge.smoothstep(0.75, 1), rim, hole).oneMinus()
  const large = least.mul(cameraPosition.distance(how.yzw)).div(wide.max(0.1)).clamp(1, how.x.floor())
  // A little closer to you than its surface, or the two would flicker. It stays at the same place on the screen.
  look.positionNode = mix(mix(how.yzw, positionLocal, large), cameraPosition, 0.002)
  look.mrtNode = thin()
  matte(look)
  return look
}

/** A puff of dust or a chip. All of them are made at the start and used again and again. */
const bit = () => ({
  at: new THREE.Vector3(),
  go: new THREE.Vector3(),
  tint: new THREE.Color(),
  chip: false,
  small: 0,
  large: 0,
  spin: 0,
  life: 0,
  age: 0,
  seed: 0,
})

export class Effects {
  readonly group = new THREE.Group()
  private fires = cards(fireLook(), BULLETS * 2 + ARROWS, 7, false)
  private dust = cards(dustLook(), BITS, 6)
  private least = uniform(0)
  private marks = cards(markLook(this.least), MARKS * 2, 1)
  private quiver = copies(arrow(), material(), ARROWS)
  private bullets: Shot[] = []
  /** Those that fly, fall or stick somewhere, the oldest first. */
  private arrows: Shot[] = []
  private bits = Array.from({ length: BITS }, bit)
  /** How many bits and marks there have been. */
  private blown = 0
  private made = 0
  /** For each mark whether its surface is still there, and how long until it looks again, in seconds. */
  private there: Flight['there'][] = []
  private rest = CHECK

  constructor() {
    this.fires.geometry.translate(0, 0.5, 0)
    this.quiver.receiveShadow = true
    this.group.add(this.fires, this.dust, this.marks, this.quiver)
  }

  /** The places are copied, so whoever calls this can use theirs again. */
  fire({ what, from, to, normal, moves, there, solid, dust, land }: Flight) {
    const way = to.clone().sub(from)
    const far = way.length()
    // Broken, or from a host that cheats.
    if (!(far < FARTHEST)) return
    const [list, room] = what === 'bow' ? [this.arrows, ARROWS] : [this.bullets, BULLETS]
    if (list.length >= room) this.arrive(list.shift()!)
    list.push({
      what,
      from: from.clone(),
      to: to.clone(),
      normal: normal?.lengthSq() ? normal.clone().normalize() : undefined,
      moves,
      there,
      solid,
      dust,
      land,
      way: far ? way.divideScalar(far) : way.copy(Z),
      far,
      age: 0,
      seen: 0,
    })
  }

  /** Once for each picture. `height` is how high the picture is on the screen, in CSS pixels. */
  update(dt: number, view: THREE.PerspectiveCamera, height: number) {
    eye.at.copy(view.position)
    eye.turn.copy(view.quaternion)
    eye.ahead.copy(Z).negate().applyQuaternion(eye.turn)
    eye.pixel = 2 / (view.projectionMatrix.elements[5] * Math.max(1, height))
    // The list is a new one, because whoever hears that a shot has landed may fire the next.
    for (const shot of [...this.bullets, ...this.arrows]) {
      shot.age += dt
      shot.seen++
      if (gone(shot) >= shot.far) this.arrive(shot)
    }
    this.rest -= dt
    if (this.rest <= 0) this.check()
    this.showBullets()
    this.showArrows()
    this.showDust(dt)
    this.least.value = SPOT * eye.pixel
    this.marks.count = this.made && MARKS * 2
  }

  dispose() {
    for (const mesh of [this.fires, this.dust, this.marks]) {
      mesh.geometry.dispose()
      ;(mesh.material as THREE.Material).dispose()
    }
    // The arrow and its material belong to everybody who holds a bow.
    for (const mesh of [this.fires, this.dust, this.marks, this.quiver]) mesh.dispose()
  }

  private arrive(shot: Shot) {
    if (shot.landed !== undefined) return
    shot.landed = shot.age
    if (lost(shot.there)) shot.moves = true
    if (shot.normal) this.burst(shot, shot.normal)
    if (shot.normal && !shot.moves) this.mark(shot, shot.normal)
    const stuck = this.arrows.filter(sticks)
    if (stuck.length > STUCK) this.arrows.splice(this.arrows.indexOf(stuck[0]), 1)
    shot.land?.()
  }

  /** Doors open, and people take away what they have built. What is on it goes too: marks at once, and arrows fall. */
  private check() {
    this.rest = CHECK
    for (const [i, there] of this.there.entries()) {
      if (!lost(there)) continue
      this.there[i] = undefined
      m.makeScale(0, 0, 0)
      this.lay(i)
    }
    for (const shot of this.arrows)
      if (sticks(shot) && lost(shot.there)) Object.assign(shot, { moves: true, landed: shot.age })
  }

  /** Dust and chips fly out of the surface. The dust makes a cone: what is faster is smaller. */
  private burst({ what, to, dust }: Shot, normal: THREE.Vector3) {
    const strong = what === 'bow' ? 0.7 : 1
    for (let i = 0; i < 7; i++) {
      const one = this.bits[this.blown++ % BITS]
      const chip = i > 2
      const speed = chip ? some(1.5, 3.5) : 0.4 + i * some(0.8, 1.2)
      one.at.copy(to).addScaledVector(normal, 0.03)
      one.go.randomDirection().multiplyScalar(chip ? some(0.5, 2) : 0.4)
      one.go.addScaledVector(normal, speed - Math.min(0, one.go.dot(normal)))
      one.tint.set(dust ?? SAND).lerp(SAND, 0.65)
      if (chip) one.tint.multiplyScalar(some(0.4, 1.1))
      one.chip = chip
      one.small = strong * (chip ? some(0.025, 0.05) : 0.25)
      one.large = chip ? one.small : strong * (some(1.2, 1.5) - i * 0.3)
      one.spin = chip ? some(-12, 12) : 0
      one.life = chip ? some(0.5, 0.8) : some(0.45, 0.65)
      one.age = 0
      one.seed = Math.random()
    }
  }

  private mark({ what, to, dust, there, solid }: Shot, normal: THREE.Vector3) {
    turn.setFromUnitVectors(Z, normal).multiply(more.setFromAxisAngle(Z, some(0, 6.3)))
    const wide = (what === 'bow' ? 0.7 : 1) * some(0.22, 0.28)
    m.compose(v.copy(to).addScaledVector(normal, 0.003), turn, size.setScalar(wide))
    tint.set(dust ?? SAND).lerp(SAND, 0.5)
    const large = solid ? room(b.copy(v), normal, wide, solid) : LARGER
    // Growing around this place takes it to where there is room.
    if (solid && large > 1) v.addScaledVector(b.sub(v), 1 / (1 - large))
    const i = this.made++ % MARKS
    this.lay(i, large + wide, v.x, v.y, v.z)
    this.there[i] = there
  }

  /** A mark, and its hole once more. */
  private lay(i: number, ...how: number[]) {
    put(this.marks, i, ...how)
    put(this.marks, i + MARKS, ...how)
  }

  private showBullets() {
    let n = 0
    this.bullets = this.bullets.filter(s => tail(s) < s.far || flashes(s))
    for (const shot of this.bullets) {
      const { what, from, way, far, normal, seen } = shot
      if (flashes(shot)) {
        const pixel = eye.pixel * depth(from)
        const wide = clamp(FLASH[what], 18 * pixel, 110 * pixel) * (1.1 - seen * 0.1)
        a.copy(from).addScaledVector(way, -0.2 * wide)
        b.copy(from).addScaledVector(way, wide)
        strip(wide)
        put(this.fires, n++, some(0.1, 1), 1, 0, 1)
      }
      // After the flash, or that would hide it from whoever looks along the weapon.
      if (tail(shot) < far) {
        const head = Math.min(far, gone(shot))
        a.copy(from).addScaledVector(way, tail(shot))
        b.copy(from).addScaledVector(way, head)
        // One that hits nothing burns out on its way.
        put(this.fires, n++, ...strip(0.03, LEAST), normal ? 1 : 1 - (head / far) ** 3)
      }
    }
    // An arrow that flies away from you is too thin to see. The air behind it shows where it is.
    for (const shot of this.arrows) {
      if (shot.landed !== undefined) continue
      aim(shot)
      b.copy(a)
      a.addScaledVector(along, -clamp(gone(shot) - ARROW, 0, WAKE))
      put(this.fires, n++, ...strip(0.04, 9), -0.8)
    }
    this.fires.count = n
  }

  private showArrows() {
    this.arrows = this.arrows.filter(s => !vanished(s))
    const calm = this.arrows.every(s => sticks(s) && since(s) > 1)
    if (calm && this.quiver.count === this.arrows.length) return
    this.quiver.count = this.arrows.length
    for (const [i, shot] of this.arrows.entries()) {
      aim(shot)
      put(this.quiver, i)
    }
  }

  private showDust(dt: number) {
    let n = 0
    for (const one of this.bits) {
      if (one.age >= one.life) continue
      const k = one.age / one.life
      // The air slows them down.
      a.copy(one.at).addScaledVector(one.go, one.age * (1 - k / 2))
      if (one.chip) a.y -= (GRAVITY * one.age ** 2) / 2
      const pixel = eye.pixel * depth(a)
      const wide = clamp(lerp(one.small, one.large, k * (2 - k)), 2 * pixel, 130 * pixel)
      // Closer to you, and smaller by as much, or the wall behind it would cut it off.
      const near = Math.min(0.5, wide / 2 / a.distanceTo(eye.at))
      turn.copy(eye.turn).multiply(more.setFromAxisAngle(Z, one.spin * one.age))
      m.compose(a.lerp(eye.at, near), turn, size.setScalar(wide * (1 - near)))
      tint.copy(one.tint)
      put(this.dust, n++, Math.min(1, (1 - k) * (one.chip ? 3 : 1.5)), one.seed, Number(one.chip), 0)
      one.age += dt
    }
    this.dust.count = n
  }
}
