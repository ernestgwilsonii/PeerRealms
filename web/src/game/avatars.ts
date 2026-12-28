/** Player characters: realistic people, one draw call each, animated from the network state. */

import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js'
import * as THREE from 'three/webgpu'
import { stand_height } from '../../core/peerrealms_core.js'
import type { Car } from './cars.ts'
import { Crouch } from './crouch.ts'
import { drop, erase } from './drop.ts'
import { gltf } from './gltf.ts'
import { label } from './label.ts'
import type { PlayerInfo } from './types.ts'

const TURN = new THREE.Quaternion(0, 1, 0, 0) // people are modelled facing the other way
/** By animation number. Whoever has 4 to 6 rides, and with 7 (still) and 8 (moving) they duck. */
const clipFor = 'Idle,Walk,Run,Jump,,,,Idle,Walk,,Wave,Dance,Cheer,Yes,No,Clap'.split(',')
/** Takes a value closer to its goal, by one step at most. */
const nearer = (value: number, goal: number, step: number) => value + THREE.MathUtils.clamp(goal - value, -step, step)

export interface Person {
  id: string
  name: string
  moves: 'women' | 'men'
}
interface Move {
  clip: THREE.AnimationClip
  /** Metres per second that the feet travel. */
  pace: number
}
interface Template {
  root: THREE.Object3D
  moves: Map<string, Move>
}

let people: Person[] = []
let detail: 'low' | 'medium' | 'high' = 'high'
const templates = new Map<string, Promise<Template>>()
const moveSets = new Map<string, Promise<THREE.AnimationClip[]>>()

/** The characters this site offers. */
export async function loadPeople(quality: typeof detail) {
  detail = quality
  people = await (await fetch('people/people.json')).json()
  return people
}

/** Which character passer-by `n` is. */
export const crowd = (n: number) => people[n % people.length]?.id ?? ''

/** Loads a character once. An id we do not have becomes one we do, the same one every time. */
export function person(id: string): Promise<Template> {
  const p = people.find(p => p.id === id) ?? people[[...id].reduce((a, c) => a + c.charCodeAt(0), 0) % people.length]
  let t = templates.get(p.id)
  if (!t) {
    t = load(p)
    templates.set(p.id, t)
    t.catch(() => templates.delete(p.id)) // try again next time
  }
  return t
}

async function load(p: Person): Promise<Template> {
  let set = moveSets.get(p.moves)
  if (!set) {
    set = gltf.loadAsync(`people/${p.moves}.glb`).then(g => g.animations)
    moveSets.set(p.moves, set)
    set.catch(() => moveSets.delete(p.moves))
  }
  const [g, clips] = await Promise.all([gltf.loadAsync(`people/${p.id}.glb`), set])
  const root = g.scene
  const near = root.getObjectByName('near') as THREE.SkinnedMesh
  const far = root.getObjectByName('far') as THREE.SkinnedMesh
  const m = near.material as THREE.MeshStandardMaterial
  if (detail === 'low') m.normalMap = null
  if (detail !== 'high') await shrink(m.map!)
  far.material = m
  near.frustumCulled = far.frustumCulled = false
  // Fit the shared moves to this person's height.
  const hips = root.getObjectByName('Bip01')!
  const idle = clips.find(c => c.name === 'Idle')!.tracks.find(t => t.name === 'Bip01.position')!
  const tall = hips.position.y / idle.values[1]
  const moves = new Map(
    clips.map(c => {
      const [name, pace] = c.name.split('@')
      const clip = c.clone()
      for (const t of clip.tracks) if (t.name.endsWith('.position')) t.values = t.values.map(v => v * tall)
      return [name, { clip, pace: Number(pace ?? 0) * tall }]
    }),
  )
  return { root, moves }
}

/** Phones get half-size textures: a quarter of the memory. */
async function shrink(map: THREE.Texture) {
  const img = map.image as ImageBitmap
  map.image = await createImageBitmap(img, {
    resizeWidth: img.width / 2,
    resizeHeight: img.height / 2,
    resizeQuality: 'high',
  })
  map.needsUpdate = true
}

export class Avatar {
  group = new THREE.Group()
  info: PlayerInfo
  private mixer?: THREE.AnimationMixer
  private moves!: Template['moves']
  private actions = new Map<string, THREE.AnimationAction>()
  private current = ''
  private near!: THREE.SkinnedMesh
  private far!: THREE.SkinnedMesh
  private facing = NaN
  private last = new THREE.Vector3()
  private speed = 0
  private lag = 0
  private crouch!: Crouch
  /** How far down somebody is who ducks, from 0 to 1, and how much of that is walking. */
  private low = 0
  private going = 0
  private gone = false
  private tag: THREE.Sprite

  constructor(info: PlayerInfo) {
    this.info = info
    this.tag = label(info.name, { bg: '#141826', color: info.color })
    this.tag.position.y = 1.2
    this.group.add(this.tag)
    person(info.look ?? info.name).then(
      t => this.gone || this.dress(t),
      e => console.warn('character', e),
    )
  }

  private dress(t: Template) {
    const body = cloneSkinned(t.root)
    this.near = body.getObjectByName('near') as THREE.SkinnedMesh
    this.far = body.getObjectByName('far') as THREE.SkinnedMesh
    this.far.skeleton = this.near.skeleton // one set of bones for both
    this.far.visible = false
    body.position.y = -stand_height() // where someone is, is their middle
    this.group.add(body)
    this.moves = t.moves
    this.mixer = new THREE.AnimationMixer(body)
    this.crouch = new Crouch(body)
    this.play('Idle')
  }

  showTag(on: boolean) {
    this.tag.visible = on
  }

  private play(name: string) {
    if (name === this.current) return
    if (!this.mixer) return
    let a = this.actions.get(name)
    if (!a) {
      const clip = this.moves.get(name)?.clip
      if (!clip) return
      a = this.mixer!.clipAction(clip)
      this.actions.set(name, a)
    }
    this.actions.get(this.current)?.fadeOut(0.16)
    a.reset()
      .fadeIn(this.current ? 0.16 : 0)
      .play()
    this.current = name
  }

  update(dt: number, x: number, y: number, z: number, yaw: number, anim: number, eye: THREE.Vector3, shadow: boolean) {
    if (Number.isNaN(this.facing)) {
      this.facing = yaw
      this.last.set(x, y, z)
    }
    const p = this.group.position
    const dx = x - this.last.x,
      dz = z - this.last.z
    const v = Math.hypot(dx, dz) / Math.max(dt, 1e-3)
    this.speed += (Math.min(v, 12) - this.speed) * Math.min(1, dt * 10)
    this.last.set(x, y, z)
    p.set(x, y, z)
    // Face where you walk; at rest, face where you look.
    const goal = v > 0.8 && v < 30 ? Math.atan2(dx, dz) : anim >= 10 ? yaw : this.facing
    const turn = THREE.MathUtils.euclideanModulo(goal - this.facing + Math.PI, Math.PI * 2) - Math.PI
    this.facing += turn * Math.min(1, dt * 12)
    this.group.rotation.set(0, this.facing, 0)
    this.low = nearer(this.low, anim === 7 || anim === 8 ? 1 : 0, dt / 0.2)
    this.going = nearer(this.going, anim === 8 ? 1 : 0, dt / 0.2)
    const down = THREE.MathUtils.smoothstep(this.low, 0, 1)
    this.tag.position.y = 1.2 - 0.65 * down
    const far = p.distanceToSquared(eye)
    this.tag.visible = this.tag.visible && far < 3600
    if (!this.mixer) return
    // Half a push on the stick is a stroll; the normal pace is a jog.
    const name = anim === 1 && this.speed > 2.4 ? 'Jog' : clipFor[anim] || 'Idle'
    this.play(name)
    const pace = this.moves.get(name)?.pace
    const a = this.actions.get(this.current)
    if (a) a.timeScale = pace ? Math.min(anim === 8 ? 2 : 1.7, Math.max(0.5, this.speed / pace)) : 1
    this.far.visible = far > 144
    this.near.visible = !this.far.visible
    this.near.castShadow = this.far.castShadow = shadow
    // Distant players animate less often; nobody can tell.
    this.lag += dt
    if (far < 625 || this.lag > (far < 3600 ? 0.05 : 0.12)) {
      this.crouch.undo()
      this.mixer.update(this.lag)
      if (down) this.crouch.bend(down, this.going)
      this.lag = 0
    }
  }

  /** Sitting in a car: fixed to its seat, tilting with it. */
  ride(dt: number, car: Car, seat: number, eye: THREE.Vector3) {
    const p = this.group.position
    this.play('Sit')
    const hips = this.moves?.get('Sit')?.clip.tracks.find(t => t.name === 'Bip01.position')?.values[1] ?? 50
    p.fromArray(car.seat(seat))
    p.y -= hips / 100 - stand_height()
    p.applyQuaternion(car.group.quaternion).add(car.group.position)
    this.group.quaternion.copy(car.group.quaternion).multiply(TURN)
    this.facing = NaN
    this.tag.position.y = 1.35
    const far = p.distanceToSquared(eye)
    this.tag.visible = this.tag.visible && far < 3600
    this.low = this.going = 0
    if (!this.mixer) return
    this.far.visible = far > 144
    this.near.visible = !this.far.visible
    this.near.castShadow = this.far.castShadow = false // the car's shadow covers it
    this.crouch.undo()
    this.mixer.update(dt)
  }

  dispose() {
    this.gone = true
    this.mixer?.stopAllAction()
    this.near?.skeleton.dispose()
    erase(this.tag)
    drop(this.group)
  }
}
