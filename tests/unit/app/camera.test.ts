import * as THREE from 'three/webgpu'
import { describe, expect, test } from 'vitest'
import { ChaseCamera, figureOn, type How, pullBack, RoadView } from '../../../web/src/app/camera.ts'
import type { Car } from '../../../web/src/game/cars.ts'
import type { Session } from '../../../web/src/game/session.ts'
import { inside } from '../../../web/src/input/layout.ts'
import { LEAVE_ALONE } from '../../../web/src/input/look.ts'
import { core } from '../../helpers/core.ts'

const FRAME = 1 / 60

describe('the view from a moving car', () => {
  /** One hand drives `alone`, and who is `calm` wants no view that glides. */
  type Start = Record<'yaw' | 'pitch' | 'seat' | 'heading' | 'speed', number> &
    Record<'alone' | 'calm' | 'ahead', boolean>
  /** You sit in a car, and it drives. */
  function ride({ yaw = 0, pitch = 0, seat = 0, heading = 0, speed = 12, ...how } = {} as Partial<Start>) {
    const road = new RoadView()
    const look = { yaw, pitch, looked: Number.NEGATIVE_INFINITY }
    const car = { car: 0, seat, heading, speed }
    let now = 5000
    /** So many seconds go by. As in the controls, the view is yours for a moment after you turned it. */
    const go = (seconds: number, frame = FRAME) => {
      for (let t = 0; t < seconds - 1e-9; t += frame) {
        now += frame * 1000
        road.turn(look, car, frame, now, now - look.looked < LEAVE_ALONE, how)
      }
      return look
    }
    const turn = (by: number) => {
      look.yaw += by
      look.looked = now
    }
    // Before that you stood beside it.
    road.turn(look, undefined, FRAME, now, false, how)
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

  describe('for a single hand', () => {
    test('is behind the car again a few seconds after a look aside, also for whoever looks to one side only', () => {
      const [one, two] = [true, false].map(alone => ride({ alone }))
      for (const { go, turn } of [one, two]) {
        go(2)
        turn(1)
        go(2.5)
      }
      // As long as this both keep it.
      expect([one, two].map(({ look }) => look.yaw)).toEqual([expect.closeTo(1, 2), expect.closeTo(1, 2)])
      expect([one, two].map(({ go }) => go(3).yaw)).toEqual([expect.closeTo(0, 2), expect.closeTo(1, 2)])
    })

    test('goes along with the car as if you sat in it when you want it calm, and with two hands it stays', () => {
      const [one, two] = [true, false].map(alone => ride({ alone, calm: true, pitch: 0.3 }))
      for (const { car, go } of [one, two])
        for (const heading of [0.1, 0.3, 0.6]) {
          car.heading = heading
          go(FRAME)
        }
      expect([one, two].map(({ look: { yaw, pitch } }) => [yaw, pitch])).toEqual([
        [expect.closeTo(0.6), 0.3],
        [0, 0.3],
      ])
    })

    test('does not swing round for whoever wants it calm when the car goes backwards', () => {
      expect(ride({ alone: true, calm: true, speed: -2 }).go(2).yaw).toBe(0)
      expect(apart(ride({ alone: true, speed: -2 }).go(5).yaw, Math.PI)).toBeLessThan(0.01)
    })

    test('stays ahead for whoever goes back only to tap beside what is there', () => {
      const { look, car, go } = ride({ alone: true, ahead: true, speed: -2 })
      expect(go(5).yaw).toBe(0)
      // And it goes along with the car as ever.
      Object.assign(car, { heading: 0.5, speed: 9 })
      go(5)
      expect(look.yaw).toBeCloseTo(0.5, 2)
    })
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
    film(pressed, stand({ ...wall, pos: [0, 2, 0.6] }), 0, 30)
    expect([free.inside, pressed.inside]).toEqual([false, true])
  })

  test('goes down with you when you duck, in a moment and without a jump, or at once for whoever wants it calm', () => {
    const s = stand()
    const eyes = (chase: ChaseCamera, frames: number, low: boolean, calm = false, dt = FRAME) => {
      for (let i = 0; i < frames; i++) chase.place(eye, s, { yaw: 0, pitch: 0, zoom: 0 }, dt, { low, calm })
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

  /** How far behind you it is, picture by picture, while you turn from here to there in so many pictures. */
  function pan(chase: ChaseCamera, s: Session, from: number, to: number, frames: number) {
    film(chase, s, from, 300)
    return Array.from({ length: frames }, (_, i) => {
      const at = film(chase, s, from + ((to - from) * (i + 1)) / frames, 1)
      return Math.hypot(at.x, at.z)
    })
  }
  const steps = (all: number[]) => all.slice(1).map((v, i) => Math.abs(v - all[i]))

  test('comes in front of a wall behind you in a fifth of a second, and in no picture with a jump', () => {
    const chase = new ChaseCamera()
    const s = stand(wall)
    // With the wall in front of you, and then round to it at once.
    film(chase, s, Math.PI, 300)
    const far = Array.from({ length: 13 }, () => film(chase, s, 0, 1).z)
    expect(Math.max(...steps(far))).toBeLessThan(0.5)
    expect(far.at(-1)).toBeLessThan(2.8)
    expect(far.at(-1)).toBeGreaterThan(1)
    // Whoever gets sick when the camera glides has it there at once.
    film(chase, s, Math.PI, 300)
    chase.place(eye, s, { yaw: 0, pitch: 0, zoom: 5.5 }, FRAME, { calm: true })
    expect(eye.position.z).toBeLessThan(2.8)
  })

  test('stays above the ground when you look up, in every single picture', () => {
    const chase = new ChaseCamera()
    const s = stand()
    film(chase, s, 0, 300)
    for (let pitch = 0; pitch < 1.4; pitch += 0.03) {
      chase.place(eye, s, { yaw: 0, pitch, zoom: 5.5 }, FRAME)
      expect(eye.position.y, `${pitch}`).toBeGreaterThan(0.1)
    }
  })

  test('comes in over the ground and not through it, when you look up all at once', () => {
    const chase = new ChaseCamera()
    const s = stand()
    film(chase, s, 0, 300)
    const heights = Array.from({ length: 30 }, () => {
      chase.place(eye, s, { yaw: 0, pitch: 1.2, zoom: 5.5 }, FRAME)
      return eye.position.y
    })
    expect(heights[0]).toBeCloseTo(0.1)
    expect(Math.min(...heights)).toBeGreaterThan(0.09)
    // As far away from the ground as from a wall, once it is there.
    expect(heights.at(-1)).toBeCloseTo(0.3 * Math.sin(1.2))
  })

  test('stays behind your head when your back is against that wall', () => {
    const at = film(new ChaseCamera(), stand({ ...wall, pos: [0, 2, 0.4] }), 0, 60)
    expect(at.z).toBeGreaterThan(0.5)
  })

  describe('and a trunk or a post behind you', () => {
    const post = { kind: 'cylinder', pos: [0, 2, 3], size: [0.4, 6, 0.4] }

    test.each([3, 5.4])('is of no matter while you only turn past it, %d m away', z => {
      const far = pan(new ChaseCamera(), stand({ ...post, pos: [0, 2, z] }), -0.6, 0.6, 40)
      expect(Math.min(...far)).toBeGreaterThan(5.4)
    })

    test('counts anew when it is another one', () => {
      const next = { ...post, pos: [5.4 * Math.sin(0.5), 2, 5.4 * Math.cos(0.5)] }
      const chase = new ChaseCamera()
      const s = stand({ ...post, pos: [0, 2, 1.5] }, next)
      film(chase, s, Math.PI, 300)
      // From one to the other in a single picture, and each of them for a sixth of a second.
      const far = [0, 0.5].flatMap(yaw => Array.from({ length: 10 }, () => film(chase, s, yaw, 1).clone()))
      expect(Math.min(...far.map(({ x, z }) => Math.hypot(x, z)))).toBeGreaterThan(5.4)
    })

    test('does not make a wall of what the camera looks over behind it', () => {
      const s = stand({ ...post, size: [0.4, 16, 0.4] }, { ...wall, pos: [0, 0.75, 4.2], size: [12, 1.5, 1] })
      const chase = new ChaseCamera()
      for (let i = 0; i < 8; i++) chase.place(eye, s, { yaw: 0, pitch: -0.6, zoom: 5.5 }, FRAME)
      // On its way out from where it begins, at 5 m.
      expect(eye.position.distanceTo(new THREE.Vector3(0, 2.07, 0))).toBeGreaterThan(5.2)
    })

    test('nor is a whole row of them', () => {
      const row = [-2, -1, 0, 1, 2].map((x, i) => ({ ...post, pos: [x * 1.6, 2, i % 2 ? 2 : 3.5] }))
      const far = pan(new ChaseCamera(), stand(...row), -0.8, 0.8, 60)
      expect(Math.min(...far)).toBeGreaterThan(5)
    })

    test('has the camera in front of it when it stays between you two', () => {
      const chase = new ChaseCamera()
      const s = stand(post)
      expect(film(chase, s, 0, 10).z).toBeGreaterThan(4.9)
      expect(film(chase, s, 0, 40).z).toBeLessThan(2.7)
    })

    test('does not hide the wall behind it', () => {
      const s = stand(post, { ...wall, pos: [0, 2, 4.7] })
      const far = film(new ChaseCamera(), s, 0, 8).z
      expect(far).toBeLessThan(4.6)
      expect(far).toBeGreaterThan(3)
    })

    test('is something else than the end of a wall, where the camera comes in at once', () => {
      const s = stand({ ...wall, pos: [5.9, 2, 3] })
      expect(film(new ChaseCamera(), s, 0, 13).z).toBeLessThan(2.8)
    })
  })

  describe('with something in your hands', () => {
    const [upright, sideways] = [0.5, 2].map(aspect => new THREE.PerspectiveCamera(70, aspect))
    const up = new THREE.Vector3(0, 1, 0)
    /** How far to your right the camera is, and how far behind you. */
    function look(
      chase: ChaseCamera,
      s: Session,
      how: How,
      { yaw = 0, zoom = 5.5, dt = FRAME, camera = sideways } = {},
    ) {
      return (pictures: number) => {
        for (let i = 0; i < pictures; i++) chase.place(camera, s, { yaw, pitch: 0, zoom }, dt, how)
        const { x, z } = camera.position.clone().sub(s.position).applyAxisAngle(up, -yaw)
        return [x, z].map(n => Math.round(n * 1000) / 1000 + 0)
      }
    }

    test.each([0, 1, -2.5])('looks past your right shoulder and from nearer by, whichever way you look: %d', yaw => {
      expect(look(new ChaseCamera(), stand(), { holds: 'ready' }, { yaw })(300)).toEqual([0.52, 3.025])
      expect(look(new ChaseCamera(), stand(), { holds: 'aims' }, { yaw })(300)).toEqual([0.52, 2.31])
    })

    test('is less far to the side on a phone that is held upright, or you would stand beside the picture', () => {
      expect(look(new ChaseCamera(), stand(), { holds: 'ready' }, { camera: upright })(300)).toEqual([0.36, 3.025])
    })

    test('stays far enough away to show what you hold, unless you zoom in yourself', () => {
      const far = [2.5, 1.2].map(zoom => look(new ChaseCamera(), stand(), { holds: 'aims' }, { zoom })(300)[1])
      expect(far).toEqual([1.7, 1.2])
      expect(look(new ChaseCamera(), stand(), { holds: 'aims' }, { zoom: 0 })(300)).toEqual([0, 0])
    })

    test('glides there and back again, and in a long picture no farther than that', () => {
      const [chase, s] = [new ChaseCamera(), stand()]
      const [takes, puts] = [look(chase, s, { holds: 'ready' }), look(chase, s, {})]
      expect(puts(300)).toEqual([0, 5.5])
      const first = takes(1)
      expect(first[0]).toBeCloseTo(0.52 * 0.15)
      expect(first[1]).toBeGreaterThan(5)
      expect(takes(300)).toEqual([0.52, 3.025])
      expect(puts(1)[0]).toBeCloseTo(0.52 * 0.85)
      expect(puts(300)).toEqual([0, 5.5])
      expect(look(chase, s, { holds: 'ready' }, { dt: 1 })(1)).toEqual([0.52, 3.025])
    })

    test('is there at once for whoever wants it calm', () => {
      expect(look(new ChaseCamera(), stand(), { holds: 'ready', calm: true })(1)).toEqual([0.52, 3.025])
    })

    test.each([
      [0.7, 0.4],
      [0.2, 0],
    ])('does not look through a wall that is %d m to your right', (near, aside) => {
      const beside = { kind: 'box', pos: [near + 0.2, 2, 0], size: [0.4, 8, 20] }
      expect(look(new ChaseCamera(), stand(beside), { holds: 'ready' })(300)).toEqual([aside, 3.025])
    })

    test('shows the back of your own head in a corner, where it has no room beside you either, and nowhere else', () => {
      const behind = { ...wall, pos: [0, 2, 0.6] }
      const beside = { kind: 'box', pos: [0.4, 2, 0], size: [0.4, 8, 20] }
      const inside = [[], [behind], [beside], [behind, beside]].map(walls => {
        const chase = new ChaseCamera()
        look(chase, stand(...walls), { holds: 'ready' })(300)
        return chase.inside
      })
      expect(inside).toEqual([false, false, false, true])
    })

    test('stands behind your car as always', () => {
      const s = stand()
      s.driving = { car: 0, seat: 0, heading: 0, speed: 0 }
      expect(look(new ChaseCamera(), s, { holds: 'aims' })(300)).toEqual([0, 7.1])
    })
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
    expect(at.toArray()).toEqual([0, expect.closeTo(1.72, 6), 0])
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
    expect(pullBack(5, 2, 10)).toBe(2)
    expect(pullBack(5, 4.7, FRAME)).toBe(4.7)
    expect(pullBack(5, 2, FRAME)).toBeCloseTo(5 - 25 / 60)
  })
})

describe('your own figure on the screen', () => {
  const phone = { width: 390, height: 844, safe: { left: 0, top: 47, right: 0, bottom: 34 } }
  const middle = new THREE.Vector3(3, 1, -2)
  const session = {
    client: { ray: () => [] },
    position: middle,
    objects: {},
  } as unknown as Session
  /** Somebody looks this way for a while, and then this is where they see themselves. */
  function seen({ low = false, pitch = -0.18, yaw = 0.7, zoom = 5.5, ...how }: How & Partial<typeof usual> = {}) {
    // The game opens the view so far on a phone that is held upright.
    const camera = new THREE.PerspectiveCamera(78, phone.width / phone.height, 0.1, 2500)
    const chase = new ChaseCamera()
    for (let i = 0; i < 200; i++) chase.place(camera, session, { yaw, pitch, zoom }, FRAME, { low, ...how })
    camera.updateMatrixWorld()
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw))
    /** A place on your body: so far to your right and above its middle, in metres. */
    const at = (aside: number, up: number) => {
      const { x, y } = middle.clone().addScaledVector(right, aside).add({ x: 0, y: up, z: 0 }).project(camera)
      return { x: ((x + 1) / 2) * phone.width, y: ((1 - y) / 2) * phone.height }
    }
    return { figure: figureOn(phone, camera, middle, low), at }
  }
  const usual = { pitch: 0, yaw: 0, zoom: 0 }

  test('is in the middle, and to the left of that as soon as you hold something', () => {
    const [empty, armed] = [seen().figure, seen({ holds: 'ready' }).figure]
    expect(empty.x + empty.w / 2).toBeCloseTo(195, 6)
    expect(armed.x + armed.w / 2).toBeLessThan(145)
    expect(armed.x + armed.w / 2).toBeGreaterThan(115)
    // It is nearer then.
    expect(armed.h).toBeGreaterThan(empty.h * 1.4)
  })

  test.each<[string, Parameters<typeof seen>[0]]>([
    ['empty hands', {}],
    ['a pistol', { holds: 'ready' }],
    ['a pistol, seen from above', { holds: 'ready', pitch: -0.7 }],
    ['a pistol, seen from below', { holds: 'ready', pitch: 0.4 }],
  ])('has the whole body in it, from head to foot, and little else: %s', (_, how) => {
    const { figure, at } = seen(how)
    for (const [aside, up] of [
      [0, 0.85],
      [-0.22, 0.5],
      [0.22, 0.5],
      [-0.15, 0],
      [0.15, 0],
      [-0.12, -0.85],
      [0.12, -0.85],
    ])
      expect(inside(at(aside, up), figure), `${aside}, ${up}`).toBe(true)
    expect(figure.y).toBeGreaterThan(at(0, 1.1).y)
    expect(figure.y + figure.h).toBeLessThan(at(0, -1.05).y)
  })

  test('is lower while you crouch', () => {
    const [up, down] = [seen({ holds: 'ready' }), seen({ holds: 'ready', low: true })]
    expect(down.figure.h).toBeLessThan(up.figure.h * 0.75)
    expect(inside(down.at(0, 0.15), down.figure)).toBe(true)
    expect(inside(down.at(0, 0.5), down.figure)).toBe(false)
  })

  test('goes down to the edge of the screen when you look up so steeply that your feet are behind the camera', () => {
    const { x, y, w, h } = seen({ pitch: 1.45, zoom: 1.2 }).figure
    expect([x, w]).toEqual([expect.closeTo(195 - 48, 6), 96])
    expect(h).toBeGreaterThan(0)
    expect(y + h).toBeGreaterThanOrEqual(844)
  })
})
