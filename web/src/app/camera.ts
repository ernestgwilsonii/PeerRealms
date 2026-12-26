/** Where you see the realm from: your own eyes, over your shoulder, or behind your car. */
import * as THREE from 'three/webgpu'
import type { Controls } from '../game/controls.ts'
import type { Session } from '../game/session.ts'

type Look = Pick<Controls, 'yaw' | 'pitch' | 'zoom'>

export const firstPerson = (look: Pick<Look, 'zoom'>) => look.zoom < 0.6

/** Turns to look where a moving car is going, the shorter way round. */
export function lookAhead(look: Pick<Look, 'yaw' | 'pitch'>, car: { heading: number; speed: number }, dt: number) {
  if (Math.abs(car.speed) <= 1) return
  const goal = car.heading + (car.speed < -1.5 ? Math.PI : 0)
  const off = THREE.MathUtils.euclideanModulo(goal - look.yaw + Math.PI, Math.PI * 2) - Math.PI
  const k = Math.min(1, dt * 3.2)
  look.yaw += off * k
  look.pitch += (-0.2 - look.pitch) * k * 0.6
}

/** How far back the camera is next. It jumps in when a wall is in the way, and drifts out again. */
export const pullBack = (now: number, room: number, dt: number) =>
  now + (room - now) * (room < now ? 1 : Math.min(1, dt * 6))

export class ChaseCamera {
  private distance = 5
  private head = new THREE.Vector3()
  private back = new THREE.Vector3()

  place(camera: THREE.Camera, s: Session, look: Look, dt: number) {
    const { head, back } = this
    const car = s.driving
    head.copy(s.position)
    head.y += car ? 0.75 : 0.72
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
    const hit = s.client.ray(head.x, head.y + 0.35, head.z, back.x, back.y, back.z, zoom + 0.3)
    this.distance = pullBack(this.distance, hit.length ? Math.max(0.6, hit[0] - 0.3) : zoom, dt)
    camera.position.copy(head).addScaledVector(back, this.distance)
    camera.position.y += 0.35
  }
}
