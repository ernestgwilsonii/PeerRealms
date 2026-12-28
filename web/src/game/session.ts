/** Being in one realm: its connection, its simulation, and what it looks like. */
import * as THREE from 'three/webgpu'
import { Client, stand_height } from '../../core/peerrealms_core.js'
import type { Link } from '../net/link.ts'
import { Avatar } from './avatars.ts'
import type { Car } from './cars.ts'
import { drop } from './drop.ts'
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
}

export class Session {
  address: string
  link: Link
  id = 0
  realm!: RealmFile
  canBuild = false
  /** What the host can do besides what every host can: 'duck', 'seats', 'horn'. */
  can: ReadonlySet<string> = new Set()
  scene = new THREE.Scene()
  client!: Client
  objects!: Objects
  scenery!: Scenery
  town?: Town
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
  /** The seats in which others sit. */
  private others = new Map<Car, Set<number>>()
  private avatars = new Map<number, Avatar>()
  private self?: Avatar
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
    this.trim()
    this.built = true
    for (const m of this.early.splice(0)) this.change(m)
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
    }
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
    const me = this.players.get(this.id)
    if (me) {
      this.self ??= this.avatar(me)
      this.self.group.visible = !firstPerson
      this.self.showTag(false)
      if (this.objects.mine) this.self.ride(dt, this.objects.mine, this.driving!.seat, eye)
      else this.self.update(dt, x, y, z, yaw + Math.PI, doing, eye, true)
    }
    let i = 6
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
      const car = v[i + 5] >= 4 && v[i + 5] < 7 ? this.objects.carAt(v[i + 1], v[i + 2] - feet, v[i + 3]) : undefined
      if (car) this.others.set(car, new Set(this.others.get(car)).add(v[i + 5] - 4))
      if (car) a.ride(dt, car, v[i + 5] - 4, eye)
      else a.update(dt, v[i + 1], v[i + 2], v[i + 3], v[i + 4] + Math.PI, v[i + 5], eye, n < q.avatarShadows)
    }
    for (const [id, a] of this.avatars)
      if (!seen.has(id)) {
        a.dispose()
        this.avatars.delete(id)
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
    const a = new Avatar(p)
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
    this.town?.dispose()
    this.objects?.dispose()
    this.scenery?.dispose()
    drop(this.scene)
    // Shared shapes and materials stay cached; terrain and signs go.
    this.scene.traverse(o => {
      if ((o as THREE.Mesh).isMesh && !(o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.Mesh).geometry.dispose()
    })
    this.client?.free()
  }
}
