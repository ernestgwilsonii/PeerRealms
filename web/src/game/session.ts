/** Being in one realm: its connection, its simulation, and what it looks like. */
import * as THREE from 'three/webgpu'
import { Client, stand_height } from '../../core/peerrealms_core.js'
import type { Link } from '../net/link.ts'
import type { Doing } from './arms/arms.ts'
import { type Fires, fires, type Held } from './arms/held.ts'
import { Shooting } from './arms/shooting.ts'
import type { Ground } from './arms/sounds.ts'
import { Avatar } from './avatars.ts'
import { ghost, palette } from './build.ts'
import type { Car } from './cars.ts'
import { drop, erase } from './drop.ts'
import { type FromHost, type Refusal, read } from './messages.ts'
import { Objects } from './objects.ts'
import type { Quality } from './quality.ts'
import { Scenery } from './scenery.ts'
import { Town } from './town.ts'
import type { PlayerInfo, RealmFile, Thing } from './types.ts'

/** What happens in a realm and is not drawn by it. */
export interface Events {
  chat(name: string, color: string, text: string): void
  /** Somebody else has come in, or gone. */
  came(name: string): void
  left(name: string): void
  /** The host tells you something, such as why you may not build here. */
  note(text: string): void
  orb(mine: boolean, score: number): void
  /** The host answers a request of ours, by its number. `why` when it says no. */
  answer(request: number, why?: Refusal): void
  horn(car: Car): void
  /** Somebody fires, or you do. And where a shot ends. */
  fires(what: Fires, at: THREE.Vector3, mine: boolean): void
  lands(on: Ground, at: THREE.Vector3): void
}

/** So long somebody else goes on aiming at where their last shot went, in seconds. An archer loads at once, */
const AIMS = 1.4
const LOOSED = 0.35
/** which takes so long. */
const LOADS = 1
/** How fast their head and weapon turn to where they aim: after a tenth of a second, most of the way is done. */
const TURNS = 18
/** Nobody can get out of a car that is faster than this, in metres per second. */
const LEFT = 3

export class Session {
  address: string
  link: Link
  id = 0
  realm!: RealmFile
  canBuild = false
  /** What the host can do besides what every host can: 'duck', 'seats', 'horn'. */
  can: ReadonlySet<string> = new Set()
  scene = new THREE.Scene()
  /** Shows builders where a piece would go. */
  readonly ghost = ghost()
  client!: Client
  objects!: Objects
  scenery!: Scenery
  town?: Town
  /** Only where people have weapons. */
  shooting?: Shooting
  ping = 0
  snapshots = 0
  players = new Map<number, PlayerInfo>()
  /** Settles when the host has let us in, or when it never will. */
  ready: Promise<void>
  closed = ''
  onClosed: (why: string, reload: boolean) => void = () => {}
  events?: Events
  position = new THREE.Vector3()
  /** The car you are in, by its slot. */
  driving?: { car: number; seat: number; heading: number; speed: number }
  /** Where the others are who are on foot. Each picture has the same vectors again. */
  readonly afoot: THREE.Vector3[] = []
  /** The seats in which others sit. */
  private others = new Map<Car, Set<number>>()
  /** Cars at whose wheel somebody has sat. One of the traffic then stays where it is, until the host lets it drive on. */
  readonly left = new Set<Car>()
  private avatars = new Map<number, Avatar>()
  /** How far up others aim who have just fired, how far up they look by now, and how long ago that was. */
  private aims = new Map<number, { pitch: number; shown: number; since: number }>()
  self?: Avatar
  /** Settles when your own figure is there. */
  dressed?: Promise<void>
  private timer: ReturnType<typeof setInterval>
  /** What arrived before there was anything to change. */
  private early: FromHost[] = []
  private built = false
  private orbsDown: string[] = []
  private refuse: (why: string) => void = () => {}

  constructor(address: string, link: Link) {
    this.address = address
    this.link = link
    this.ready = new Promise((ok, no) => {
      const wait = setTimeout(() => no(new Error('The realm did not answer')), 12_000)
      this.refuse = why => {
        clearTimeout(wait)
        no(new Error(why))
      }
      link.onText = t => {
        const m = read(t)
        if (m?.t === 'bye') return this.refuse(m.text)
        if (m?.t !== 'welcome') return
        try {
          this.enter(m)
        } catch (e) {
          return this.refuse('That realm file is broken: ' + (e as Error).message)
        }
        clearTimeout(wait)
        link.onText = t => this.message(t)
        ok()
      }
    })
    this.ready.catch(() => {}) // nobody has to wait for it
    link.onFast = b => {
      if (this.client?.on_snapshot(b, performance.now())) this.snapshots++
    }
    link.onClose = why => {
      this.closed ||= why
      this.refuse(why)
      clearInterval(this.timer)
      this.onClosed(why, false)
    }
    this.timer = setInterval(() => this.send({ t: 'ping', at: performance.now() }), 2000)
  }

  private enter(m: FromHost & { t: 'welcome' }) {
    this.client = new Client(m.realm)
    this.realm = JSON.parse(this.client.realm())
    this.id = m.id
    this.canBuild = m.canBuild
    this.can = new Set(m.can)
    this.orbsDown = m.orbsDown
    for (const p of m.players) this.players.set(p.id, p)
  }

  send(m: object) {
    this.link.sendText(JSON.stringify(m))
  }

  /** People have weapons here, to try them on targets. */
  get armed() {
    return this.realm.rules.weapons === 'practice'
  }

  /** What you do with what you hold. The others get to know what it is. */
  hands(doing?: Doing) {
    const me = this.players.get(this.id)
    if (!this.armed || !this.self || !me) return
    this.self.doing = doing
    const what = doing?.what ?? 'nothing'
    if (me.holds === what) return
    me.holds = what
    this.send({ t: 'hold', what })
  }

  /** Create the visuals. Kept separate so a PeerGate can connect ahead of time. */
  build(renderer: THREE.WebGPURenderer, q: Quality) {
    this.scenery = new Scenery(this.scene, renderer, this.realm, this.client.heights(), q)
    this.objects = new Objects(this.scene, this.realm.terrain.biome, this.scenery.night, q)
    for (const o of this.realm.objects) this.objects.add(o)
    if (this.realm.city?.blocks) {
      const made = JSON.parse(this.client.city()) as Thing[]
      for (const o of made) this.objects.add(o)
      this.town = new Town(this.realm, made, q, this.scenery.night)
      this.scene.add(this.town.group)
    }
    for (const id of this.orbsDown) this.objects.hide(id, true)
    this.objects.scatter(this.scenery.forest)
    this.scene.add(this.ghost)
    this.trim()
    if (this.armed) this.shooting = new Shooting(this)
    this.dress()
    this.built = true
    for (const m of this.early.splice(0)) this.change(m)
  }

  /** What somebody could build here, for view.ts to make its shaders. Returns how to take it away again. */
  samples() {
    const { rules } = this.realm
    return rules.build === 'none' ? () => {} : this.objects.samples(palette)
  }

  /** Your own figure. The host may tell who you are only after you have come in. */
  private dress() {
    const me = this.players.get(this.id)
    if (!me || this.self) return
    this.self = this.avatar(me)
    this.self.showTag(false)
    this.dressed = this.self.dressed
  }

  private trim() {
    this.scenery.grass?.clear(this.objects.things.values(), (x, z) => this.client.height_at(x, z))
  }

  private message(text: string) {
    const m = read(text)
    if (!m) return
    if (m.t === 'pong') this.ping = Math.round(performance.now() - m.at)
    else if (m.t === 'reload' || m.t === 'bye') {
      this.closed = m.text
      this.link.onClose = () => {}
      clearInterval(this.timer)
      this.onClosed(m.text, m.t === 'reload')
    } else if (this.built) this.change(m)
    else this.early.push(m)
  }

  private change(m: FromHost) {
    switch (m.t) {
      case 'add': {
        const clean = this.client.add(m.obj)
        if (clean) {
          this.objects.add(JSON.parse(clean))
          this.trim()
        }
        break
      }
      case 'del':
        this.client.remove(m.id)
        this.objects.remove(m.id)
        this.trim()
        break
      case 'orb':
        this.objects.hide(m.id, !m.up)
        if (!m.up) {
          const p = this.players.get(m.by)
          if (p) p.score = m.score
          this.events?.orb(m.by === this.id, m.score)
        }
        break
      case 'join':
        this.players.set(m.p.id, m.p)
        this.events?.came(m.p.name)
        break
      case 'leave': {
        const p = this.players.get(m.id)
        this.players.delete(m.id)
        if (p) this.events?.left(p.name)
        break
      }
      case 'chat': {
        const p = this.players.get(m.id)
        if (p) this.events?.chat(p.name, p.color, m.text)
        break
      }
      case 'note':
        this.events?.note(m.text)
        break
      case 'answer':
        this.events?.answer(m.request, m.why)
        break
      case 'horn': {
        const car = this.objects.carIn(m.car)
        if (car) this.events?.horn(car)
        break
      }
      case 'hold': {
        const p = this.players.get(m.id)
        if (p) p.holds = m.what
        break
      }
      case 'shot':
        this.shot(m.id, m.at)
        break
    }
  }

  /** Somebody else has fired. */
  private shot(id: number, at: THREE.Vector3Tuple) {
    const [by, what] = [this.avatars.get(id), this.players.get(id)?.holds as Held]
    if (!by || !fires(what)) return
    const { x, y, z } = by.group.position
    const pitch = Math.atan2(at[1] - y - 0.6, Math.hypot(at[0] - x, at[2] - z))
    this.aims.set(id, { pitch, shown: this.aims.get(id)?.shown ?? 0, since: 0 })
    this.shooting?.seen(by, what, at)
  }

  step(x: number, z: number, yaw: number, buttons: number) {
    const packet = this.client.step(x, z, yaw, buttons)
    if (packet.length) this.link.sendFast(packet)
  }

  /** Places everything for this frame. Returns false until our position is known. */
  update(dt: number, t: number, alpha: number, view: THREE.Camera, yaw: number, firstPerson: boolean, q: Quality) {
    const eye = view.position
    const v = this.client.view(performance.now(), alpha)
    const [here, x, y, z, doing, others] = v
    if (!here) return false
    this.position.set(x, y, z)
    // Cars move first, so the people in them sit still.
    let j = 6 + others * 6
    const things = v[j++]
    for (let n = 0; n < things; n++, j += 8)
      this.objects.move(v[j], v[j + 1], v[j + 2], v[j + 3], v[j + 4], v[j + 5], v[j + 6], v[j + 7])
    const ride = this.client.car()
    this.driving = ride.length ? { car: ride[0], seat: ride[1], heading: ride[2], speed: ride[3] } : undefined
    const feet = stand_height()
    this.objects.mine = this.driving && this.objects.carAt(x, y - feet, z)
    this.others.clear()
    this.objects.update(t, this.position, dt, view, firstPerson)
    this.dress()
    if (this.self) {
      // Through your own eyes you see your hands, but only when there is something in them.
      this.self.group.visible = !firstPerson || (this.self.armed && !this.objects.mine)
      this.self.showTag(false)
      if (this.objects.mine) this.self.ride(dt, this.objects.mine, this.driving!.seat, eye)
      else this.self.update(dt, x, y, z, yaw + Math.PI, doing, eye, true)
    }
    let i = 6
    let walkers = 0
    const seen = new Set<number>()
    for (let n = 0; n < others; n++, i += 6) {
      const info = this.players.get(v[i])
      if (!info) continue
      seen.add(info.id)
      let a = this.avatars.get(info.id)
      if (!a) {
        a = this.avatar(info)
        this.avatars.set(info.id, a)
      }
      a.showTag(true)
      if (this.armed) a.doing = this.guess(info, dt)
      const car = v[i + 5] >= 4 && v[i + 5] < 7 ? this.objects.carAt(v[i + 1], v[i + 2] - feet, v[i + 3]) : undefined
      if (car) this.others.set(car, new Set(this.others.get(car)).add(v[i + 5] - 4))
      if (car && v[i + 5] === 4) this.left.add(car)
      if (car) a.ride(dt, car, v[i + 5] - 4, eye)
      else {
        a.update(dt, v[i + 1], v[i + 2], v[i + 3], v[i + 4] + Math.PI, v[i + 5], eye, n < q.avatarShadows)
        this.afoot[walkers] ??= new THREE.Vector3()
        this.afoot[walkers++].set(v[i + 1], v[i + 2], v[i + 3])
      }
    }
    this.afoot.length = walkers
    if (this.driving?.seat === 0 && this.objects.mine) this.left.add(this.objects.mine)
    for (const car of this.left)
      if (Math.abs(car.speed) > LEFT && car !== this.objects.mine && !this.taken(car).has(0)) this.left.delete(car)
    for (const [id, a] of this.avatars)
      if (!seen.has(id)) {
        a.dispose()
        this.avatars.delete(id)
        this.aims.delete(id)
      }
    if (this.town) {
      this.town.marks = [...this.objects.gates.values()].map(p => ({
        x: p.group.position.x,
        z: p.group.position.z,
        color: p.color,
        r: 4,
      }))
      for (const [id, a] of this.avatars)
        this.town.marks.push({
          x: a.group.position.x,
          z: a.group.position.z,
          color: this.players.get(id)?.color ?? '#fff',
          r: 3,
        })
      this.town.update(
        dt,
        this.client.seconds(performance.now()),
        this.position,
        eye,
        yaw,
        this.objects.cars.values(),
        q,
      )
    }
    this.scenery.follow(this.position, dt, eye, at => this.client.ray(at.x, at.y, at.z, 0, 1, 0, 40).length > 0)
    return true
  }

  /** What somebody else does with what they hold. We only hear what it is, and of their shots. */
  private guess({ id, holds }: PlayerInfo, dt: number): Doing {
    const aim = this.aims.get(id)
    if (!aim) return { what: holds, pitch: 0 }
    aim.since += dt
    const bow = holds === 'bow'
    const up = aim.since < (bow ? LOOSED : AIMS)
    const loads = (aim.since - LOOSED) / LOADS
    // Nobody turns their head in one picture.
    aim.shown = THREE.MathUtils.damp(aim.shown, up ? aim.pitch : 0, TURNS, dt)
    return {
      what: holds,
      up,
      pitch: aim.shown,
      bare: loads < 0,
      load: bow && loads > 0 && loads < 1 ? loads : 0,
    }
  }

  /** The seats of this car that somebody else is in. */
  taken(car: Car): ReadonlySet<number> {
    return this.others.get(car) ?? new Set()
  }

  /** Gesture 0 to 5: you see it at once, the others when the host has heard of it. */
  playEmote(id: number) {
    this.client.emote(id)
    this.send({ t: 'emote', id })
  }

  private avatar(p: PlayerInfo) {
    const a = new Avatar(p, this.armed)
    this.scene.add(a.group)
    return a
  }

  /** A PeerGate only you see, leading back to where you came from. */
  addReturnGate(to: string, name: string) {
    const [x, y, z] = this.realm.spawn
    // Behind you if there is room, otherwise the nearest direction that is clear.
    const clear = (deg: number) => {
      const dx = Math.sin((deg * Math.PI) / 180),
        dz = Math.cos((deg * Math.PI) / 180)
      return [-0.25, 0, 0.25].every(s => !this.client.ray(x + dz * s * 5, y + 1, z - dx * s * 5, dx, 0, dz, 8.5).length)
    }
    const deg = [0, 25, -25, 50, -50, 75, -75, 100, -100].find(clear) ?? 0
    const px = x + Math.sin((deg * Math.PI) / 180) * 7,
      pz = z + Math.cos((deg * Math.PI) / 180) * 7
    this.objects.addWayBack({
      pos: [px, this.client.height_at(px, pz), pz],
      rot: [0, deg, 0],
      text: `Back to ${name}`,
      to,
      color: '#35c2a0',
      size: [3, 4, 0.4],
    })
  }

  leave() {
    this.closed ||= 'left'
    this.refuse('left')
    clearInterval(this.timer)
    // Packets already on their way must not reach a realm we have freed.
    this.link.onClose = () => {}
    this.link.onText = () => {}
    this.link.onFast = () => {}
    this.link.close()
  }

  dispose() {
    this.leave()
    for (const a of this.avatars.values()) a.dispose()
    this.self?.dispose()
    this.shooting?.dispose()
    this.town?.dispose()
    this.objects?.dispose()
    this.scenery?.dispose()
    erase(this.ghost)
    drop(this.scene)
    // Shared shapes and materials stay cached; terrain and signs go.
    this.scene.traverse(o => {
      if ((o as THREE.Mesh).isMesh && !(o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.Mesh).geometry.dispose()
    })
    this.client?.free()
  }
}
