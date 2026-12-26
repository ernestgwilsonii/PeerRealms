import * as THREE from 'three/webgpu'
import { describe, expect, test } from 'vitest'
import { ChaseCamera, lookAhead, pullBack } from '../../../web/src/app/camera.ts'
import type { Car } from '../../../web/src/game/cars.ts'
import type { Session } from '../../../web/src/game/session.ts'
import { core } from '../../helpers/core.ts'

const FRAME = 1 / 60

describe('the camera behind a moving car', () => {
  /** Where you look after driving like this for a while. */
  const drive = (look: { yaw: number; pitch: number }, car: { heading: number; speed: number }, seconds: number) => {
    for (let t = 0; t < seconds; t += FRAME) lookAhead(look, car, FRAME)
    return look
  }
  /** The angle between two directions. */
  const apart = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)))

  test('comes round to where the car is going, a little from above', () => {
    const look = drive({ yaw: 0, pitch: 0.5 }, { heading: 1.2, speed: 12 }, 5)
    expect(look.yaw).toBeCloseTo(1.2, 2)
    expect(look.pitch).toBeCloseTo(-0.2, 2)
  })

  test('takes the shorter way round', () => {
    // From 3 to -3 radians is a sixth of a radian past the back, not nearly a whole turn.
    const look = drive({ yaw: 3, pitch: 0 }, { heading: -3, speed: 12 }, 0.2)
    expect(look.yaw).toBeGreaterThan(3)
    expect(look.yaw).toBeLessThan(Math.PI * 2 - 3)
  })

  test('looks over the back when you reverse', () => {
    const look = drive({ yaw: 0.3, pitch: 0 }, { heading: 0, speed: -4 }, 5)
    expect(apart(look.yaw, Math.PI)).toBeLessThan(0.01)
  })

  test('stays where you point it while the car stands still', () => {
    expect(drive({ yaw: 2, pitch: 0.5 }, { heading: 0, speed: 0.4 }, 5)).toEqual({ yaw: 2, pitch: 0.5 })
  })

  test('does not swing past the car when a frame takes long', () => {
    const look = { yaw: 0, pitch: 0 }
    lookAhead(look, { heading: 1.2, speed: 12 }, 1)
    expect(look.yaw).toBeCloseTo(1.2)
  })
})

describe('the camera over your shoulder', () => {
  const wall = { kind: 'box', pos: [0, 2, 3], size: [12, 8, 0.4] }
  /** Someone standing in a flat realm, with the real physics around them. */
  function stand(...objects: object[]) {
    const realm = core.clean_realm(JSON.stringify({ name: 'Flat', terrain: { biome: 'neon', height: 0 }, objects }))
    const position = new THREE.Vector3(0, 1, 0)
    return { client: new core.Client(realm), position, objects: {} } as unknown as Session
  }
  const eye = new THREE.PerspectiveCamera()
  /** The camera after this many frames. */
  function film(chase: ChaseCamera, s: Session, yaw: number, frames: number, zoom = 5.5) {
    for (let i = 0; i < frames; i++) chase.place(eye, s, { yaw, pitch: 0, zoom }, FRAME)
    return eye.position
  }

  test('stands as far behind you as you have zoomed out', () => {
    const at = film(new ChaseCamera(), stand(), 0, 300)
    expect(at.z).toBeCloseTo(5.5)
    expect(at.y).toBeGreaterThan(1.5)
  })

  test('comes in front of a wall behind you at once', () => {
    const at = film(new ChaseCamera(), stand(wall), 0, 1)
    expect(at.z).toBeLessThan(2.8)
    expect(at.z).toBeGreaterThan(1)
  })

  test('stays behind your head when your back is against that wall', () => {
    const at = film(new ChaseCamera(), stand({ ...wall, pos: [0, 2, 0.4] }), 0, 1)
    expect(at.z).toBeGreaterThan(0.5)
  })

  test('drifts out again once there is room, without a jump', () => {
    const chase = new ChaseCamera()
    const s = stand(wall)
    const near = film(chase, s, 0, 10).z
    // Turned round, the wall is in front of you.
    const next = -film(chase, s, Math.PI, 1).z
    expect(next).toBeGreaterThan(near)
    expect(next - near).toBeLessThan(0.5)
    expect(-film(chase, s, Math.PI, 300).z).toBeCloseTo(5.5)
  })

  test('is where your eyes are, once you zoom all the way in', () => {
    const at = film(new ChaseCamera(), stand(), 0, 1, 0)
    expect(at.toArray()).toEqual([0, 1.72, 0])
  })

  test('stands farther back when you drive', () => {
    const s = stand()
    const onFoot = film(new ChaseCamera(), s, 0, 300).z
    s.driving = { seat: 0, heading: 0, speed: 0 }
    expect(film(new ChaseCamera(), s, 0, 300).z).toBeGreaterThan(onFoot + 1)
  })

  test('sits in your own seat when you zoom in, whichever way the car stands', () => {
    const s = stand()
    // Ten metres to the right, with its nose to the left.
    const group = new THREE.Group()
    group.position.x = 10
    group.rotation.y = Math.PI / 2
    group.updateMatrixWorld()
    s.objects.mine = { group, eyes: (seat: number) => [seat ? 0.4 : -0.4, 1.2, 0] } as unknown as Car
    s.driving = { seat: 0, heading: 0, speed: 0 }
    const driver = film(new ChaseCamera(), s, 0, 1, 0).clone()
    expect(driver.distanceTo(new THREE.Vector3(10, 1.2, 0.4))).toBeCloseTo(0)
    s.driving.seat = 1
    const passenger = film(new ChaseCamera(), s, 0, 1, 0)
    expect(passenger.distanceTo(new THREE.Vector3(10, 1.2, -0.4))).toBeCloseTo(0)
  })

  test('never goes farther than there is room, however long a frame takes', () => {
    expect(pullBack(2, 5, 10)).toBe(5)
    expect(pullBack(5, 2, 0.001)).toBe(2)
  })
})
