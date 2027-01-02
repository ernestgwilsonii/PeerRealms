// @vitest-environment happy-dom
/** What a picture shows while there is something in your hands. The tests of the page play everything else. */
import * as THREE from 'three/webgpu'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { ChaseCamera, type How } from '../../../web/src/app/camera.ts'
import { $ } from '../../../web/src/app/dom.ts'
import { Loop } from '../../../web/src/app/loop.ts'
import type { Play } from '../../../web/src/app/play.ts'
import type { Sound } from '../../../web/src/app/sound.ts'
import type { Travel } from '../../../web/src/app/travel.ts'
import type { View } from '../../../web/src/app/view.ts'
import type { Doing } from '../../../web/src/game/arms/arms.ts'
import type { Builder } from '../../../web/src/game/build.ts'
import type { Session } from '../../../web/src/game/session.ts'
import { Alone } from '../../../web/src/input/alone.ts'
import type { Controls } from '../../../web/src/input/controls.ts'
import type { Rect } from '../../../web/src/input/layout.ts'
import type { Ride } from '../../../web/src/input/ride.ts'
import { type Body, bodyFrom } from '../../../web/src/input/stance.ts'
import '../../helpers/core.ts'
import { openPage } from './setup.ts'

beforeEach(openPage)
afterEach(() => vi.restoreAllMocks())

/** What is in your hands, and what you do with it. Without `mode` it is no weapon. */
interface Hands {
  what: Doing['what']
  mode?: 'single' | 'charged'
  draw?: number
}

/** You stand in a realm. Everything that has nothing to do with your hands does nothing. */
function play(hands?: Hands, { zoom = 5.5, calm = false }: { zoom?: number; calm?: boolean } = {}) {
  const session = {
    client: {
      stance: () => 0,
      car: (): number[] => [],
      ray: (): number[] => [],
      strike: (): string => '',
      height_at: () => 0,
    },
    realm: { city: undefined as Session['realm']['city'], terrain: { size: 400 } },
    scene: new THREE.Scene(),
    position: new THREE.Vector3(0, 1, 0),
    afoot: [] as THREE.Vector3[],
    objects: { things: new Map(), cars: new Map(), mine: undefined as Session['objects']['mine'] },
    taken: () => new Set<number>(),
    players: new Map(),
    self: { kick: 0, within: vi.fn() },
    shooting: { update: vi.fn() },
    driving: undefined as Session['driving'],
    hands: vi.fn(),
    update: vi.fn(() => true),
    step: vi.fn(),
  }
  /** What the controls were told in each step. It is the same object every time, so it is copied here. */
  const rides: Ride[] = []
  const controls = {
    yaw: 0,
    pitch: 0.2,
    zoom,
    look: { yaw: 0, pitch: 0.2, looked: 0 },
    drive: { gear: 'D' },
    alone: new Alone(),
    moves: undefined as Controls['moves'],
    busy: false,
    spot: (() => undefined) as Controls['spot'],
    trigger: { aims: false },
    preferences: { now: { calm } },
    viewport: { stage: { width: 390, height: 844 } },
    layout: { middle: { x: 195, y: 422 } },
    figure: (): Rect | undefined => undefined,
    mechanics: hands && {
      doing: { serial: 7, ...hands },
      weapon: hands.mode && { name: hands.what, mode: hands.mode },
      step: vi.fn(),
    },
    frame: vi.fn(),
    looks: () => false,
    read: vi.fn((_: Body, here: Ride) => {
      rides.push({ ...here })
      return { x: 0, z: 0, buttons: 0 }
    }),
  }
  const view = {
    camera: new THREE.PerspectiveCamera(),
    height: 800,
    center: vi.fn(),
    enlarge: vi.fn(),
    render: vi.fn(),
  }
  const page = { builds: false, onScreen: true, body: bodyFrom(0), frame: vi.fn(), needsTap: () => false }
  const sound = { engines: vi.fn(), weather: vi.fn() }
  const place = vi.spyOn(ChaseCamera.prototype, 'place')
  let picture: (time: number) => void = () => {}
  const renderer = {
    setAnimationLoop: (frame: typeof picture) => {
      picture = frame
    },
  }
  const loop = new Loop(
    { session, busy: false, gates: vi.fn() } as unknown as Travel,
    { ...view, renderer } as unknown as View,
    controls as unknown as Controls,
    { update: vi.fn() } as unknown as Builder,
    sound as unknown as Sound,
    page as unknown as Play,
  )
  loop.start()
  let now = 1000
  /** So many pictures, sixty in a second unless each of them takes longer. */
  const show = (pictures = 1, ms = 1000 / 60) => {
    for (let i = 0; i < pictures; i++) {
      now += ms
      picture(now)
    }
  }
  // The clock starts with the first one.
  show()
  return {
    session,
    controls,
    page,
    view,
    show,
    /** What the controls were told about you and your car in each step of the last pictures. */
    rides: (ms?: number) => {
      rides.length = 0
      show(1, ms)
      return [...rides]
    },
    /** Whether the engine pulls, as far as you hear it. In a single picture there may be no step: it is a hair too short. */
    pulls: () => {
      show(2)
      return sound.engines.mock.lastCall?.[2]
    },
    /** How wide the crosshair is open now, or that there is only the dot. */
    cross: () => {
      show()
      return $('cross').classList.contains('armed') && Number($('cross').style.getPropertyValue('--open'))
    },
    /** How the camera was told to stand in the last picture. */
    how: () => {
      show()
      return place.mock.lastCall?.[4] as How
    },
    /** How much larger everything is in the last picture. */
    larger: () => view.enlarge.mock.lastCall?.[0],
    /** How far up the camera looks. */
    pitch: () => {
      show()
      return new THREE.Euler().setFromQuaternion(view.camera.quaternion, 'YXZ').x
    },
  }
}
const drives = { car: 0, seat: 0, heading: 0, speed: 0 }

test('the controls hear of each picture first, and to which moment it belongs', () => {
  const { controls, session, show } = play()
  controls.frame.mockClear()
  show(3)
  const times = controls.frame.mock.calls.map(([dt, time]) => [dt, time].map(v => Math.round(v * 1000)))
  const [first, second, third] = [2, 3, 4].map(n => Math.round((1000 + (n * 1000) / 60) * 1000))
  expect(times).toEqual([first, second, third].map(time => [17, time]))
  const [asked, drawn] = [controls.frame, session.update].map(f => f.mock.invocationCallOrder.at(-1)!)
  expect(asked).toBeLessThan(drawn)
})

describe('for a single hand', () => {
  test('each step tells where the car is by then, also when a picture took long', () => {
    const { session, rides } = play()
    const plan = { blocks: 6 } as Session['realm']['city']
    session.position.set(3, 0.85, 4)
    session.realm.city = plan
    session.client.car = () => [0, 0, Math.PI / 2, 12]
    const [first, ...more] = rides(100)
    expect(first).toMatchObject({ x: 3, y: 0.85, z: expect.closeTo(4), heading: Math.PI / 2, speed: 12, city: plan })
    // It goes west, a fifth of a metre in each step.
    expect(more.length).toBeGreaterThan(3)
    for (const [i, { x, z }] of more.entries())
      expect([x, z]).toEqual([expect.closeTo(3 - 0.2 * (i + 1)), expect.closeTo(4)])
    expect(rides(50)[0].x).toBe(3)
  })

  test('on foot there is no car that goes on', () => {
    const { session, rides } = play()
    session.position.set(3, 0.9, 4)
    for (const ride of rides(60)) expect(ride).toMatchObject({ x: 3, y: 0.9, z: 4, heading: 0, speed: 0 })
  })

  test('they hear what is before the car: things, and people whom the ground knows nothing of', () => {
    const { session, rides } = play()
    const [{ far }] = rides(50)
    const north = { x: 0, y: 0, z: -1 }
    const free = () => far({ x: 0, y: 0.6, z: 0 }, north, 20)
    expect(free()).toBe(Number.POSITIVE_INFINITY)
    session.client.strike = () => '[9,0,0,1,"wall"]'
    expect(free()).toBe(9)
    session.afoot.push(new THREE.Vector3(0, 0.9, -6))
    expect(free()).toBe(5.5)
    // Whoever stands there will go away by themselves, and a wall will not.
    expect(far({ x: 0, y: 0.6, z: 0 }, north, 20, true)).toBe(9)
  })

  test('they hear what lies under a point of the picture, seen from the camera', () => {
    const { session, controls, view, show } = play()
    const ray = vi.fn((): number[] => [5, 0, 1, 0])
    session.client.ray = ray
    show(200)
    view.camera.updateMatrixWorld()
    ray.mockClear()
    const spot = controls.spot({ x: 195, y: 422 })!
    const [x, y, z, ...way] = ray.mock.lastCall as unknown as number[]
    expect([x, y, z]).toEqual(view.camera.position.toArray())
    const middle = view.camera.getWorldDirection(new THREE.Vector3())
    for (const [i, v] of middle.toArray().entries()) expect(way[i]).toBeCloseTo(v)
    expect(new THREE.Vector3(spot.x, spot.y, spot.z).distanceTo(view.camera.position)).toBeCloseTo(5)
    // The left edge of the picture is to the left of the middle, and its lower edge is below that.
    const at = (point: { x: number; y: number }) => {
      controls.spot(point)
      return new THREE.Vector3(...(ray.mock.lastCall as unknown as number[]).slice(3)).applyQuaternion(
        view.camera.quaternion.clone().invert(),
      )
    }
    expect(at({ x: 0, y: 422 }).x).toBeLessThan(-0.1)
    expect(at({ x: 195, y: 844 }).y).toBeLessThan(-0.1)
  })

  test('there is nothing under it while you are in no realm', () => {
    const { controls, session } = play()
    Object.assign(session, { client: undefined })
    expect(controls.spot({ x: 1, y: 1 })).toBeUndefined()
  })

  test('a ring shows where they go, larger for a car, and it is gone when they are there', () => {
    const { session, controls, show } = play()
    const rings = () => {
      show()
      // It beats a little.
      return session.scene.children.map(ring => (ring.scale.x > 1.4 ? 'wide' : 'narrow'))
    }
    expect(rings()).toEqual([])
    controls.alone.guide.go({ x: 1, y: 0, z: -9, far: false })
    expect(rings()).toEqual(['narrow'])
    session.driving = drives
    expect(rings()).toEqual(['wide'])
    controls.alone.guide.clear()
    expect(rings()).toEqual([])
  })

  test('the phone stays on while nobody touches it but somebody plays', async () => {
    const lock = { released: false, release: vi.fn(async () => {}) }
    const request = vi.fn(async () => lock)
    vi.stubGlobal('navigator', { ...navigator, wakeLock: { request } })
    const { controls, show } = play()
    show(3)
    expect(request).not.toHaveBeenCalled()
    controls.busy = true
    show(3)
    await Promise.resolve()
    expect(request).toHaveBeenCalledOnce()
    controls.busy = false
    show()
    expect(lock.release).toHaveBeenCalledOnce()
    vi.unstubAllGlobals()
  })

  test('the page hears when the phone wants a tap first', async () => {
    vi.stubGlobal('navigator', { ...navigator, wakeLock: { request: () => Promise.reject(new Error('Not yet')) } })
    const { controls, show, page } = play()
    show()
    expect(page.needsTap()).toBe(false)
    controls.busy = true
    show()
    await new Promise(resolve => setTimeout(resolve))
    expect(page.needsTap()).toBe(true)
    dispatchEvent(new Event('pointerup'))
    expect(page.needsTap()).toBe(false)
    vi.unstubAllGlobals()
  })

  test('you hear the engine while the car keeps its speed, and not when it only rolls', () => {
    const { controls, pulls } = play()
    expect(pulls()).toBe(false)
    controls.read.mockReturnValue({ x: 0, z: -0.06, buttons: 0 })
    expect(pulls()).toBe(false)
    controls.moves = 'stick'
    controls.alone.cruise.pulls = true
    expect(pulls()).toBe(true)
    controls.moves = undefined
    controls.read.mockReturnValue({ x: 0, z: -1, buttons: 0 })
    expect(pulls()).toBe(true)
  })

  test('the view goes along with their car also when they want it calm', () => {
    const { session, controls, show } = play(undefined, { calm: true })
    session.driving = { ...drives, heading: 0.5, speed: 9 }
    show()
    expect(controls.look.yaw).toBe(0)
    controls.moves = 'stick'
    show()
    expect(controls.look.yaw).toBeCloseTo(0.5)
  })

  test('the view looks back when the car goes backwards, but not for taps, nor when it only makes room', () => {
    const looks = (moves: Controls['moves'], makes?: object) => {
      const { session, controls, show } = play()
      session.driving = { ...drives, heading: 0, speed: -2 }
      controls.moves = moves
      Object.assign(controls.alone, makes)
      show(60)
      return Math.abs(controls.look.yaw) > 2 ? 'back' : 'ahead'
    }
    expect([looks(undefined), looks('stick'), looks('arrows'), looks('tap')]).toEqual(['back', 'back', 'back', 'ahead'])
    expect([looks('arrows', { aside: -1 }), looks('stick', { aside: 1 })]).toEqual(['ahead', 'ahead'])
    // Straight back, for somebody who waits for it.
    expect([looks('arrows', { homes: true }), looks('stick', { homes: true })]).toEqual(['ahead', 'ahead'])
  })
})

describe('the crosshair', () => {
  test('opens for a weapon, and is a dot for a lamp and for empty hands', () => {
    expect(play({ what: 'pistol', mode: 'single' }).cross()).toBe(12)
    expect(play({ what: 'lamp' }).cross()).toBe(false)
    expect(play({ what: 'nothing' }).cross()).toBe(false)
    expect(play().cross()).toBe(false)
  })

  test('is narrower when you aim, and wider right after a shot', () => {
    const { controls, session, cross } = play({ what: 'pistol', mode: 'single' })
    controls.trigger.aims = true
    expect(cross()).toBe(8)
    session.self.kick = 1
    expect(cross()).toBe(17)
    controls.trigger.aims = false
    session.self.kick = 0.5
    expect(cross()).toBe(16.5)
  })

  test('closes as you draw a bow', () => {
    const wide = [undefined, 0, 0.5, 1].map(draw => play({ what: 'bow', mode: 'charged', draw }).cross())
    expect(wide).toEqual([22, 22, 17, 12])
  })

  test('is a dot again in a car, and while you build', () => {
    const { session, page, cross } = play({ what: 'pistol', mode: 'single' })
    session.driving = drives
    expect(cross()).toBe(false)
    session.driving = undefined
    expect(cross()).toBe(12)
    page.builds = true
    expect(cross()).toBe(false)
  })
})

describe('whoever aims', () => {
  test('soon sees everything 1.7 times as large, and as before when they stop', () => {
    const { controls, show, larger } = play({ what: 'rifle', mode: 'single' })
    expect(larger()).toBe(1)
    controls.trigger.aims = true
    show()
    expect(larger()).toBeCloseTo(1 + 0.7 * 0.2)
    show(40)
    expect(larger()).toBeCloseTo(1.7, 2)
    controls.trigger.aims = false
    show(40)
    expect(larger()).toBeCloseTo(1, 2)
  })

  test('sees that at once when they want a calm camera', () => {
    const { controls, show, larger } = play({ what: 'rifle', mode: 'single' }, { calm: true })
    controls.trigger.aims = true
    show()
    expect(larger()).toBe(1.7)
  })

  test.each<[string, Hands]>([
    ['a lamp', { what: 'lamp' }],
    ['nothing', { what: 'nothing' }],
  ])('needs a weapon for that, and not %s', (_, hands) => {
    const { controls, show, larger } = play(hands)
    controls.trigger.aims = true
    show(9)
    expect(larger()).toBe(1)
  })

  test('does not do so in a car', () => {
    const { controls, session, show, larger } = play({ what: 'pistol', mode: 'single' })
    controls.trigger.aims = true
    session.driving = drives
    show(9)
    expect(larger()).toBe(1)
  })
})

test('the middle of the view is where the buttons leave it free, or that of the screen when there are none', () => {
  const { controls, page, view, show } = play()
  controls.layout.middle = { x: 195, y: 321 }
  show()
  expect(view.center).toHaveBeenLastCalledWith({ x: 195, y: 321 })
  // With a mouse or a gamepad.
  page.onScreen = false
  show()
  expect(view.center).toHaveBeenLastCalledWith({ x: 195, y: 422 })
})

describe('the camera', () => {
  test('makes room for what you hold, and comes nearer when you aim', () => {
    const { controls, page, how } = play({ what: 'pistol', mode: 'single' })
    expect(how().holds).toBe('ready')
    controls.trigger.aims = true
    expect(how().holds).toBe('aims')
    page.builds = true
    expect(how().holds).toBeUndefined()
    expect(play({ what: 'lamp' }).how().holds).toBe('ready')
    expect(play({ what: 'nothing' }).how().holds).toBeUndefined()
    expect(play().how().holds).toBeUndefined()
  })

  test('looks up a little for a moment after a shot', () => {
    const { session, pitch } = play({ what: 'pistol', mode: 'single' })
    expect(pitch()).toBeCloseTo(0.2, 6)
    session.self.kick = 1
    expect(pitch()).toBeCloseTo(0.206, 6)
    session.self.kick = 0.5
    expect(pitch()).toBeCloseTo(0.203, 6)
    session.driving = drives
    expect(pitch()).toBeCloseTo(0.2, 6)
  })

  test('stays still for whoever wants it calm', () => {
    const { session, pitch } = play({ what: 'pistol', mode: 'single' }, { calm: true })
    session.self.kick = 1
    expect(pitch()).toBeCloseTo(0.2, 6)
  })
})

describe('your figure', () => {
  test('is told what your hands do, how high you look, and whether you see it from its own eyes', () => {
    const { session } = play({ what: 'bow', mode: 'charged', draw: 0.4 })
    const does = { what: 'bow', mode: 'charged', draw: 0.4, serial: 7, pitch: 0.2 }
    expect(session.hands).toHaveBeenLastCalledWith({ ...does, own: false })
    expect(session.self.within).toHaveBeenLastCalledWith(undefined)
    const near = play({ what: 'bow', mode: 'charged', draw: 0.4 }, { zoom: 0 })
    expect(near.session.hands).toHaveBeenLastCalledWith({ ...does, own: true })
    expect(near.session.self.within).toHaveBeenLastCalledWith(near.view.camera.position)
  })

  test('is where the screen shows it, but not in a car, nor when you see through its eyes', () => {
    const { controls, session, page, view, show } = play()
    show(200)
    // As every picture that is really drawn does.
    view.camera.updateMatrixWorld()
    const { x, y, w, h } = controls.figure()!
    expect(x + w / 2).toBeCloseTo(195, 0)
    expect(y).toBeGreaterThan(300)
    expect(y + h).toBeLessThan(844)
    page.body = bodyFrom(2)
    expect(controls.figure()!.y).toBeGreaterThan(y + h * 0.3)
    session.driving = drives
    expect(controls.figure()).toBeUndefined()
    session.driving = undefined
    expect(controls.figure()).toBeDefined()
    expect(play(undefined, { zoom: 0 }).controls.figure()).toBeUndefined()
    // So near that your own head would fill the picture, you see through your eyes as well.
    const near = play(undefined, { zoom: 0.8 })
    near.show(200)
    expect(near.controls.figure()).toBeUndefined()
  })

  test('has empty hands while you build, and where nobody has weapons', () => {
    const { session, page, show } = play({ what: 'pistol', mode: 'single' })
    page.builds = true
    show()
    expect(session.hands).toHaveBeenLastCalledWith(undefined)
    expect(play().session.hands).toHaveBeenLastCalledWith(undefined)
  })
})
