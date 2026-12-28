/** Where you see the realm from: your own eyes, over your shoulder, or behind your car. */
import * as THREE from 'three/webgpu'
import type { Session } from '../game/session.ts'
import type { Controls } from '../input/controls.ts'
import type { Look as Eyes } from '../input/look.ts'

type Look = Pick<Controls, 'yaw' | 'pitch' | 'zoom'>

export const firstPerson = (look: Pick<Look, 'zoom'>) => look.zoom < 0.6

/** Slower than this a car as good as stands, in metres per second. */
const STANDS = 1
/** So near to straight ahead is meant to be straight ahead, in radians. */
const NEARLY = 0.25
/** An angle as you would turn, the shorter way round. */
const shorter = (angle: number) => THREE.MathUtils.euclideanModulo(angle + Math.PI, Math.PI * 2) - Math.PI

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

  /** Once for each picture, `now` in milliseconds. `held`: you turn the view yourself at this moment, or just did. */
  turn(look: Pick<Eyes, 'yaw' | 'pitch' | 'looked'>, car: Session['driving'], dt: number, now: number, held: boolean) {
    const moves = !!car && Math.abs(car.speed) > STANDS
    if (!car || (car.seat === 0 && !moves)) this.since = now
    if (!car) return
    const own = look.looked > this.since
    if (held) this.aside = shorter(look.yaw - car.heading)
    if (held || !moves) return
    const k = Math.min(1, dt * 3.2)
    const goal = own ? (Math.abs(this.aside) < NEARLY ? 0 : this.aside) : car.speed < -1.5 ? Math.PI : 0
    look.yaw += shorter(car.heading + goal - look.yaw) * k
    if (!own) look.pitch += (-0.2 - look.pitch) * k * 0.6
  }
}

/** How far back the camera is next. It jumps in when a wall is in the way, and drifts out again. */
export const pullBack = (now: number, room: number, dt: number) =>
  now + (room - now) * (room < now ? 1 : Math.min(1, dt * 6))

/** From your middle to your eyes, in metres: standing, and as low as you can be. */
const EYES = 0.72
const LOW_EYES = 0.02
export const eyesAt = (low: boolean) => (low ? LOW_EYES : EYES)
/** Nearer than this, all you would see is the back of your own head. */
const TOO_NEAR = 1.1

export class ChaseCamera {
  /** So near that your own figure would fill the picture. */
  get inside() {
    return this.distance < TOO_NEAR
  }
  private distance = 5
  private eyes = EYES
  private head = new THREE.Vector3()
  private back = new THREE.Vector3()

  /** `low` while you duck, and `calm` for people who get sick when the camera glides. */
  place(camera: THREE.Camera, s: Session, look: Look, dt: number, low = false, calm = false) {
    const { head, back } = this
    const car = s.driving
    const goal = car ? 0.75 : eyesAt(low)
    this.eyes += (goal - this.eyes) * (calm ? 1 : Math.min(1, dt * 14))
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
    const zoom = look.zoom + (car ? 1.6 : 0)
    // Over the shoulder; pulls in rather than looking through walls.
    back.set(0, 0, 1).applyEuler(camera.rotation)
    const above = Math.min(0.35, this.clearance(s))
    const hit = s.client.ray(head.x, head.y + above, head.z, back.x, back.y, back.z, zoom + 0.3)
    this.distance = pullBack(this.distance, hit.length ? Math.max(0.6, hit[0] - 0.3) : zoom, dt)
    camera.position.copy(head).addScaledVector(back, this.distance)
    camera.position.y += above
  }

  /** How far up from your eyes there is nothing in the way: under a low roof the camera must stay under it. */
  private clearance(s: Session) {
    const { x, y, z } = this.head
    const [up = 1] = s.client.ray(x, y, z, 0, 1, 0, 0.6)
    return Math.max(0, up - 0.15)
  }
}
