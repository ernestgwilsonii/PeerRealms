import * as THREE from 'three/webgpu'
import { describe, expect, test } from 'vitest'
import { ChaseCamera, pullBack, RoadView } from '../../../web/src/app/camera.ts'
import type { Car } from '../../../web/src/game/cars.ts'
import type { Session } from '../../../web/src/game/session.ts'
import { LEAVE_ALONE } from '../../../web/src/input/look.ts'
import { core } from '../../helpers/core.ts'

const FRAME = 1 / 60

describe('the view from a moving car', () => {
  /** You sit in a car, and it drives. */
  function ride({ yaw = 0, pitch = 0, seat = 0, heading = 0, speed = 12 } = {}) {
    const road = new RoadView()
    const look = { yaw, pitch, looked: Number.NEGATIVE_INFINITY }
    const car = { car: 0, seat, heading, speed }
    let now = 5000
    /** So many seconds go by. As in the controls, the view is yours for a moment after you turned it. */
    const go = (seconds: number, frame = FRAME) => {
      for (let t = 0; t < seconds - 1e-9; t += frame) {
        now += frame * 1000
        road.turn(look, car, frame, now, now - look.looked < LEAVE_ALONE)
      }
      return look
    }
    const turn = (by: number) => {
      look.yaw += by
      look.looked = now
    }
    // Before that you stood beside it.
    road.turn(look, undefined, FRAME, now, false)
    return {
      road,
      look,
      car,
      go,
      turn,
      get now() {
        return now
      },
    }
  }
  /** The angle between two directions. */
  const apart = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)))

  test('comes round to where the car is going, a little from above', () => {
    const look = ride({ pitch: 0.5, heading: 1.2 }).go(5)
    expect(look.yaw).toBeCloseTo(1.2, 2)
    expect(look.pitch).toBeCloseTo(-0.2, 2)
  })

  test('takes the shorter way round', () => {
    // From 3 to -3 radians is a sixth of a radian past the back, not nearly a whole turn.
    const look = ride({ yaw: 3, heading: -3 }).go(0.2)
    expect(look.yaw).toBeGreaterThan(3)
    expect(look.yaw).toBeLessThan(Math.PI * 2 - 3)
  })

  test('goes over the back when you reverse', () => {
    expect(apart(ride({ yaw: 0.3, speed: -4 }).go(5).yaw, Math.PI)).toBeLessThan(0.01)
  })

  test('stays where you point it while the car stands still', () => {
    expect(ride({ yaw: 2, pitch: 0.5, speed: 0.4 }).go(5)).toMatchObject({ yaw: 2, pitch: 0.5 })
  })

  test('does not swing past the car when a frame takes long', () => {
    expect(ride({ heading: 1.2 }).go(1, 1).yaw).toBeCloseTo(1.2)
  })

  test.each([
    ['the driver', 0],
    ['a passenger', 1],
  ])('stays where %s has turned it, also after they have let go, and goes along with the car', (_, seat) => {
    const { car, look, go, turn } = ride({ seat })
    go(1)
    turn(1)
    look.pitch = 0.3
    // Longer than the moment for which the view is theirs in any case.
    expect(go(4)).toMatchObject({ yaw: expect.closeTo(1, 5), pitch: 0.3 })
    // Now the car goes round a bend.
    car.heading = 0.8
    expect(go(4)).toMatchObject({ yaw: expect.closeTo(1.8, 3), pitch: 0.3 })
  })

  test('keeps the angle to the car, whichever way that was going when they looked round', () => {
    const { car, look, go, turn } = ride({ heading: 0.9 })
    go(3)
    expect(look.yaw).toBeCloseTo(0.9, 2)
    turn(1)
    expect(go(4).yaw).toBeCloseTo(1.9, 2)
    car.heading = -0.6
    expect(go(4).yaw).toBeCloseTo(0.4, 2)
  })

  test.each([30, 60, 120])(
    'comes round in about a second, and up or down more slowly, at %i pictures a second',
    rate => {
      const { look, go } = ride({ pitch: 0.5, heading: 1 })
      go(0.25, 1 / rate)
      expect(look.yaw).toBeGreaterThan(0.45)
      expect(look.yaw).toBeLessThan(0.65)
      expect(look.pitch).toBeGreaterThan(0.18)
      expect(look.pitch).toBeLessThan(0.28)
      expect(go(1, 1 / rate).yaw).toBeGreaterThan(0.95)
    },
  )

  test('is straight ahead again as soon as they turn it back there, about', () => {
    const { car, go, turn } = ride()
    go(1)
    turn(1)
    go(2)
    turn(-1.15)
    expect(go(4).yaw).toBeCloseTo(0, 3)
    car.heading = 0.8
    expect(go(4).yaw).toBeCloseTo(0.8, 3)
  })

  test('is straight ahead again when they ask for that', () => {
    const { car, look, go, turn } = ride({ heading: 0.5 })
    go(1)
    turn(1)
    go(2)
    // What Look.recenter does.
    Object.assign(look, { yaw: car.heading, looked: Number.NEGATIVE_INFINITY })
    car.heading = 1.1
    expect(go(4).yaw).toBeCloseTo(1.1, 3)
  })

  test('is straight ahead again for a driver who sets off after a stop, and not for a passenger', () => {
    for (const [seat, yaw] of [
      [0, 0],
      [1, 1],
    ]) {
      const { car, go, turn } = ride({ seat })
      go(1)
      turn(1)
      go(2)
      car.speed = 0
      go(0.5)
      car.speed = 12
      expect(go(4).yaw, `seat ${seat}`).toBeCloseTo(yaw, 3)
    }
  })

  test('goes over the back when a driver who has looked round stops and reverses', () => {
    const { car, go, turn } = ride()
    go(1)
    turn(0.6)
    go(2)
    car.speed = 0
    go(0.5)
    car.speed = -4
    expect(apart(go(4).yaw, Math.PI)).toBeLessThan(0.01)
  })

  test('has nothing to do with where you looked before you got in', () => {
    const { road, car, look, go } = ride({ seat: 1 })
    look.yaw = 2
    look.looked = 4990
    road.turn(look, undefined, FRAME, 5000, true)
    car.heading = 0.4
    expect(go(5).yaw).toBeCloseTo(0.4, 2)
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

  test('stands as far behind you as you have zoomed out, a little above your eyes', () => {
    const at = film(new ChaseCamera(), stand(), 0, 300)
    expect(at.z).toBeCloseTo(5.5)
    expect(at.y).toBeCloseTo(1.72 + 0.35)
  })

  test.each([
    ['close above you', 0.4],
    ['so low that it touches your hair', 0.1],
  ])('stays under a roof that is %s', (_, room) => {
    const roof = { kind: 'box', pos: [0, 1.72 + room + 0.5, 0], size: [30, 1, 30] }
    const at = film(new ChaseCamera(), stand(roof), 0, 300)
    expect(at.z).toBeCloseTo(5.5)
    expect(at.y).toBeGreaterThanOrEqual(1.72)
    expect(at.y).toBeLessThan(1.72 + Math.max(0.05, room - 0.1))
  })

  test('looks over a wall that ends below it, and stops before one that only just touches it', () => {
    const low = { ...wall, pos: [0, 0.95, 3], size: [12, 1.9, 0.4] }
    expect(film(new ChaseCamera(), stand(low), 0, 300).z).toBeCloseTo(5.5)
    // Its near side is ten centimetres behind the place where the camera would be.
    const far = { ...wall, pos: [0, 2, 5.8] }
    expect(film(new ChaseCamera(), stand(far), 0, 300).z).toBeCloseTo(5.3)
  })

  test('knows when it is so near that all you would see is the back of your own head', () => {
    const [free, pressed] = [new ChaseCamera(), new ChaseCamera()]
    film(free, stand(), 0, 300)
    film(pressed, stand({ ...wall, pos: [0, 2, 0.6] }), 0, 1)
    expect([free.inside, pressed.inside]).toEqual([false, true])
  })

  test('goes down with you when you duck, in a moment and without a jump, or at once for whoever wants it calm', () => {
    const s = stand()
    const eyes = (chase: ChaseCamera, frames: number, low: boolean, calm = false, dt = FRAME) => {
      for (let i = 0; i < frames; i++) chase.place(eye, s, { yaw: 0, pitch: 0, zoom: 0 }, dt, low, calm)
      return eye.position.y - s.position.y
    }
    const chase = new ChaseCamera()
    const first = eyes(chase, 1, true)
    expect(first).toBeLessThan(0.65)
    expect(first).toBeGreaterThan(0.4)
    expect(eyes(chase, 20, true)).toBeCloseTo(0.02, 1)
    expect(eyes(chase, 20, false)).toBeCloseTo(0.72, 1)
    expect(eyes(new ChaseCamera(), 1, true, true)).toBeCloseTo(0.02)
    expect(eyes(new ChaseCamera(), 1, true, false, 1), 'a picture that takes long').toBeCloseTo(0.02)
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
    s.driving = { car: 0, seat: 0, heading: 0, speed: 0 }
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
    s.driving = { car: 0, seat: 0, heading: 0, speed: 0 }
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
