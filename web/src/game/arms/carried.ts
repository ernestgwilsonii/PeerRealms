/** What somebody holds, as others see it: the thing itself with the parts of it that move, and the string of a bow. */
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { attribute, color, mrt, uv, vec4 } from 'three/tsl'
import * as THREE from 'three/webgpu'
import { drop } from '../drop.ts'
import { DRAWN, type Hold, type Holding } from './hold.ts'
import { type ArmId, arrow, glow, material, model, sack, TIPS } from './models.ts'

/** How far the slide of a pistol and the bolt of a rifle go back, in metres. */
const SLIDES: Partial<Record<ArmId, number>> = { pistol: 0.035, rifle: 0.06 }
/** The hand has the next arrow when loading has got so far. */
const ARROW_FROM = 0.4
/** How thick the string of the bow is. It is thicker than a real one, or nobody would see it on a phone. */
const STRING = 0.0022
/** So far to the left of the string the arrow lies on the bow. */
const BESIDE = 0.0065

/** From tip to tip, by way of the arrow. Only the ring in the middle ever moves. */
function string() {
  const [top, low] = TIPS
  const rings = [top, [0, 0, 0], low] as const
  const at = rings.flatMap(([x, y, z]) =>
    [0, 1, 2, 3].flatMap(i => [x + STRING * [1, 0, -1, 0][i], y, z + STRING * [0, 1, 0, -1][i]]),
  )
  const way = rings.flatMap(() => [0, 1, 2, 3].flatMap(i => [[1, 0, -1, 0][i], 0, [0, 1, 0, -1][i]]))
  const shape = new THREE.BufferGeometry()
  shape.setAttribute('position', new THREE.BufferAttribute(new Float32Array(at), 3).setUsage(THREE.DynamicDrawUsage))
  shape.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(way), 3))
  shape.setAttribute('color', new THREE.BufferAttribute(new Float32Array(36).fill(0.72), 3))
  shape.setAttribute(
    'feel',
    new THREE.BufferAttribute(
      new Float32Array(24).map((_, i) => (i % 2 ? 0.7 : 0)),
      2,
    ),
  )
  shape.setIndex(
    [0, 1].flatMap(ring =>
      [0, 1, 2, 3].flatMap(i => {
        const [a, b] = [ring * 4 + i, ring * 4 + ((i + 1) % 4)]
        return [a, b, a + 4, b, b + 4, a + 4]
      }),
    ),
  )
  // Wherever it is drawn to, it stays in here.
  shape.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, -DRAWN / 200), 1)
  return shape
}

const stills = new Map<ArmId, THREE.BufferGeometry>()
/** All of it as one shape, the way it is while nothing on it moves. */
function still(id: ArmId) {
  let shape = stills.get(id)
  if (!shape) {
    const { body, slide, magazine, support } = model(id)
    const lies = () => arrow().clone().translate(BESIDE, support[1], support[2])
    const more = id === 'bow' ? [string(), lies()] : id === 'lamp' ? [glow()] : []
    shape = mergeGeometries([body, slide, magazine, ...more].filter(s => !!s))!
    stills.set(id, shape)
  }
  return shape
}

const at = new THREE.Vector3()

const mesh = (shape: THREE.BufferGeometry, look: THREE.Material = material()) => new THREE.Mesh(shape, look)

/** It needs no light of its own to show that it is on: that would make every surface in the realm new. */
const shining = material().clone()
shining.emissiveNode = attribute<'vec3'>('color', 'vec3').mul(color('#ff7a14')).mul(1.6)
/** The air around it glows too, so that you can see it by day. */
const haze = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, fog: false })
haze.blending = THREE.AdditiveBlending
haze.colorNode = color('#ff8420')
haze.opacityNode = uv().sub(0.5).length().mul(2).oneMinus().max(0).pow(2)
haze.mrtNode = mrt({ normal: vec4(0), emissive: vec4(0) })
function halo() {
  const sprite = new THREE.Sprite(haze)
  sprite.position.set(0, -0.18, 0)
  sprite.scale.setScalar(0.6)
  return sprite
}

const FLAT: ReadonlySet<string> = new Set<ArmId>(['pistol', 'rifle', 'bow'])
const known: ReadonlySet<string> = new Set<ArmId>(['pistol', 'rifle', 'bow', 'lamp', 'barrel'])
const box = new THREE.Box3()

/** Something that lies on the ground, with its lowest point at 0. What nobody can hold in their hands is in a sack. */
export function laid(id: string) {
  const thing = new THREE.Group()
  const shape = mesh(known.has(id) ? still(id as ArmId) : sack())
  if (FLAT.has(id)) shape.rotation.set(0, 0, Math.PI / 2)
  shape.position.y = -box.setFromObject(shape).min.y
  shape.castShadow = true
  return thing.add(shape)
}

interface Parts {
  /** Most of the time this is enough: one call to the graphics card for each player, and not three. */
  still: THREE.Mesh
  moving: THREE.Group
  slide?: THREE.Mesh
  magazine?: THREE.Mesh
  muzzle: THREE.Vector3
}

export class Carried {
  readonly group = new THREE.Group()
  private all: Record<ArmId, Parts>
  private string = string()
  private arrow = mesh(arrow())
  private now?: Parts
  private shaded = false

  constructor() {
    const parts = (id: ArmId): Parts => {
      const { body, slide, magazine, muzzle } = model(id)
      const [a, b] = [slide, magazine].map(shape => shape && mesh(shape))
      const moving = new THREE.Group().add(mesh(body))
      for (const part of [a, b]) if (part) moving.add(part)
      const whole = mesh(still(id))
      moving.visible = whole.visible = false
      this.group.add(whole, moving)
      return { still: whole, moving, slide: a, magazine: b, muzzle: new THREE.Vector3(...muzzle) }
    }
    this.all = {
      pistol: parts('pistol'),
      rifle: parts('rifle'),
      bow: parts('bow'),
      lamp: parts('lamp'),
      barrel: parts('barrel'),
    }
    this.all.bow.moving.add(mesh(this.string), this.arrow)
    this.all.lamp.moving.add(mesh(glow(), shining), halo())
  }

  /** Whether it throws a shadow, as the one who holds it does. */
  set shadow(on: boolean) {
    if (on === this.shaded) return
    this.shaded = on
    this.group.traverse(part => {
      // The glow around a lamp is light. With a shadow of its own there would be a dark square on the ground.
      if (!(part as THREE.Sprite).isSprite) part.castShadow = on
    })
  }

  /** Puts it into the hands, which know where it is in centimetres from the ground below the body. */
  show(
    now: Holding | undefined,
    { place, off, racked }: Pick<Hold, 'place' | 'off' | 'racked'>,
    feet: number,
    { lit = false, bare = false } = {},
  ) {
    this.now = now && this.all[now.what]
    const moves = !!now && (now.draw > 0 || now.load > 0 || now.kick > 0 || lit || (bare && now.what === 'bow'))
    for (const parts of Object.values(this.all)) {
      parts.still.visible = parts === this.now && !moves
      parts.moving.visible = parts === this.now && moves
    }
    if (!now || !this.now) return
    this.group.position.copy(place.at).multiplyScalar(0.01).y -= feet
    this.group.quaternion.copy(place.turn)
    const { slide, magazine } = this.now
    if (slide) slide.position.z = -SLIDES[now.what]! * Math.max(racked, Math.min(1, now.kick * 2))
    magazine?.position.copy(off).multiplyScalar(0.01)
    if (now.what === 'bow') {
      this.pull(now.draw)
      this.arrow.position.add(at.copy(off).multiplyScalar(0.01))
      this.arrow.visible = now.load ? now.load > ARROW_FROM : !bare
    }
  }

  private pull(draw: number) {
    const [, y, z] = model('bow').support
    const back = z - (draw * DRAWN) / 100
    const at = this.string.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < 4; i++) at.setXYZ(4 + i, STRING * [1, 0, -1, 0][i], y, back + STRING * [0, 1, 0, -1][i])
    at.needsUpdate = true
    this.arrow.position.set(BESIDE, y, back)
  }

  /** Where a shot leaves it, in the realm. */
  muzzle(out: THREE.Vector3) {
    this.group.updateWorldMatrix(true, false)
    return out.copy(this.now?.muzzle ?? out.set(0, 0, 0)).applyMatrix4(this.group.matrixWorld)
  }

  dispose() {
    this.string.dispose()
    drop(this.group)
  }
}
