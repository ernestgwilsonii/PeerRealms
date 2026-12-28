/** What there is to do where you are: cars to get into, PeerGates to go through, and whatever else a realm has. */
import * as THREE from 'three/webgpu'
import { eye_height } from '../../core/peerrealms_core.js'
import type { PeerGate } from '../game/peergate.ts'
import type { Session } from '../game/session.ts'
import type { Controls } from '../input/controls.ts'
import type { Answer, Ask } from '../input/mechanics.ts'
import { PATIENCE, Requests, type Why } from '../input/requests.ts'
import { bodyFrom } from '../input/stance.ts'
import { Choice, type Target } from '../input/targets.ts'
import { hint } from './hud.ts'
import type { Travel } from './travel.ts'

/** How near a PeerGate has to be, in metres. */
const GATE = 4.5
/** How often we look, in milliseconds. */
const EVERY = 100

/** Three parts of it, in metres from its middle to the side, or a tree would hide it. And how high above its foot. */
const PARTS = [0, 0.9, -0.9]
const SEEN_AT = 1
/** It may stand right in a wall, or against one: so far before and behind it, that hides nothing. */
const THICK = 0.7

const whys: Record<Why, string> = {
  taken: 'Somebody is sitting there already',
  far: 'That is too far away',
  moving: 'The car has to stop first',
  blocked: 'There is no room to get out here',
  gone: 'That is not here any more',
  late: 'No answer from the host. Try again',
}

/** Something else is on its way. When it is the same, its button says so. */
const WAIT = ['One moment', 1200] as const
/** An older host takes the same word for getting in and out, so two quick presses must not send it twice. */
const TWICE = 1000

/** The angle between where you look and something `size` metres wide, in radians. */
export function aside(from: THREE.Vector3, yaw: number, pitch: number, to: THREE.Vector3, size = 0.5) {
  const [x, y, z] = [to.x - from.x, to.y - from.y, to.z - from.z]
  const far = Math.hypot(x, y, z)
  if (far < 0.01) return 0
  // Straight ahead is -z, and turning left makes the yaw bigger.
  const ahead = (-Math.sin(yaw) * x - Math.cos(yaw) * z) * Math.cos(pitch) + Math.sin(pitch) * y
  return Math.max(0, Math.acos(Math.max(-1, Math.min(1, ahead / far))) - Math.atan(size / 2 / far))
}

export class Interact {
  readonly choice = new Choice()
  readonly requests: Requests
  /** Something has changed that a list or a button shows. */
  onChange: () => void = () => {}
  /** Says something to the player. */
  tell: (text: string, ms?: number) => void = hint
  private travel: Travel
  private controls: Controls
  private does = new Map<string, () => void>()
  private looked = 0
  private used = Number.NEGATIVE_INFINITY

  constructor(travel: Travel, controls: Controls) {
    this.travel = travel
    this.controls = controls
    this.requests = new Requests(
      message => travel.session?.send(message),
      (what, why) => {
        // Only the driver can do something about it.
        const brakes = why === 'moving' && what === 'out' && travel.session?.driving?.seat === 0
        this.tell(brakes ? 'Too fast to get out. Brake first' : whys[why], 3500)
        controls.knock(true)
        this.onChange()
      },
    )
  }

  /** For each picture. */
  update(s: Session, now = performance.now()) {
    this.requests.check(now)
    const asked = this.requests.asked?.what
    // The answer may still be on its way, but we can see that it has happened.
    if (asked && (asked === 'out' ? !s.driving : asked === `sit:${s.driving?.car}:${s.driving?.seat}`))
      this.requests.settle()
    if (now - this.looked < EVERY) return
    this.looked = now
    this.does.clear()
    this.choice.update(s.driving ? [] : [...this.cars(s), ...this.gates(s), ...this.things()])
    this.onChange()
  }

  private *cars(s: Session): Generator<Target> {
    const { yaw, pitch } = this.controls
    // None that is behind a wall: that is a matter for the simulation. An older host always gives you the nearest one.
    const near = [...s.client.cars_near()].slice(0, s.can.has('seats') ? undefined : 1)
    for (const slot of near) {
      const car = s.objects.carIn(slot)
      if (!car) continue
      const { position } = car.group
      const off = aside(s.position, yaw, pitch, position, 3.5)
      const distance = Math.hypot(position.x - s.position.x, position.z - s.position.z)
      const seats = car.seatNames
      const free = seats.map((_, seat) => seat).filter(seat => !s.taken(car).has(seat))
      // Without a choice of seats, the host gives you the first one that is free.
      for (const seat of s.can.has('seats') ? free : free.slice(0, 1)) {
        const id = `sit:${slot}:${seat}`
        this.does.set(id, () => this.sit(s, slot, seat))
        yield { id, does: `Enter ${seats[seat]}`, name: car.name, distance, off }
      }
      if (!free.length)
        yield { id: `sit:${slot}:0`, does: 'Enter car', name: car.name, distance, off, not: 'Car is full' }
    }
  }

  private *gates(s: Session): Generator<Target> {
    const { yaw, pitch } = this.controls
    for (const [key, gate] of s.objects.gates) {
      const { position } = gate.group
      // From its foot: its middle may be far above you.
      const [x, y, z] = [position.x - s.position.x, gate.thing.pos[1] - s.position.y, position.z - s.position.z]
      const distance = Math.hypot(x, y, z)
      if (distance > GATE || !this.sees(s, gate)) continue
      const id = `gate:${key}`
      this.does.set(id, () => this.travel.through(gate))
      const not = this.travel.leads(gate)
        ? gate.state === 'closed'
          ? 'Nobody answers there'
          : undefined
        : 'Leads nowhere'
      yield {
        id,
        does: 'Travel through PeerGate',
        name: gate.title,
        distance,
        off: aside(s.position, yaw, pitch, position, 3),
        not,
      }
    }
  }

  /** Whether any part of it can be seen from here. Nobody goes through a PeerGate that is behind a wall. */
  private sees(s: Session, { group, thing }: PeerGate) {
    const from = this.eyes.copy(s.position)
    from.y += eye_height(bodyFrom(s.client.stance()).ducked)
    return PARTS.some(part => {
      const way = group
        .localToWorld(this.way.set(part, 0, 0))
        .setY(thing.pos[1] + SEEN_AT)
        .sub(from)
      const [hit] = s.client.ray(from.x, from.y, from.z, way.x, way.y, way.z, way.length())
      return hit === undefined || Math.abs(group.worldToLocal(way.setLength(hit).add(from)).z) <= THICK
    })
  }
  private eyes = new THREE.Vector3()
  private way = new THREE.Vector3()

  private *things(): Generator<Target> {
    const { mechanics } = this.controls
    if (!mechanics) return
    for (const target of mechanics.targets()) {
      this.does.set(target.id, () => void this.ask('reach', { id: target.id }))
      yield target
    }
  }

  /** Does what the button says. */
  act() {
    const { current } = this.choice
    if (current?.not) this.tell(current.not)
    else if (current) this.does.get(current.id)?.()
  }

  /** Chosen from the list, and done at once. When it has just gone, nothing else is done in its place. */
  pick(id: string) {
    this.choice.pick(id)
    if (this.choice.current?.id === id) this.act()
  }

  private sit(s: Session, car: number, seat: number) {
    this.send(s, `sit:${car}:${seat}`, { t: 'sit', car, seat })
  }

  /** Into another seat of the car you are in. */
  change(seat: number) {
    const s = this.travel.session
    if (s?.driving && s.driving.seat !== seat) this.sit(s, s.driving.car, seat)
  }

  exit() {
    const s = this.travel.session
    if (s?.driving) this.send(s, 'out', { t: 'out', car: s.driving.car })
  }

  private send(s: Session, what: string, message: object, now = performance.now()) {
    if (!s.can.has('seats')) {
      if (now - this.used < TWICE) return
      this.used = now
      s.send({ t: 'use' })
    } else if (this.requests.ask(what, message, now)) this.onChange()
    else if (this.requests.asked!.what !== what) this.tell(...WAIT)
  }

  /** For whatever a realm has besides cars and PeerGates. Says what came of it, and gives true when it was done. */
  async ask(action: Ask['action'], what: Partial<Ask> = {}) {
    const { mechanics } = this.controls
    if (!mechanics) return
    const about = JSON.stringify([action, what.id, what.slot])
    if (this.waits) {
      if (this.about !== about) this.tell(...WAIT)
      return
    }
    const request = ++this.asked
    this.waits = request
    this.about = about
    this.onChange()
    const never: Answer = { ok: false, why: whys.late }
    const answer = await new Promise<Answer>(done => {
      const late = setTimeout(done, PATIENCE, never)
      // It may also break at once.
      new Promise<Answer>(ok => ok(mechanics.ask({ request, revision: mechanics.revision, action, ...what })))
        .catch(() => never)
        .then(said => {
          clearTimeout(late)
          done(said)
        })
    })
    // You are in another realm by now, and this is about the one before.
    if (this.waits !== request) return
    this.waits = 0
    const text = 'why' in answer ? answer.why : answer.text
    if (text) this.tell(text)
    if (!answer.ok) this.controls.knock(true)
    this.onChange()
    return answer.ok
  }

  /** We have asked for something and wait for the answer. */
  get busy() {
    return !!this.waits || !!this.requests.asked
  }
  /** The number of the request that has no answer yet, or 0. */
  private waits = 0
  private about = ''
  private asked = 0

  /** In another realm nothing of this is true any more. */
  clear() {
    this.choice.clear()
    this.requests.settle()
    this.does.clear()
    this.waits = 0
    this.looked = 0
  }
}
