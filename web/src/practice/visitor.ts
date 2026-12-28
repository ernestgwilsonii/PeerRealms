/**
 * You, where people practise. It ties the small armoury to the things that stand there, by their ids, and lets you see
 * what you hold and hit.
 */
import * as THREE from 'three/webgpu'
import { eye_height } from '../../core/peerrealms_core.js'
import type { Doing } from '../game/arms/arms.ts'
import { laid } from '../game/arms/carried.ts'
import type { Fires, Held } from '../game/arms/held.ts'
import type { ArmsSound } from '../game/arms/sounds.ts'
import { drop } from '../game/drop.ts'
import type { Session } from '../game/session.ts'
import type { Ability } from '../input/actions.ts'
import type { Ask, Weapon } from '../input/mechanics.ts'
import type { Pull } from '../input/trigger.ts'
import { Armoury, Player } from './armoury.ts'

/** From how near you can reach something, in metres. */
const REACH = 3
/** So far from you lies what you put down, and so far from its middle nothing else, in metres, if there is room. */
const AHEAD = 0.8
const APART = 0.39
/** Where we look for room, in radians to the right of where you look. What lies straight ahead your own body hides. */
const SIDES = [1, -1, 0.5, -0.5, 0, 1.5, -1.5, 2, -2, 2.5, -2.5, 3]
/** Each fourth step we look whether something still lies on anything. If not, it falls so far at once, in metres. */
const LOOKS = 4
const FALLS = 0.25
/** Nobody stands higher above the ground than this, in metres. */
const HIGH = 500
/** So long what you hold stays at your eye after a shot, in steps. */
const STAYS = 72
/** You always have so many rounds left after loading. Nobody should have to stop practising. */
const PLENTY = 60
/**
 * How far beside the middle of the crosshair a shot can land, in radians: when you aim, and when you do not. All in one
 * place would look like nothing after the first. While the weapon still jumps from the last shot, the next one strays up
 * to twice as far, and so does an arrow from a slack string.
 */
const STRAYS: Record<Fires, [aimed: number, free: number]> = {
  pistol: [0.002, 0.009],
  rifle: [0.003, 0.01],
  bow: [0.002, 0.007],
}

const from = new THREE.Vector3()
const way = new THREE.Vector3()
const DOWN = new THREE.Vector3(0, -1, 0)

/** "open:door" is about the thing "door". */
const about = (target: string) => target.split(':')[1]

/** What a visitor needs of the page. */
export interface Eyes {
  camera: THREE.Camera
  look: { readonly yaw: number }
  /** Whether you crouch. */
  low(): boolean
  tell(text: string, ms?: number): void
  /** A shot of yours has hit a target. */
  hit(): void
  sound(): Pick<ArmsSound, 'click' | 'load' | 'draw' | 'take'> | undefined
}

export class Visitor extends Player {
  override readonly can: readonly Ability[] = ['weapons', 'inventory', 'slots', 'carry']
  private s: Session
  private page: Eyes
  protected override readonly plenty = PLENTY
  private hits = 0
  /** How many shots have not arrived yet, and whether you are about to read how many have hit. */
  private flying = 0
  private counts = false
  private raised = 0
  private aims = false
  private holds: Held = 'nothing'
  private draws?: { stop(): void }
  private hidden = new Map<string, boolean>()
  /** What is still where the realm has it, and what you have put down somewhere. */
  private first: Set<string>
  private lies = new Map<string, THREE.Object3D>()
  private steps = 0

  constructor(s: Session, page: Eyes) {
    super(new Armoury(), 'You')
    this.s = s
    this.page = page
    this.first = new Set(this.ground().keys())
  }

  /** What can be picked up, and how many of it. */
  private ground() {
    const { ground, barrel } = this.realm
    return new Map([...ground, ...(barrel === 'here' ? [{ id: 'barrel', count: 1 }] : [])].map(t => [t.id, t.count]))
  }

  get doing(): Omit<Doing, 'pitch'> {
    const { weapon, holds, aims, raised, drawn, loading } = this
    return { what: holds, up: !loading && (aims || raised > 0), draw: drawn, load: loading, bare: !weapon?.ammo }
  }

  private get held(): Held {
    const { carried, weapon, tool, lit } = this
    if (carried) return carried.id as Held
    return weapon ? (weapon.id as Fires) : tool ? (lit ? 'light' : 'lamp') : 'nothing'
  }

  /** What is near enough, and how far you look past it. */
  override targets() {
    const { s, page } = this
    return super.targets().flatMap(target => {
      const id = about(target.id)
      const at = this.lies.get(id)?.position.toArray() ?? s.objects.things.get(id)?.pos
      if (!at) return []
      const [x, y, z] = s.position.toArray().map((n, i) => at[i] - n)
      const distance = Math.hypot(x, y, z)
      const aside = Math.atan2(-x, -z) - page.look.yaw
      return distance > REACH
        ? []
        : { ...target, distance, off: Math.abs(Math.atan2(Math.sin(aside), Math.cos(aside))) }
    })
  }

  override step(pull: Pull) {
    const { lit, clicks, loading, drawn, holds } = this
    super.step(pull)
    this.holds = this.held
    if (this.holds !== holds) this.page.sound()?.take(this.holds)
    if (this.drawn && !drawn) this.draws = this.page.sound()?.draw()
    if (!this.drawn) this.draws?.stop()
    this.aims = pull.aims
    this.raised = pull.down && this.weapon ? STAYS : Math.max(0, this.raised - 1)
    if (this.lit !== lit) this.page.tell(`The lamp is ${this.lit ? 'on' : 'off'}`)
    if (this.clicks > clicks) this.page.sound()?.click()
    // Nobody wants to look for the button while they practise. What is empty is loaded, and so is a bow after each shot.
    if (this.weapon?.state === 'empty' && (this.clicks > clicks || this.weapon.mode === 'charged')) this.reload()
    if (++this.steps % LOOKS === 0) this.settle()
    if (loading && !this.loading) this.counts = true
    // An arrow can still be on its way when the next one is ready.
    if (!this.counts || this.flying) return
    this.counts = false
    this.page.tell(`Hits: ${this.hits} of ${this.shots.length}`)
  }

  override ask(what: Ask) {
    const before = this.ground()
    const answer = super.ask(what)
    this.show(before)
    return answer
  }

  protected override reload() {
    const answer = super.reload()
    if (answer.ok) this.page.sound()?.load(this.weapon!.id as Fires, 1)
    return answer
  }

  protected override fire(weapon: Weapon, aimed: boolean, charged?: number) {
    const { s, page, drawn } = this
    super.fire(weapon, aimed, charged)
    const what = weapon.id as Fires
    const haste = charged === undefined ? (s.self?.kick ?? 0) : 1 - drawn
    const stray = STRAYS[what][aimed ? 0 : 1] * (1 + haste)
    if (!s.shooting || !s.self) return
    this.flying++
    s.shooting.fire(what, page.camera, eye_height(page.low()), stray, ({ thing }) => {
      this.flying--
      if (!thing?.id.startsWith('target')) return
      this.hits++
      page.hit()
    })
  }

  /** How far it is from here to what is there. What you have taken or opened is not there any more. */
  private free({ x, y, z }: THREE.Vector3, way: THREE.Vector3, max: number): number {
    const { client, objects } = this.s
    const found = client.strike(x, y, z, way.x, way.y, way.z, max, [...objects.hidden])
    return found ? JSON.parse(found)[0] : max
  }

  /** Lays something down before you, on whatever is there, and beside what lies there already. */
  private put(id: string) {
    const { position, scene } = this.s
    this.pick(id)
    const thing = laid(id)
    let room = -1
    for (const side of SIDES) {
      const turn = this.page.look.yaw - side
      way.set(-Math.sin(turn), 0, -Math.cos(turn))
      const far = Math.max(0, Math.min(AHEAD, this.free(position, way, AHEAD * 2) - 0.3))
      from.copy(position).addScaledVector(way, far)
      const others = [...this.lies.values()].map(({ position: { x, z } }) => Math.hypot(x - from.x, z - from.z))
      const near = Math.min(APART, ...others)
      if (near <= room) continue
      room = near
      thing.position.copy(from)
      // A weapon points away from you, as you held it.
      thing.rotation.y = turn + Math.PI
    }
    thing.position.y -= this.free(thing.position, DOWN, HIGH)
    scene.add(thing)
    this.lies.set(id, thing)
  }

  /** What you had put down is not there any more. */
  private pick(id: string) {
    const thing = this.lies.get(id)
    if (thing) drop(thing)
    this.lies.delete(id)
  }

  /** A crate can be shot away from under something, and later stand up again where that has come to lie. */
  private settle() {
    for (const { position } of this.lies.values()) {
      const below = (up: number) => this.free(from.copy(position).setY(position.y + up), DOWN, HIGH) - up
      const down = below(0.1)
      position.y -= Math.min(FALLS, down > -0.1 ? down : below(2))
    }
  }

  /** What is open or taken is not to be seen where it was, and what you have put down is, all of it at its last place. */
  private show(before: Map<string, number>) {
    const { chest, open } = this.realm
    const ground = this.ground()
    for (const id of before.keys()) {
      if (ground.has(id)) continue
      this.first.delete(id)
      this.pick(id)
    }
    for (const [id, count] of ground) if (count > (before.get(id) ?? 0)) this.put(id)
    const gems = chest.find(({ id }) => id === 'gems')?.count ?? 0
    const gone = Object.fromEntries([
      ...['key', 'lamp', 'crown', 'barrel'].map(id => [id, !this.first.has(id)]),
      ...[1, 2, 3, 4, 5].map(n => [`gem${n}`, n > gems]),
      ['door', open],
      ['lid', super.targets().some(({ id }) => id === 'close:chest')],
    ]) as Record<string, boolean>
    for (const [id, hidden] of Object.entries(gone)) {
      if (this.hidden.get(id) === hidden) continue
      this.hidden.set(id, hidden)
      // A thing can be made of several parts: "key", "key1", "key2".
      for (const part of this.s.objects.things.keys())
        if (part.startsWith(id) && /^\d*$/.test(part.slice(id.length))) this.s.objects.hide(part, hidden)
    }
  }
}
