/** Where you see the realm from: your own eyes, over your shoulder, or behind your car. */
import * as THREE from 'three/webgpu'
import { eye_height, stand_height } from '../../core/peerrealms_core.js'
import type { Session } from '../game/session.ts'
import { shorter } from '../input/axes.ts'
import type { Controls } from '../input/controls.ts'
import type { Rect, Stage } from '../input/layout.ts'
import type { Look as Eyes } from '../input/look.ts'

type Look = Pick<Controls, 'yaw' | 'pitch' | 'zoom'>

export const firstPerson = (look: Pick<Look, 'zoom'>) => look.zoom < 0.6

/** Slower than this a car as good as stands, in metres per second. */
const STANDS = 1
/** So near to straight ahead is meant to be straight ahead, in radians. */
const NEARLY = 0.25
/** A single hand cannot turn the view back while it steers. So its own look lasts for so long, in milliseconds. */
const OWN = 3000

/**
 * Where you look from a moving car: where it goes. Once you have looked somewhere else yourself, the view keeps that
 * angle to the car. It is ahead again when you turn it back there, when you want it straight ahead, and for a driver
 * also when the car sets off after a stop.
 */
export class RoadView {
  /** What you looked at before this does not count any more: you were not on the way yet. */
  private since = 0
  /** Your angle to the car, in radians. */
  private aside = 0

  /**
   * Once for each picture, `now` in milliseconds. `held`: you turn the view yourself at this moment, or just did. Who is
   * `calm` gets no view that glides after the car. It would do nothing for two hands, but somebody who drives `alone` has
   * none left for the view, so it is as if they sat in the car. `ahead`: it does not look back when the car goes backwards.
   */
  turn(
    look: Pick<Eyes, 'yaw' | 'pitch' | 'looked'>,
    car: Session['driving'],
    dt: number,
    now: number,
    held: boolean,
    { alone = false, calm = false, ahead = false } = {},
  ) {
    const moves = !!car && Math.abs(car.speed) > STANDS
    if (!car || (calm && !alone) || (car.seat === 0 && !moves)) this.since = now
    if (!car || (calm && !alone)) return
    const own = look.looked > this.since && !(alone && now - look.looked > OWN)
    if (held) this.aside = shorter(look.yaw - car.heading)
    if (held || !moves) return
    const k = calm ? 1 : Math.min(1, dt * 3.2)
    const back = car.speed < -1.5 && !calm && !ahead
    const goal = own ? (Math.abs(this.aside) < NEARLY ? 0 : this.aside) : back ? Math.PI : 0
    look.yaw += shorter(car.heading + goal - look.yaw) * k
    if (!own && !calm) look.pitch += (-0.2 - look.pitch) * k * 0.6
  }
}

/** When something is in the way, the camera comes in as fast as this, in metres per second. */
const COMES_IN = 25
/** A trunk or a post that comes in the way is gone again while you turn. It counts when it stays for so long. */
const PASSES = 0.25
/** What does not reach that far to either side, in metres, is as thin as that. */
const THIN = 0.45
/** So much room is left between the camera and what is behind it. */
const GAP = 0.3
/** It never comes nearer to you than this, unless you zoom in, and never nearer to the ground than that. */
const [NEAREST, LOWEST] = [0.6, 0.1]

/** How far back the camera is next: in a blink when something is in the way, slowly out again, and never in one jump. */
export function pullBack(now: number, room: number, dt: number, calm = false) {
  if (room > now) return now + (room - now) * Math.min(1, dt * 6)
  return calm ? room : Math.max(room, now - COMES_IN * dt)
}

/** With something in your hands you look past your right shoulder: so far beside you, upright and sideways, in metres, */
const BESIDE = [0.36, 0.52]
/** so much of the way behind you when you are ready, and when you aim, */
const [READY, AIMED] = [0.55, 0.42]
/** but not nearer than this: you want to see what you hold. */
const WITH_YOU = 1.7

/** Nearer than this, all you would see is the back of your own head. */
const TOO_NEAR = 1.1

/** From your eyes to the top of your head, in metres. */
const BROW = 0.2
/** As wide as this to each side your own figure is on a phone, in points, with some room for a finger that aims badly. */
const WIDE = 48

/** Where your own figure is on the screen, from head to foot. `at` is the middle of your body, in the realm. */
export function figureOn({ width, height }: Stage, camera: THREE.Camera, at: THREE.Vector3, low: boolean): Rect {
  const on = (up: number) => {
    const { x, y } = new THREE.Vector3(at.x, at.y + up, at.z).project(camera)
    return { x: ((1 + x) / 2) * width, y: ((1 - y) / 2) * height }
  }
  const [{ x }, { y: head }, { y: feet }] = [on(0), on(eye_height(low) + BROW), on(-stand_height())]
  // Whoever looks up steeply has their feet behind the camera.
  return { x: x - WIDE, y: head, w: 2 * WIDE, h: (feet > head ? feet : height) - head }
}

export interface How {
  /** You crouch. */
  low?: boolean
  /** For people who get sick when the camera glides. */
  calm?: boolean
  /** There is something in your hands, and you may be aiming with it. */
  holds?: 'ready' | 'aims'
}

export class ChaseCamera {
  /** So near that your own figure would fill the picture. */
  get inside() {
    return this.distance < TOO_NEAR && this.aside < 0.1
  }
  private distance = 5
  /** How far beside you it wants to be, how far it can, and how much of the usual way behind you. */
  private beside = 0
  private aside = 0
  private near = 1
  /** How far above your middle your eyes are. */
  private eyes?: number
  private head = new THREE.Vector3()
  private back = new THREE.Vector3()
  private right = new THREE.Vector3()
  /** How far away the last thing was that came in the way, and for how long it has been there, in seconds. */
  private blocked = { at: 0, since: 0 }

  place(
    camera: THREE.PerspectiveCamera,
    s: Session,
    look: Look,
    dt: number,
    { low = false, calm = false, holds }: How = {},
  ) {
    const { head, back } = this
    const car = s.driving
    const hands = car ? undefined : holds
    const k = calm ? 1 : Math.min(1, dt * 9)
    this.beside += ((hands ? BESIDE[camera.aspect < 1 ? 0 : 1] : 0) - this.beside) * k
    this.near += ((hands === 'aims' ? AIMED : hands ? READY : 1) - this.near) * k
    const goal = car ? 0.75 : eye_height(low)
    const eyes = this.eyes ?? eye_height(false)
    this.eyes = eyes + (goal - eyes) * (calm ? 1 : Math.min(1, dt * 14))
    head.copy(s.position)
    head.y += this.eyes
    camera.rotation.set(look.pitch, look.yaw, 0, 'YXZ')
    if (firstPerson(look)) {
      const mine = car && s.objects.mine
      // In a car, from the seat you are in.
      if (mine) camera.position.set(...mine.eyes(car.seat)).applyMatrix4(mine.group.matrixWorld)
      else camera.position.copy(head)
      return
    }
    const zoom = Math.max(Math.min(look.zoom, WITH_YOU), look.zoom * this.near) + (car ? 1.6 : 0)
    // Over the shoulder; pulls in rather than looking through walls.
    back.set(0, 0, 1).applyEuler(camera.rotation)
    head.y += Math.min(0.35, this.clearance(s))
    this.aside = this.beside > 0.01 ? this.stepAside(s, look.yaw) : 0
    this.distance = pullBack(this.distance, this.room(s, zoom, look.yaw, dt), dt, calm)
    const { x, y, z } = camera.position.copy(head).addScaledVector(back, this.distance)
    // While it is still coming in, it goes over the ground and not through it, or you would see the realm from below.
    const [down = 0] = y < head.y ? s.client.ray(x, head.y, z, 0, -1, 0, head.y - y + LOWEST) : []
    if (down) camera.position.y = Math.max(y, head.y - down + LOWEST)
  }

  /** To your right, unless there is a wall. Says how far. */
  private stepAside(s: Session, yaw: number) {
    const { head, right, beside } = this
    right.set(Math.cos(yaw), 0, -Math.sin(yaw))
    const [free = Number.POSITIVE_INFINITY] = s.client.ray(head.x, head.y, head.z, right.x, 0, right.z, beside + GAP)
    const far = Math.max(0, Math.min(beside, free - GAP))
    head.addScaledVector(right, far)
    return far
  }

  /** How far back the camera can be, and no farther than it wants to. */
  private room(s: Session, zoom: number, yaw: number, dt: number) {
    const { head, back, blocked } = this
    /** How far away the next thing behind you is: from so far behind you on, and so far to one side. */
    const cast = (from: number, max: number, aside = 0) => {
      const x = head.x + back.x * from + Math.cos(yaw) * aside
      const z = head.z + back.z * from - Math.sin(yaw) * aside
      const [far = Number.POSITIVE_INFINITY] = s.client.ray(x, head.y + back.y * from, z, back.x, back.y, back.z, max)
      return from + far
    }
    let hit = cast(0, zoom + GAP)
    // Something else than before, such as the next trunk in a wood.
    if (Math.abs(hit - blocked.at) > 2 * THIN) blocked.since = 0
    blocked.at = hit
    blocked.since += dt
    // Only thin things are left out, and there may be a wall behind them.
    while (hit < zoom + GAP && blocked.since < PASSES) {
      const from = Math.max(0, hit - THIN)
      if (Math.min(cast(from, 3 * THIN, -THIN), cast(from, 3 * THIN, THIN)) < Number.POSITIVE_INFINITY) break
      hit = cast(hit + 2 * THIN, zoom + GAP - hit - 2 * THIN)
    }
    return THREE.MathUtils.clamp(hit - GAP, NEAREST, zoom)
  }

  /** How far up from your eyes there is nothing in the way: under a low roof the camera must stay under it. */
  private clearance(s: Session) {
    const { x, y, z } = this.head
    const [up = 1] = s.client.ray(x, y, z, 0, 1, 0, 0.6)
    return Math.max(0, up - 0.15)
  }
}
